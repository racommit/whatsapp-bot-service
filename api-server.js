// ===============================
// BOT DASHBOARD API SERVER
// ===============================
const express = require("express");
const { exec, spawn } = require("child_process");
const fs = require("fs").promises;
const path = require("path");
const cors = require("cors");
const {
  getAnalyticsData,
  getHourlyAverage,
  getAggregateStats,
  getTodayMessages,
} = require("./analytics");

const app = express();
const PORT = process.env.API_PORT || 3001;

// API Key untuk security (ganti dengan key Anda sendiri)
const API_KEY = process.env.API_KEY || "maungapain";

// ===============================
// MIDDLEWARE
// ===============================
app.use(cors());
app.use(express.json());

// API Key authentication
app.use((req, res, next) => {
  // Non-API routes (dashboard static files & SPA) — no auth required
  if (!req.path.startsWith("/api/")) return next();

  // Public API routes - no auth required
  // /api/logs/stream handles its own auth via query param (EventSource can't send headers)
  const publicPaths = ["/health", "/cek-iuran", "/api/public/iuran", "/api/logs/stream"];
  if (publicPaths.includes(req.path) || req.path.startsWith("/tk/") || req.path.startsWith("/api/public/")) return next();

  const authHeader = req.headers.authorization;
  const apiKey = authHeader?.replace("Bearer ", "");

  if (apiKey !== API_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
});

// ===============================
// HELPERS
// ===============================
function toWIB(date) {
  const d = date ? new Date(date) : new Date();
  return d.toLocaleString("sv-SE", { timeZone: "Asia/Jakarta" }).replace("T", " ") + " WIB";
}

function nowWIBDate() {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
}

function execPromise(command) {
  return new Promise((resolve, reject) => {
    exec(command, { maxBuffer: 1024 * 1024 * 10 }, (error, stdout, stderr) => {
      if (error) reject(error);
      else resolve(stdout);
    });
  });
}

function stripAnsi(str) {
  return str.replace(/\x1B\[[0-9;]*m/g, "");
}

// ===============================
// PUBLIC RATE LIMITER (in-memory, IP-based)
// ===============================
const publicRateLimit = new Map();
const PUBLIC_RATE_WINDOW = 60_000; // 1 menit
const PUBLIC_RATE_MAX = 60; // 60 request per menit per IP (dashboard + iuran search)

function checkPublicRateLimit(ip) {
  const now = Date.now();
  const entry = publicRateLimit.get(ip);

  if (!entry || now - entry.windowStart > PUBLIC_RATE_WINDOW) {
    publicRateLimit.set(ip, { windowStart: now, count: 1 });
    return { blocked: false };
  }

  entry.count++;
  if (entry.count > PUBLIC_RATE_MAX) {
    return {
      blocked: true,
      retryAfter: Math.ceil(
        (entry.windowStart + PUBLIC_RATE_WINDOW - now) / 1000
      ),
    };
  }

  return { blocked: false };
}

// Cleanup stale entries tiap 5 menit
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of publicRateLimit) {
    if (now - entry.windowStart > PUBLIC_RATE_WINDOW * 2) {
      publicRateLimit.delete(ip);
    }
  }
}, 5 * 60_000);

// ===============================
// CEK IURAN HTML PAGE
// ===============================
const CEK_IURAN_HTML = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Cek Iuran - KALPATI 2026</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f0f2f5;
      color: #1a1a1a;
      min-height: 100vh;
      padding: 16px;
    }
    .container { max-width: 480px; margin: 0 auto; }
    .header { text-align: center; padding: 24px 0 16px; }
    .header h1 { font-size: 1.5rem; color: #075e54; }
    .header p { font-size: 0.85rem; color: #667781; margin-top: 4px; }
    .search-box {
      background: #fff; border-radius: 12px; padding: 20px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.08); margin-bottom: 16px;
    }
    .search-box label {
      font-size: 0.9rem; font-weight: 600; color: #333;
      display: block; margin-bottom: 8px;
    }
    .search-row { display: flex; gap: 8px; }
    .search-row input {
      flex: 1; padding: 12px 14px; border: 1.5px solid #dfe1e5;
      border-radius: 8px; font-size: 1rem; outline: none;
      transition: border-color 0.2s;
    }
    .search-row input:focus { border-color: #075e54; }
    .search-row button {
      padding: 12px 20px; background: #075e54; color: #fff; border: none;
      border-radius: 8px; font-size: 0.95rem; font-weight: 600;
      cursor: pointer; white-space: nowrap; transition: background 0.2s;
    }
    .search-row button:hover { background: #064e46; }
    .search-row button:disabled { background: #a0aeb4; cursor: not-allowed; }
    .card {
      display: none; background: #fff; border-radius: 12px; padding: 20px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.08); margin-bottom: 16px;
    }
    .card.show { display: block; }
    .result-header {
      display: flex; align-items: center; gap: 8px;
      margin-bottom: 12px; padding-bottom: 12px;
      border-bottom: 1px solid #f0f0f0;
    }
    .result-header .icon { font-size: 1.5rem; }
    .result-header .name { font-size: 1.1rem; font-weight: 700; }
    .stats-grid {
      display: grid; grid-template-columns: 1fr 1fr;
      gap: 10px; margin-bottom: 16px;
    }
    .stat-card {
      background: #f8f9fa; padding: 12px; border-radius: 8px; text-align: center;
    }
    .stat-card .value { font-size: 1.1rem; font-weight: 700; }
    .stat-card .label { font-size: 0.75rem; color: #667781; margin-top: 2px; }
    .stat-card.lunas { background: #e8f5e9; }
    .stat-card.lunas .value { color: #2e7d32; }
    .stat-card.kurang { background: #fff3e0; }
    .stat-card.kurang .value { color: #e65100; }
    .detail-section {
      background: #f8f9fa; border-radius: 8px; padding: 14px;
      font-size: 0.85rem; white-space: pre-wrap; line-height: 1.6;
      max-height: 400px; overflow-y: auto;
    }
    .error-box {
      display: none; background: #fff; border-radius: 12px; padding: 20px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.08); text-align: center;
    }
    .error-box.show { display: block; }
    .error-box .emoji { font-size: 2rem; margin-bottom: 8px; }
    .error-box .msg { font-size: 0.95rem; color: #d32f2f; }
    .loading { display: none; text-align: center; padding: 32px; color: #667781; }
    .loading.show { display: block; }
    .spinner {
      width: 32px; height: 32px; border: 3px solid #e0e0e0;
      border-top-color: #075e54; border-radius: 50%;
      animation: spin 0.8s linear infinite; margin: 0 auto 12px;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .match-list { list-style: none; }
    .match-list li {
      padding: 14px 16px; border-bottom: 1px solid #f0f0f0;
      cursor: pointer; font-size: 0.95rem; transition: background 0.15s;
      display: flex; align-items: center; gap: 10px;
    }
    .match-list li:last-child { border-bottom: none; }
    .match-list li:hover { background: #f0f7f5; }
    .match-list li:active { background: #e0f0ec; }
    .match-list li::before { content: "\\1F464"; }
    .match-title {
      font-weight: 600; font-size: 0.9rem; color: #333;
      margin-bottom: 8px;
    }
    .payment-info {
      margin-top: 16px; background: #e3f2fd; border-radius: 8px;
      padding: 14px; font-size: 0.85rem;
    }
    .payment-info strong { color: #1565c0; }
    .footer {
      text-align: center; padding: 20px 0;
      font-size: 0.75rem; color: #999;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Cek Iuran KALPATI 2026</h1>
      <p>Ketik nama kamu buat cek status iuran</p>
    </div>

    <div class="search-box">
      <label for="nama">Nama Anggota</label>
      <div class="search-row">
        <input type="text" id="nama" placeholder="Contoh: Budi"
               autocomplete="off" maxlength="50">
        <button id="btn-cek" onclick="cekIuran()">Cek</button>
      </div>
    </div>

    <div class="loading" id="loading">
      <div class="spinner"></div>
      <div>Lagi ngecek...</div>
    </div>

    <div class="error-box" id="error">
      <div class="emoji" id="error-emoji"></div>
      <div class="msg" id="error-msg"></div>
    </div>

    <!-- Multiple match list -->
    <div class="card" id="matches">
      <div class="match-title" id="match-title"></div>
      <ul class="match-list" id="match-list"></ul>
    </div>

    <!-- Detail result -->
    <div class="card" id="result">
      <div class="result-header">
        <span class="icon" id="result-icon"></span>
        <span class="name" id="result-name"></span>
      </div>
      <div class="stats-grid">
        <div class="stat-card lunas">
          <div class="value" id="stat-bayar">-</div>
          <div class="label">Total Dibayar</div>
        </div>
        <div class="stat-card kurang">
          <div class="value" id="stat-kurang">-</div>
          <div class="label">Kekurangan</div>
        </div>
        <div class="stat-card">
          <div class="value" id="stat-bulan">-</div>
          <div class="label">Total Bulan</div>
        </div>
        <div class="stat-card">
          <div class="value" id="stat-kosong">-</div>
          <div class="label">Bulan Belum Bayar</div>
        </div>
      </div>
      <details>
        <summary style="cursor:pointer;font-weight:600;font-size:0.9rem;margin-bottom:8px;">
          Lihat Rincian Lengkap
        </summary>
        <div class="detail-section" id="detail-text"></div>
      </details>
      <div class="payment-info" id="payment-info" style="display:none;">
        <strong>Info Pembayaran:</strong><br>
        SEABANK - Rp 25.000 / bulan<br>
        No. Rekening: 901905306899<br>
        a.n. Mufid
      </div>
    </div>

    <div class="footer">KALPATI 2026 &bull; Data dari Google Sheets</div>
  </div>

  <script>
    var namaInput = document.getElementById("nama");
    var btnCek = document.getElementById("btn-cek");

    namaInput.addEventListener("keydown", function(e) {
      if (e.key === "Enter") cekIuran();
    });

    function formatRp(n) {
      return "Rp " + n.toLocaleString("id-ID");
    }

    function showOnly(id) {
      ["loading", "error", "matches", "result"].forEach(function(s) {
        document.getElementById(s).classList.remove("show");
      });
      if (id) document.getElementById(id).classList.add("show");
    }

    function showDetail(d) {
      document.getElementById("result-name").textContent = d.nama;
      document.getElementById("result-icon").textContent = d.bulanKosong === 0 ? "\\u2705" : "\\uD83D\\uDCCC";
      document.getElementById("stat-bayar").textContent = formatRp(d.totalBayar);
      document.getElementById("stat-kurang").textContent = formatRp(d.kurang);
      document.getElementById("stat-bulan").textContent = d.totalBulan;
      document.getElementById("stat-kosong").textContent = d.bulanKosong;
      document.getElementById("detail-text").textContent = d.detail;
      document.getElementById("payment-info").style.display = d.kurang > 0 ? "block" : "none";
      showOnly("result");
    }

    async function cekIuran(exactName) {
      var nama = exactName || namaInput.value.trim();
      if (!nama) { namaInput.focus(); return; }
      if (nama.length < 3) {
        showOnly("error");
        document.getElementById("error-emoji").textContent = "\\u270D\\uFE0F";
        document.getElementById("error-msg").textContent = "Minimal 3 huruf ya";
        return;
      }

      btnCek.disabled = true;
      showOnly("loading");

      try {
        var res = await fetch("/api/public/iuran?nama=" + encodeURIComponent(nama));
        var json = await res.json();

        if (!res.ok) {
          showOnly("error");
          if (res.status === 404) {
            document.getElementById("error-emoji").textContent = "\\uD83D\\uDD0D";
            document.getElementById("error-msg").textContent =
              "Nama \\"" + nama + "\\" ga ketemu. Coba cek lagi penulisannya.";
          } else if (res.status === 429) {
            document.getElementById("error-emoji").textContent = "\\u23F3";
            document.getElementById("error-msg").textContent =
              "Kebanyakan request nih. Tunggu bentar ya.";
          } else {
            document.getElementById("error-emoji").textContent = "\\uD83D\\uDE35";
            document.getElementById("error-msg").textContent =
              json.error || "Ada error, coba lagi nanti.";
          }
          return;
        }

        if (json.type === "multiple") {
          // Tampilkan daftar pilihan
          var list = document.getElementById("match-list");
          list.innerHTML = "";
          document.getElementById("match-title").textContent =
            "Ada " + json.matches.length + " orang cocok, pilih yang mana:";
          json.matches.forEach(function(name) {
            var li = document.createElement("li");
            li.textContent = name;
            li.onclick = function() { cekIuran(name); };
            list.appendChild(li);
          });
          showOnly("matches");
        } else {
          showDetail(json.data);
        }
      } catch (err) {
        showOnly("error");
        document.getElementById("error-emoji").textContent = "\\uD83D\\uDCE1";
        document.getElementById("error-msg").textContent =
          "Gagal konek ke server. Coba lagi nanti.";
      } finally {
        btnCek.disabled = false;
      }
    }
  </script>
</body>
</html>`;

function parseLogLine(line) {
  const clean = stripAnsi(line);

  // Strip PM2 prefix: "0|wa-bot  | content"
  let content = clean;
  const pm2Match = clean.match(/^\d+\|[\w-]+\s*\|\s*(.*)$/);
  if (pm2Match) {
    content = pm2Match[1];
  }

  // Extract PM2 --time timestamp: "2026-02-08T15:54:13: message"
  let timestamp = null;
  const tsMatch = content.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2}):\s*(.*)$/);
  if (tsMatch) {
    timestamp = `${tsMatch[1]} ${tsMatch[2]} WIB`;
    content = tsMatch[3];
  }

  return { message: content, timestamp };
}

function categorizeLog(message) {
  if (message.includes("❌") || message.includes("Error") || message.includes("error")) {
    return "error";
  }
  if (message.includes("⚠️") || message.includes("Warning") || message.includes("warn")) {
    return "warning";
  }
  if (message.includes("✅") || message.includes("Success")) {
    return "success";
  }
  if (message.includes("📨") || message.includes("📩") || message.includes("💬")) {
    return "message";
  }
  if (message.includes("🔔") || message.includes("Event")) {
    return "event";
  }
  return "info";
}

// ===============================
// ROUTES
// ===============================

// Health check (no auth)
app.get("/health", (req, res) => {
  res.json({ status: "ok", timestamp: toWIB() });
});

// Get bot status
app.get("/api/status", async (req, res) => {
  try {
    // PM2 status
    const pm2Status = await execPromise("pm2 jlist");
    const processes = JSON.parse(pm2Status);
    const botProcess = processes.find(p => p.name === "wa-bot");

    if (!botProcess) {
      return res.json({
        online: false,
        error: "Bot process not found",
      });
    }

    // Read message stats
    let messageStats = { date: null, total: 0, dm: 0, group: 0 };
    try {
      const statsPath = path.join(__dirname, "message_stats.json");
      const statsData = await fs.readFile(statsPath, "utf8");
      messageStats = JSON.parse(statsData);
    } catch (e) {
      // File might not exist
    }

    // Read group activity
    let groupActivity = {};
    try {
      const activityPath = path.join(__dirname, "groupActivity.json");
      const activityData = await fs.readFile(activityPath, "utf8");
      groupActivity = JSON.parse(activityData);
    } catch (e) {}

    // Read DM queue
    let dmQueue = { items: [] };
    try {
      const queuePath = path.join(__dirname, "dm_queue.json");
      const queueData = await fs.readFile(queuePath, "utf8");
      dmQueue = JSON.parse(queueData);
    } catch (e) {}

    const pendingDMs = dmQueue.items?.filter(i => i.status === "pending").length || 0;
    const successDMs = dmQueue.items?.filter(i => i.status === "sukses").length || 0;
    const failedDMs = dmQueue.items?.filter(i => i.status === "gagal").length || 0;

    // Read DM stats (broadcast iuran + AI counts)
    let dmStats = { date: null, count: 0, dmCount: 0, aiCount: 0 };
    let todayStr = null;
    try {
      const dmStatsPath = path.join(__dirname, "dm_stats.json");
      const dmStatsData = await fs.readFile(dmStatsPath, "utf8");
      const rawDmStats = JSON.parse(dmStatsData);
      // Only use if date matches today (same format as getTodayDateString in index.js)
      const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
      todayStr = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
      if (rawDmStats.date === todayStr) {
        dmStats = rawDmStats;
      }
    } catch (e) {}

    // Read outbound initiation state (5 orang/hari)
    let outboundInit = { used: 0, max: 5 };
    try {
      if (!todayStr) {
        const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
        todayStr = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
      }
      const outboundPath = path.join(__dirname, "outbound_today.json");
      const outboundData = JSON.parse(await fs.readFile(outboundPath, "utf8"));
      const recipients = Array.isArray(outboundData.outboundRecipients)
        ? outboundData.outboundRecipients
        : Array.isArray(outboundData.recipients)
          ? outboundData.recipients
          : [];
      outboundInit = {
        used: outboundData.date === todayStr ? recipients.length : 0,
        max: 5,
      };
    } catch (e) {}

    // Read AI queue stats
    let aiStats = { sentToday: 0, totalToday: 0, pending: 0 };
    try {
      const { getAIQueueStats } = require("./aiResponseQueue");
      aiStats = await getAIQueueStats();
    } catch (e) {}

    // Read autorespond stats
    let arStats = { totalHits: 0, totalMisses: 0, enabled: false };
    try {
      const { getStats } = require("./autorespond");
      arStats = getStats();
    } catch (e) {}

    res.json({
      online: botProcess.pm2_env.status === "online",
      status: botProcess.pm2_env.status,
      uptime: botProcess.pm2_env.pm_uptime,
      uptimeHuman: formatUptime(Date.now() - botProcess.pm2_env.pm_uptime),
      restarts: botProcess.pm2_env.restart_time,
      memory: {
        bytes: botProcess.monit.memory,
        mb: (botProcess.monit.memory / 1024 / 1024).toFixed(1),
      },
      cpu: botProcess.monit.cpu,
      messages: {
        today: (messageStats.total || 0) + (dmStats.dmCount || 0),
        dm: (messageStats.dm || 0) + (dmStats.dmCount || 0),
        group: messageStats.group,
        date: messageStats.date,
      },
      dmQueue: {
        pending: pendingDMs,
        success: successDMs,
        failed: failedDMs,
        total: dmQueue.items?.length || 0,
      },
      quotas: {
        totalMsg:  { used: messageStats.total || 0, max: 50 },
        dmBroadcast: { used: dmStats.dmCount || 0, max: null },
        outboundInit,
        aiResponse: { used: aiStats.sentToday || 0, max: aiStats.maxPerDay || 45 },
        groupMsg: { used: messageStats.group || 0, max: 5 },
        autorespond: { hits: arStats.totalHits, misses: arStats.totalMisses, enabled: arStats.enabled },
      },
      lastActivity: groupActivity.lastMessageAt
        ? toWIB(groupActivity.lastMessageAt)
        : null,
      lastBotMessage: groupActivity.lastBotMessageAt
        ? toWIB(groupActivity.lastBotMessageAt)
        : null,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ─── AntiBan Status & Controls ────────────────────────────────────────────
app.get("/api/antiban", async (req, res) => {
  try {
    const { AntiBan } = require("./antiban");
    const statePath = path.join(__dirname, "antiban_state.json");
    let state = {};
    try {
      const data = await fs.readFile(statePath, "utf8");
      state = JSON.parse(data);
    } catch {
      return res.json({ initialized: false });
    }

    // Calculate warm-up day
    let warmUpDay = 999;
    if (state.warmUpStartDate) {
      const start = new Date(state.warmUpStartDate);
      warmUpDay = Math.floor((Date.now() - start) / (24 * 60 * 60 * 1000)) + 1;
    }
    const WARMUP_DAYS = 7;
    const DAY_LIMITS = [15, 25, 35, 50, 70, 100, 150];
    const warmUpLimit = warmUpDay > WARMUP_DAYS ? 200 : (DAY_LIMITS[warmUpDay - 1] || 15);
    const isInWarmUp = warmUpDay <= WARMUP_DAYS;

    const riskScore = state.riskScore || 0;
    const riskLevel = riskScore >= 76 ? "critical" : riskScore >= 51 ? "high" : riskScore >= 26 ? "medium" : "low";

    res.json({
      initialized: true,
      warmUp: {
        day: warmUpDay,
        totalDays: WARMUP_DAYS,
        limit: warmUpLimit,
        active: isInWarmUp,
        startDate: state.warmUpStartDate,
      },
      health: {
        riskScore,
        riskLevel,
        disconnects: state.disconnects || 0,
        failedMessages: state.failedMessages || 0,
        consecutiveFailures: state.consecutiveFailures || 0,
        httpErrors: (state.httpErrors || []).slice(-5),
        riskHistory: (state.riskHistory || []).slice(-30),
      },
      messaging: {
        messagesToday: state.messagesToday || 0,
        dailyLimit: warmUpLimit,
        lastMessageTime: state.lastMessageTime || null,
        recentRecipients: (state.recentRecipients || []).length,
      },
      control: {
        paused: state.paused || false,
        pausedAt: state.pausedAt || null,
        pauseUntil: state.pauseUntil || null,
        pauseReason: state.pauseReason || null,
      },
      probe: {
        status: state.probeStatus || "idle",
        lastOk: state.probeLastOk || null,
        failCount: state.probeFailCount || 0,
        totalChecks: state.probeTotalChecks || 0,
      },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/antiban/resume", async (req, res) => {
  try {
    const statePath = path.join(__dirname, "antiban_state.json");
    const data = JSON.parse(await fs.readFile(statePath, "utf8"));
    data.paused = false;
    data.pausedAt = null;
    data.pauseUntil = null;
    data.pauseReason = null;
    data.lastRiskDecay = Date.now();
    data.lastHandshakePenaltyAt = null;
    // Also reset probe state to prevent immediate re-pause
    data.probeFailCount = 0;
    data.probeStatus = "idle";
    await fs.writeFile(statePath, JSON.stringify(data, null, 2));
    res.json({ success: true, message: "AntiBan resumed" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/antiban/reset-warmup", async (req, res) => {
  try {
    const statePath = path.join(__dirname, "antiban_state.json");
    let data = {};
    try {
      data = JSON.parse(await fs.readFile(statePath, "utf8"));
    } catch {}
    data.warmUpStartDate = new Date().toISOString();
    data.messagesToday = 0;
    data.riskScore = 0;
    data.disconnects = 0;
    data.failedMessages = 0;
    data.consecutiveFailures = 0;
    data.httpErrors = [];
    data.paused = false;
    data.pausedAt = null;
    data.pauseUntil = null;
    data.pauseReason = null;
    data.lastRiskDecay = Date.now();
    data.lastHandshakePenaltyAt = null;
    await fs.writeFile(statePath, JSON.stringify(data, null, 2));
    res.json({ success: true, message: "Warm-up reset — 7 day ramp started" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/antiban/reset-risk", async (req, res) => {
  try {
    const statePath = path.join(__dirname, "antiban_state.json");
    const data = JSON.parse(await fs.readFile(statePath, "utf8"));
    data.riskScore = 0;
    data.disconnects = 0;
    data.failedMessages = 0;
    data.consecutiveFailures = 0;
    data.httpErrors = [];
    data.paused = false;
    data.pausedAt = null;
    data.pauseUntil = null;
    data.pauseReason = null;
    data.lastRiskDecay = Date.now();
    data.lastHandshakePenaltyAt = null;
    // Also reset probe state so it doesn't immediately re-inflate risk
    data.probeFailCount = 0;
    data.probeStatus = "idle";
    data.riskHistory = [];
    await fs.writeFile(statePath, JSON.stringify(data, null, 2));
    res.json({ success: true, message: "Risk score reset to 0 and unpaused" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get logs
app.get("/api/logs", async (req, res) => {
  try {
    const lines = parseInt(req.query.lines) || 100;
    const filter = req.query.filter || "all"; // all, error, warning, message

    // Get PM2 logs
    const logs = await execPromise(`pm2 logs wa-bot --nostream --lines ${lines} 2>&1`);

    const logLines = logs
      .split("\n")
      .filter(line => line.trim())
      .map(line => {
        const parsed = parseLogLine(line);
        const category = categorizeLog(parsed.message);
        return {
          raw: stripAnsi(line),
          message: parsed.message,
          category: category,
          timestamp: parsed.timestamp,
        };
      })
      .filter(log => {
        if (filter === "all") return true;
        return log.category === filter;
      });

    res.json({
      count: logLines.length,
      logs: logLines.reverse(),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get recent errors only
app.get("/api/logs/errors", async (req, res) => {
  try {
    const lines = parseInt(req.query.lines) || 50;
    const logs = await execPromise(`pm2 logs wa-bot --nostream --lines 500 2>&1`);

    const errors = logs
      .split("\n")
      .filter(line => {
        const lower = line.toLowerCase();
        return lower.includes("error") || lower.includes("❌") || lower.includes("failed");
      })
      .slice(-lines)
      .map(line => {
        const parsed = parseLogLine(line);
        return {
          message: parsed.message,
          raw: stripAnsi(line),
          timestamp: parsed.timestamp,
        };
      });

    res.json({
      count: errors.length,
      errors: errors,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Flush logs
const LOG_OUT = path.join(process.env.HOME || "/home/agustiserve", ".pm2/logs/wa-bot-out.log");
const LOG_ERR = path.join(process.env.HOME || "/home/agustiserve", ".pm2/logs/wa-bot-error.log");

app.post("/api/logs/flush", async (req, res) => {
  try {
    const category = req.query.category; // error | warning | message | undefined=all

    if (!category) {
      // Flush all — truncate both log files
      await fs.writeFile(LOG_OUT, "");
      await fs.writeFile(LOG_ERR, "");
      return res.json({ success: true, message: "All logs flushed", deleted: "all" });
    }

    const valid = ["error", "warning", "message"];
    if (!valid.includes(category)) {
      return res.status(400).json({ success: false, error: `Invalid category. Use: ${valid.join(", ")}` });
    }

    // Category-based flush: read file, remove matching lines, write back
    let deleted = 0;

    // Process out log
    try {
      const raw = await fs.readFile(LOG_OUT, "utf8");
      const lines = raw.split("\n");
      const kept = [];

      for (const line of lines) {
        if (!line.trim()) { kept.push(line); continue; }
        const parsed = parseLogLine(line);
        if (categorizeLog(parsed.message) === category) {
          deleted++;
        } else {
          kept.push(line);
        }
      }

      await fs.writeFile(LOG_OUT, kept.join("\n"));
    } catch (e) {
      // File might not exist
    }

    // For error category, also truncate the error log file
    if (category === "error") {
      try {
        const raw = await fs.readFile(LOG_ERR, "utf8");
        deleted += raw.split("\n").filter(l => l.trim()).length;
        await fs.writeFile(LOG_ERR, "");
      } catch (e) {}
    }

    res.json({ success: true, message: `${category} logs flushed`, deleted });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Bot control endpoints
app.post("/api/bot/restart", async (req, res) => {
  try {
    await execPromise("pm2 restart wa-bot");
    res.json({ success: true, message: "Bot restarted" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/bot/stop", async (req, res) => {
  try {
    await execPromise("pm2 stop wa-bot");
    res.json({ success: true, message: "Bot stopped" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/bot/start", async (req, res) => {
  try {
    await execPromise("pm2 start wa-bot");
    res.json({ success: true, message: "Bot started" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===============================
// BOT UPDATES (integrated with updateLogger + version bump)
// ===============================
app.post("/api/bot/update", async (req, res) => {
  try {
    const { description, changes, type } = req.body || {};

    if (!description) {
      return res.status(400).json({ error: "Deskripsi wajib diisi" });
    }

    const validTypes = ["patch", "minor", "major", "hotfix"];
    const updateType = validTypes.includes(type) ? type : "patch";

    // Bump version
    const pkgPath = path.join(__dirname, "package.json");
    const pkg = JSON.parse(await fs.readFile(pkgPath, "utf8"));
    const currentVersion = pkg.version;
    const [maj, min, pat] = currentVersion.split(".").map(Number);

    let newVersion;
    if (updateType === "major") newVersion = `${maj + 1}.0.0`;
    else if (updateType === "minor") newVersion = `${maj}.${min + 1}.0`;
    else newVersion = `${maj}.${min}.${pat + 1}`; // patch & hotfix

    // Update package.json
    pkg.version = newVersion;
    await fs.writeFile(pkgPath, JSON.stringify(pkg, null, 2) + "\n");

    // Update version.js
    const versionPath = path.join(__dirname, "version.js");
    let versionContent = await fs.readFile(versionPath, "utf8");
    versionContent = versionContent.replace(/current: '[^']+'/, `current: '${newVersion}'`);
    const today = new Date().toISOString().split("T")[0];
    versionContent = versionContent.replace(/releaseDate: '[^']+'/, `releaseDate: '${today}'`);
    const buildMatch = versionContent.match(/build: (\d+)/);
    if (buildMatch) {
      versionContent = versionContent.replace(/build: \d+/, `build: ${parseInt(buildMatch[1]) + 1}`);
    }
    await fs.writeFile(versionPath, versionContent);

    // Log update via updateLogger
    const updateLogger = require("./updateLogger");
    const changesList = changes ? changes.split(",").map(c => c.trim()).filter(c => c) : [];
    const result = updateLogger.logUpdate({
      version: newVersion,
      type: updateType,
      description,
      changes: changesList,
    });

    // Format pesan untuk grup testing
    const tanggal = new Date().toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric" });
    let msg = `🔔 *Bot Update v${newVersion}* (${updateType})\n📅 ${tanggal}\n\n${description}`;
    if (changesList.length > 0) {
      msg += "\n\n*Perubahan:*\n" + changesList.map(c => `• ${c}`).join("\n");
    }
    msg += `\n\n_${currentVersion} → ${newVersion}_`;

    // Kirim ke grup testing via group outbox
    const outboxPath = path.join(__dirname, "group_outbox.json");
    let outbox = [];
    try {
      const data = await fs.readFile(outboxPath, "utf8");
      outbox = JSON.parse(data);
    } catch (_) {}

    outbox.push({
      groupId: "120363422934600566@g.us",
      text: msg,
      createdAt: new Date().toISOString(),
    });

    await fs.writeFile(outboxPath, JSON.stringify(outbox, null, 2));

    res.json({ success: true, data: { ...result, oldVersion: currentVersion, newVersion } });
  } catch (error) {
    console.error("❌ Bot update error:", error);
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/bot/updates", async (req, res) => {
  try {
    const updateLogger = require("./updateLogger");
    const updates = updateLogger.getAllUpdates().slice(0, 20);
    res.json({ success: true, data: updates });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get next event
app.get("/api/events/next", async (req, res) => {
  try {
    const pool = require("./messagePool");
    const nextEvent = pool.getNextEvent();

    if (nextEvent) {
      res.json({
        found: true,
        event: nextEvent.event,
        daysLeft: nextEvent.daysLeft,
        tanggal: nextEvent.tanggal,
      });
    } else {
      res.json({ found: false });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get iuran summary
app.get("/api/iuran/summary", async (req, res) => {
  try {
    const { getIuranSummary } = require("./iuran");
    const summary = await getIuranSummary();

    if (summary) {
      res.json(summary);
    } else {
      res.json({ error: "No data available" });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===============================
// PUBLIC ROUTES (no auth required)
// ===============================

// Public page: Cek Iuran web interface
app.get("/cek-iuran", (req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(CEK_IURAN_HTML);
});

// Public API: Cek iuran by nama
app.get("/api/public/iuran", async (req, res) => {
  try {
    // Rate limit by IP
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const limit = checkPublicRateLimit(ip);
    if (limit.blocked) {
      return res.status(429).json({
        error: "Terlalu banyak permintaan. Coba lagi nanti.",
        retryAfter: limit.retryAfter,
      });
    }

    const nama = (req.query.nama || "").trim();

    // Validasi input
    if (!nama) {
      return res.status(400).json({ error: "Parameter 'nama' wajib diisi" });
    }
    if (nama.length < 3) {
      return res.status(400).json({ error: "Nama minimal 3 karakter" });
    }
    if (nama.length > 50) {
      return res.status(400).json({ error: "Nama terlalu panjang" });
    }

    const { searchIuranByNama } = require("./iuran");
    const exactMatch = req.query.exact === "1";
    const result = await searchIuranByNama(nama, false, exactMatch);

    if (result.type === "multiple") {
      // Multiple match — return daftar nama (tanpa detail)
      return res.json({
        success: true,
        type: "multiple",
        matches: result.matches,
      });
    }

    // Single match — return detail (tanpa nomorWa)
    const d = result.data;
    res.json({
      success: true,
      type: "detail",
      data: {
        nama: d.nama,
        totalBayar: d.totalBayar,
        totalSeharusnya: d.totalSeharusnya,
        kurang: d.kurang,
        totalBulan: d.totalBulan,
        bulanKosong: d.bulanKosong,
        detail: d.dmMessage,
      },
    });
  } catch (err) {
    if (err.message.includes("tidak ditemukan")) {
      return res.status(404).json({ success: false, error: err.message });
    }
    console.error("Public iuran error:", err.message);
    res.status(500).json({ success: false, error: "Terjadi kesalahan server" });
  }
});

// ─── PUBLIC LANDING PAGE APIs ─────────────────────────────────────────────

// GET /api/public/angkatan-summary - Total dana, anggota, info lengkap
app.get("/api/public/angkatan-summary", async (req, res) => {
  try {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const limit = checkPublicRateLimit(ip);
    if (limit.blocked) {
      return res.status(429).json({ error: "Terlalu banyak permintaan", retryAfter: limit.retryAfter });
    }

    const { getIuranLeaderboard, getAllMembersStatus, getCurrentMonth, formatBulan } = require("./iuran");
    const { getAllPengeluaran, getPengeluaranSummary } = require("./pengeluaran");

    // Get all data in parallel
    const [leaderboard, allMembers, allPengeluaran, pengeluaranSummary] = await Promise.all([
      getIuranLeaderboard().catch(() => ({ members: [], totalBulan: 0 })),
      getAllMembersStatus().catch(() => []),
      getAllPengeluaran().catch(() => []),
      getPengeluaranSummary().catch(() => ({})),
    ]);

    // Calculate totals
    const totalAnggota = allMembers.length;
    const sudahBayar = allMembers.filter(m => m.status === "lunas").length;
    const belumBayar = totalAnggota - sudahBayar;
    const progress = totalAnggota > 0 ? Math.round((sudahBayar / totalAnggota) * 100) : 0;

    // Calculate total iuran collected (all time)
    let totalIuran = 0;
    for (const m of leaderboard.members) {
      totalIuran += m.totalBayar;
    }

    // Calculate total pengeluaran
    let totalPengeluaran = 0;
    for (const item of allPengeluaran) {
      totalPengeluaran += item.nominal;
    }

    // Dana tersedia
    const danaTersedia = totalIuran - totalPengeluaran;

    // Latest 5 pengeluaran
    const latestPengeluaran = [...allPengeluaran]
      .sort((a, b) => new Date(b.tanggal?.split("/").reverse().join("-") || 0) - new Date(a.tanggal?.split("/").reverse().join("-") || 0))
      .slice(0, 5);

    res.json({
      success: true,
      currentMonth: formatBulan(getCurrentMonth()),
      totalAnggota,
      sudahBayar,
      belumBayar,
      progress,
      totalIuran,
      totalPengeluaran,
      danaTersedia,
      leaderboard: leaderboard.members.slice(0, 10),
      latestPengeluaran,
    });
  } catch (error) {
    console.error("Public angkatan-summary error:", error);
    res.status(500).json({ success: false, error: "Gagal mengambil data" });
  }
});

// GET /api/public/leaderboard - Full leaderboard
app.get("/api/public/leaderboard", async (req, res) => {
  try {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const limit = checkPublicRateLimit(ip);
    if (limit.blocked) {
      return res.status(429).json({ error: "Terlalu banyak permintaan", retryAfter: limit.retryAfter });
    }

    const { getIuranLeaderboard } = require("./iuran");
    const data = await getIuranLeaderboard();
    res.json({ success: true, ...data });
  } catch (error) {
    console.error("Public leaderboard error:", error);
    res.status(500).json({ success: false, error: "Gagal mengambil leaderboard" });
  }
});

// GET /api/public/bulan-ini - Current month progress
app.get("/api/public/bulan-ini", async (req, res) => {
  try {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const limit = checkPublicRateLimit(ip);
    if (limit.blocked) {
      return res.status(429).json({ error: "Terlalu banyak permintaan", retryAfter: limit.retryAfter });
    }

    const { getIuranSummary } = require("./iuran");
    const summary = await getIuranSummary();
    res.json({ success: true, ...summary });
  } catch (error) {
    console.error("Public bulan-ini error:", error);
    res.status(500).json({ success: false, error: "Gagal mengambil data" });
  }
});

// GET /api/public/cashflow - Cashflow summary
app.get("/api/public/cashflow", async (req, res) => {
  try {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const limit = checkPublicRateLimit(ip);
    if (limit.blocked) {
      return res.status(429).json({ error: "Terlalu banyak permintaan", retryAfter: limit.retryAfter });
    }

    const { getIuranTrend, formatBulan } = require("./iuran");
    const { getPengeluaranSummary } = require("./pengeluaran");
    const { parseRupiah } = require("./utils/uang");

    const pengeluaranByMonth = await getPengeluaranSummary().catch(() => ({}));

    // Fetch spreadsheet for actual nominal
    const { google } = require("googleapis");
    const pathMod = require("path");
    const auth = new google.auth.GoogleAuth({
      keyFile: pathMod.join(__dirname, "credentials.json"),
      scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
    });
    const client = await auth.getClient();
    const sheets = google.sheets({ version: "v4", auth: client });
    const sheetRes = await sheets.spreadsheets.values.get({
      spreadsheetId: "1pThkIFIaR920okUQnlDkYT0nvWNxa80UlCJx9pIztR0",
      range: "Iuran!A:ZZ",
    });
    const rows = sheetRes.data.values || [];
    const header = rows[0].map((h) => String(h).trim());

    const cashflow = [];
    for (let i = 0; i < header.length; i++) {
      const h = header[i];
      if (!/^\d{4}-\d{1,2}$/.test(h)) continue;

      let pemasukan = 0;
      for (const row of rows.slice(1)) {
        if (!row[0]) continue;
        const val = parseRupiah(row[i] || "");
        if (val > 0) pemasukan += val;
      }

      const pengeluaranData = pengeluaranByMonth[h] || { totalPengeluaran: 0 };
      cashflow.push({
        bulan: h,
        bulanFormatted: formatBulan(h),
        pemasukan,
        pengeluaran: pengeluaranData.totalPengeluaran,
        saldo: pemasukan - pengeluaranData.totalPengeluaran,
      });
    }

    cashflow.sort((a, b) => {
      const [ya, ma] = a.bulan.split("-").map(Number);
      const [yb, mb] = b.bulan.split("-").map(Number);
      return (ya * 12 + ma) - (yb * 12 + mb);
    });

    let totalPemasukan = 0;
    let totalPengeluaran = 0;
    for (const cf of cashflow) {
      totalPemasukan += cf.pemasukan;
      totalPengeluaran += cf.pengeluaran;
    }

    res.json({
      success: true,
      cashflow,
      totalPemasukan,
      totalPengeluaran,
      saldoAkhir: totalPemasukan - totalPengeluaran,
    });
  } catch (error) {
    console.error("Public cashflow error:", error);
    res.status(500).json({ success: false, error: "Gagal mengambil data cashflow" });
  }
});

// GET /api/public/members - All members with current month status
app.get("/api/public/members", async (req, res) => {
  try {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const limit = checkPublicRateLimit(ip);
    if (limit.blocked) {
      return res.status(429).json({ error: "Terlalu banyak permintaan", retryAfter: limit.retryAfter });
    }

    const { getAllMembersStatus, getIuranLeaderboard, getProfiles, formatBulan, getCurrentMonth } = require("./iuran");
    const norm = s => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
    const [members, leaderboard, profiles] = await Promise.all([
      getAllMembersStatus().catch(() => []),
      getIuranLeaderboard().catch(() => ({ members: [] })),
      getProfiles().catch(() => ({})),
    ]);

    // Merge leaderboard totals into members
    const leaderMap = {};
    for (const lb of leaderboard.members) {
      leaderMap[lb.nama] = { totalBayar: lb.totalBayar, bulanBayar: lb.bulanBayar, bulanTotal: lb.bulanTotal };
    }

    const enriched = members.map(m => {
      const prof = profiles[norm(m.nama)] || {};
      return {
        nama: m.nama,
        jurusan: prof.jurusan || "",
        email: prof.email || "",
        status: m.status,
        nominal: m.nominal || 0,
        ...(leaderMap[m.nama] || { totalBayar: 0, bulanBayar: 0, bulanTotal: 0 }),
      };
    });

    res.json({
      success: true,
      currentMonth: formatBulan(getCurrentMonth()),
      total: enriched.length,
      members: enriched,
    });
  } catch (error) {
    console.error("Public members error:", error);
    res.status(500).json({ success: false, error: "Gagal mengambil data anggota" });
  }
});

// GET /api/public/pengeluaran - All expenses, grouped by month
app.get("/api/public/pengeluaran", async (req, res) => {
  try {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const limit = checkPublicRateLimit(ip);
    if (limit.blocked) {
      return res.status(429).json({ error: "Terlalu banyak permintaan", retryAfter: limit.retryAfter });
    }

    const { getAllPengeluaran, getPengeluaranSummary } = require("./pengeluaran");
    const { formatBulan } = require("./iuran");
    const [allItems, summary] = await Promise.all([
      getAllPengeluaran().catch(() => []),
      getPengeluaranSummary().catch(() => ({})),
    ]);

    // Sort by tanggal descending (newest first)
    allItems.sort((a, b) => {
      const parseDate = (t) => {
        if (!t) return 0;
        const parts = t.split("/");
        return new Date(+parts[2], +parts[1] - 1, +parts[0]).getTime();
      };
      return parseDate(b.tanggal) - parseDate(a.tanggal);
    });

    // Build monthly summaries
    const bulanKeys = Object.keys(summary).sort();
    const byMonth = [];
    let grandTotal = 0;
    for (const key of bulanKeys) {
      const s = summary[key];
      grandTotal += s.totalPengeluaran;
      byMonth.push({
        bulan: key,
        bulanFormatted: key === "unknown" || !key ? "Tanpa Bulan" : formatBulan(key),
        total: s.totalPengeluaran,
        count: s.items.length,
        items: s.items.sort((a, b) => {
          const parseDate = (t) => {
            if (!t) return 0;
            const parts = t.split("/");
            return new Date(+parts[2], +parts[1] - 1, +parts[0]).getTime();
          };
          return parseDate(b.tanggal) - parseDate(a.tanggal);
        }),
      });
    }

    res.json({
      success: true,
      total: grandTotal,
      itemCount: allItems.length,
      items: allItems,
      byMonth,
    });
  } catch (error) {
    console.error("Public pengeluaran error:", error);
    res.status(500).json({ success: false, error: "Gagal mengambil data pengeluaran" });
  }
});

// ===============================
// PRIVATE ROUTES (auth required)
// ===============================

// Get all DM queue items with status
app.get("/api/dm/queue", async (req, res) => {
  try {
    let dmQueue = { items: [] };
    try {
      const queuePath = path.join(__dirname, "dm_queue.json");
      const queueData = await fs.readFile(queuePath, "utf8");
      dmQueue = JSON.parse(queueData);
    } catch (e) {}

    const items = (dmQueue.items || []).map((item) => ({
      nama: item.nama,
      nomorWa: item.nomorWa?.slice(-4) ? `****${item.nomorWa.slice(-4)}` : "****",
      status: item.status,
      attempts: item.attempts || 0,
      addedAt: item.addedAt,
      processedAt: item.processedAt || null,
    }));

    const pending = items.filter(i => i.status === "pending").length;
    const sukses = items.filter(i => i.status === "sukses").length;
    const gagal = items.filter(i => i.status === "gagal").length;

    res.json({
      items,
      stats: { pending, sukses, gagal, total: items.length },
      meta: dmQueue.meta || {},
      createdAt: dmQueue.createdAt || null,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get pending messages (DM Queue details)
app.get("/api/messages/pending", async (req, res) => {
  try {
    let dmQueue = { items: [], meta: {} };
    try {
      const queuePath = path.join(__dirname, "dm_queue.json");
      const queueData = await fs.readFile(queuePath, "utf8");
      dmQueue = JSON.parse(queueData);
    } catch (e) {}

    const pendingItems = (dmQueue.items || [])
      .filter(i => i.status === "pending")
      .map((item, index) => ({
        id: index + 1,
        nama: item.nama,
        nomorWa: item.nomorWa?.slice(-4) ? `****${item.nomorWa.slice(-4)}` : "****",
        status: item.status,
        attempts: item.attempts || 0,
        addedAt: item.addedAt,
        estimatedSend: estimateSendTime(index), // Perkiraan waktu kirim
      }));

    // Get message template yang akan dikirim (preview)
    let messageTemplate = "";
    try {
      const { getVariedMessageWithPaymentLink } = require("./smartEngagement");
      const now = new Date();
      const bulan = `${now.getFullYear()}-${now.getMonth() + 1}`;
      messageTemplate = getVariedMessageWithPaymentLink("Contoh Nama", bulan, "6281234567890");
    } catch (e) {
      messageTemplate = "(Template tidak tersedia)";
    }

    res.json({
      count: pendingItems.length,
      meta: dmQueue.meta || {},
      messagePreview: messageTemplate,
      items: pendingItems.slice(0, 20), // Limit 20 untuk performa
      hasMore: pendingItems.length > 20,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get scheduled/upcoming bot activities
app.get("/api/messages/scheduled", async (req, res) => {
  try {
    const pool = require("./messagePool");
    const now = new Date();
    const scheduled = [];

    // Check untuk event reminders yang akan datang
    const nextEvent = pool.getNextEvent();
    if (nextEvent && nextEvent.daysLeft <= 7) {
      scheduled.push({
        type: "event_reminder",
        title: `Pengingat: ${nextEvent.event.title}`,
        description: `H-${nextEvent.daysLeft} ${nextEvent.event.title}`,
        emoji: nextEvent.event.emoji || "📅",
        estimatedTime: "Saat ada aktivitas grup",
        priority: nextEvent.daysLeft <= 3 ? "high" : "normal",
      });
    }

    // Check DM queue status
    let dmQueue = { items: [] };
    try {
      const queuePath = path.join(__dirname, "dm_queue.json");
      const queueData = await fs.readFile(queuePath, "utf8");
      dmQueue = JSON.parse(queueData);
    } catch (e) {}

    const pendingDMs = (dmQueue.items || []).filter(i => i.status === "pending");
    if (pendingDMs.length > 0) {
      const nextPerson = pendingDMs[0];
      scheduled.push({
        type: "dm_reminder",
        title: "DM Pengingat Iuran",
        description: `Akan mengirim ke ${nextPerson.nama}`,
        emoji: "💬",
        estimatedTime: "08:00 - 22:00 WIB (setiap jam)",
        priority: "normal",
        pendingCount: pendingDMs.length,
      });
    }

    // Check for daily greeting (if enabled)
    const hour = now.getHours();
    if (hour < 10) {
      scheduled.push({
        type: "daily_activity",
        title: "Aktivitas Harian",
        description: "Bot akan merespon jika ada pesan di grup",
        emoji: "🤖",
        estimatedTime: "Saat ada pesan masuk",
        priority: "low",
      });
    }

    // Summary iuran check (biasanya awal bulan)
    const date = now.getDate();
    if (date <= 7) {
      scheduled.push({
        type: "iuran_summary",
        title: "Ringkasan Iuran Bulanan",
        description: "Broadcast ringkasan iuran ke grup",
        emoji: "💰",
        estimatedTime: "Awal bulan (jika belum terkirim)",
        priority: "normal",
      });
    }

    res.json({
      count: scheduled.length,
      items: scheduled,
      serverTime: toWIB(),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/dm/send - enqueue single DM (adds to dm_queue.json)
app.post("/api/dm/send", async (req, res) => {
  try {
    const { number, message } = req.body || {};

    if (!number || !message) {
      return res.status(400).json({ success: false, error: "Missing number or message" });
    }

    const clean = String(number).replace(/[\s+\-()]/g, "");
    if (!/^62\d{8,13}$/.test(clean)) {
      return res.status(400).json({ success: false, error: "Invalid phone number format. Use 628xxx..." });
    }

    const queuePath = path.join(__dirname, "dm_queue.json");
    let queue = { items: [], meta: null, createdAt: null };
    try {
      const data = await fs.readFile(queuePath, "utf8");
      queue = JSON.parse(data);
    } catch (e) {
      // file may not exist yet
    }

    // Prepend to queue so it's attempted soon
    const item = {
      nama: "API",
      nomorWa: clean,
      status: "pending",
      attempts: 0,
      addedAt: new Date().toISOString(),
      customMessage: message,
    };

    queue.items = [item, ...(queue.items || [])];
    queue.createdAt = queue.createdAt || new Date().toISOString();

    await fs.writeFile(queuePath, JSON.stringify(queue, null, 2));

    return res.json({ success: true, message: "DM sent successfully" });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/broadcast - enqueue DM broadcast to all anggota (uses iuran.getAllMembersStatus)
app.post("/api/broadcast", async (req, res) => {
  try {
    const { message } = req.body || {};
    if (!message) return res.status(400).json({ success: false, error: "Missing message" });

    const { getAllMembersStatus } = require("./iuran");
    const members = await getAllMembersStatus(true).catch(() => []);
    const targets = (members || []).filter(m => m.nomorWa);

    const queuePath = path.join(__dirname, "dm_queue.json");
    let queue = { items: [], meta: null, createdAt: null };
    try {
      const data = await fs.readFile(queuePath, "utf8");
      queue = JSON.parse(data);
    } catch (e) {}

    const existing = new Set((queue.items || []).map(i => String(i.nomorWa)));
    let added = 0;

    for (const t of targets) {
      const clean = String(t.nomorWa).replace(/[\s+\-()]/g, "");
      if (!/^62\d{8,13}$/.test(clean)) continue;
      if (existing.has(clean)) continue;

      queue.items.push({
        nama: t.nama || "",
        nomorWa: clean,
        status: "pending",
        attempts: 0,
        addedAt: new Date().toISOString(),
        customMessage: message,
      });
      existing.add(clean);
      added++;
    }

    queue.createdAt = queue.createdAt || new Date().toISOString();
    await fs.writeFile(queuePath, JSON.stringify(queue, null, 2));

    return res.json({ success: true, message: "Broadcast queued", totalRecipients: added });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/dm/clear - remove all pending items from DM queue
app.post("/api/dm/clear", async (req, res) => {
  try {
    const queuePath = path.join(__dirname, "dm_queue.json");
    let queue = { items: [], meta: null, createdAt: null };
    try {
      const data = await fs.readFile(queuePath, "utf8");
      queue = JSON.parse(data);
    } catch (e) {}

    const before = (queue.items || []).length;
    const remaining = (queue.items || []).filter(i => i.status && i.status !== "pending");
    const clearedCount = before - remaining.length;

    queue.items = remaining;
    await fs.writeFile(queuePath, JSON.stringify(queue, null, 2));

    return res.json({ success: true, message: "Queue cleared", clearedCount });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/bot/next-action - next scheduled bot cron action with detail
app.get("/api/bot/next-action", async (req, res) => {
  try {
    const now = new Date();
    const wib = new Date(now.getTime() + 7 * 3600 * 1000);
    const m = wib.getUTCMinutes();
    const day = wib.getUTCDate();

    function nextWIBTime(targetH, targetM = 0) {
      const c = new Date(wib);
      c.setUTCHours(targetH, targetM, 0, 0);
      if (c.getTime() <= wib.getTime()) c.setUTCDate(c.getUTCDate() + 1);
      return new Date(c.getTime() - 7 * 3600 * 1000);
    }

    const actions = [];

    // Calculate exact next */3 cron time (accounting for seconds)
    const nextCron3 = new Date(wib);
    const nextMin3 = m - (m % 3) + 3;
    nextCron3.setUTCMinutes(nextMin3, 0, 0);
    const nextCron3UTC = new Date(nextCron3.getTime() - 7 * 3600 * 1000);

    // ── Fetch rich details first so we can attach per-action ──
    let dmDetail = null;
    try {
      const raw = await fs.readFile(path.join(__dirname, "dm_queue.json"), "utf8");
      const dq = JSON.parse(raw);
      const allItems = dq.items || [];
      const pending = allItems.filter(i => i.status === "pending");
      const sukses = allItems.filter(i => i.status === "sukses");
      const gagal = allItems.filter(i => i.status === "gagal");
      const BATCH_SIZE = 2;
      if (pending.length > 0) {
        const first = pending[0];
        const sent = sukses.length;
        const batchNum = Math.floor(sent / BATCH_SIZE) + 1;
        const posInBatch = (sent % BATCH_SIZE) + 1;
        // Generate sample message for the next pending person
        let messageContent = null;
        try {
          const { getVariedMessageWithPaymentLink } = require("./smartEngagement");
          const bulan = nowWIBDate().toLocaleString("id-ID", { month: "long" });
          const cleanNomor = first.nomorWa.toString().replace(/[\s\-\+]/g, "");
          messageContent = getVariedMessageWithPaymentLink(first.nama, bulan, cleanNomor);
        } catch {}
        dmDetail = {
          target: first.nama || first.nomorWa,
          destination: `Batch ${batchNum} (${posInBatch}/${BATCH_SIZE})`,
          count: pending.length,
          preview: `Terkirim ${sent} · Sisa ${pending.length} · Gagal ${gagal.length}`,
          messageContent,
        };
      } else if (sukses.length > 0) {
        dmDetail = {
          target: "Semua terkirim",
          destination: "DM",
          count: 0,
          preview: `${sukses.length} terkirim · ${gagal.length} gagal`,
        };
      }
    } catch {}

    let thankDetail = null;
    try {
      const raw = await fs.readFile(path.join(__dirname, "thank_queue.json"), "utf8");
      const tq = JSON.parse(raw);
      const pending = (tq.items || []).filter(i => !i.sentAt && i.status !== "sent");
      if (pending.length > 0) {
        thankDetail = {
          target: pending[0].nama,
          destination: "DM",
          count: pending.length,
          preview: "Ucapan terima kasih sudah bayar iuran",
          messageContent: `Hai ${pending[0].nama} 👋\n\nTerima kasih sudah bayar iuran bulan ini. Kontribusi kamu sangat berarti buat komunitas kita 🙏`,
        };
      }
    } catch {}

    let eventDetail = null;
    try {
      const pool = require("./messagePool");
      const ev = pool.getNextEvent();
      if (ev) {
        eventDetail = {
          target: ev.event.title,
          destination: "Grup",
          count: null,
          preview: `H-${ev.daysLeft} — reminder ke seluruh anggota`,
          messageContent: ev.event.description || `Reminder: ${ev.event.title} tinggal H-${ev.daysLeft} lagi!`,
        };
      }
    } catch {}

    let aiDetail = null;
    let aiSendTime = null;
    try {
      const raw = await fs.readFile(path.join(__dirname, "ai_queue.json"), "utf8");
      const aq = JSON.parse(raw);
      const pending = (aq.items || []).filter(i => i.status === "pending");
      if (pending.length > 0) {
        const first = pending[0];
        aiDetail = {
          target: first.userName || first.userId,
          destination: "DM",
          count: pending.length,
          preview: (first.aiResponse || first.originalMessage || "").substring(0, 70),
          messageContent: first.aiResponse || null,
          originalMessage: first.originalMessage || null,
        };
        // Use actual scheduled send time if available, fallback to cron time
        if (first.scheduledSendAt) {
          aiSendTime = new Date(first.scheduledSendAt);
          // If scheduled time already passed, item should be sending soon — show small countdown
          if (aiSendTime <= now) aiSendTime = new Date(now.getTime() + 5000);
        }
      }
    } catch {}

    // ── Build actions list ──
    const h = wib.getUTCHours();

    actions.push({ label: "DM Queue Start (08:00)", emoji: "📨", time: nextWIBTime(8), type: "dm", detail: dmDetail });

    // Show next DM hourly cron (only future ones today, or tomorrow's first)
    if (h >= 9 && h < 22 && dmDetail && dmDetail.count > 0) {
      // Bot is actively processing DMs today — show next hourly check
      const nextH = h < 21 ? h + 1 : 9;
      const nextT = h < 21 ? nextWIBTime(nextH) : nextWIBTime(9);
      actions.push({ label: `DM Pengingat Iuran (${String(nextH).padStart(2,"0")}:00)`, emoji: "📨", time: nextT, type: "dm", detail: dmDetail });
    } else {
      // Outside working hours or no pending — show next available
      for (let th = 9; th <= 21; th++) {
        const t = nextWIBTime(th);
        if (t > now) {
          actions.push({ label: `DM Pengingat Iuran (${String(th).padStart(2,"0")}:00)`, emoji: "📨", time: t, type: "dm", detail: dmDetail });
          break;
        }
      }
    }

    actions.push({ label: "Event Reminder (09:00)", emoji: "📅", time: nextWIBTime(9), type: "event", detail: eventDetail });
    actions.push({ label: "Thank You Queue (14:00)", emoji: "🙏", time: nextWIBTime(14), type: "thankyou", detail: thankDetail });
    actions.push({ label: "Thank You Queue (16:00)", emoji: "🙏", time: nextWIBTime(16), type: "thankyou", detail: thankDetail });
    if (day >= 5 && day <= 7)
      actions.push({ label: "Badge Check (20:00)", emoji: "🏅", time: nextWIBTime(20), type: "badge", detail: null });

    if (aiDetail) {
      // Use actual scheduled send time if available, otherwise fallback to cron time
      const aiTime = aiSendTime || nextCron3UTC;
      actions.push({ label: "AI Response", emoji: "🤖", time: aiTime, type: "ai", detail: aiDetail });
    }

    // Dormant greeting info
    let dormantDetail = null;
    try {
      const dormantGreeting = require("./dormant-greeting");
      const stats = dormantGreeting.getStats();
      if (stats.totalMembers > 0) {
        const pending = stats.totalNoReply;
        const tagih = stats.shouldTagih;
        dormantDetail = {
          target: `${stats.totalMembers} member`,
          destination: "DM",
          count: pending + tagih,
          preview: `Disapa: ${stats.greetedThisMonth} · Bales: ${stats.totalReplied} · Belum: ${pending} · Siap tagih: ${tagih}`,
        };
      }
      // Show dormant greeting as upcoming action (manual trigger via /sapa-dormant)
      if (dormantDetail) {
        actions.push({ label: "Sapa Dormant (/sapa-dormant)", emoji: "👋", time: nextWIBTime(10), type: "system", detail: dormantDetail });
      }
    } catch {}

    actions.sort((a, b) => a.time - b.time);

    const toItem = (a) => ({
      label: a.label,
      emoji: a.emoji,
      type: a.type,
      scheduledAt: a.time.toISOString(),
      secondsLeft: Math.max(0, Math.floor((a.time - now) / 1000)),
      detail: a.detail || null,
    });

    res.json({
      next: toItem(actions[0]),
      upcoming: actions.slice(0, 8).map(toItem),
      serverTime: toWIB(),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/messages/incoming - recent incoming WhatsApp messages parsed from PM2 logs
app.get("/api/messages/incoming", async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 30;
    const raw = await execPromise(`pm2 logs wa-bot --nostream --lines 400 2>&1`);
    const lines = raw.split("\n");
    const messages = [];

    for (let i = 0; i < lines.length; i++) {
      const parsed = parseLogLine(lines[i]);
      const msgMatch = parsed.message.match(/📩 Message: "(.+?)" from (.+)/);
      if (!msgMatch) continue;

      const text = msgMatch[1].trim();
      const from = msgMatch[2].trim();

      // Look ahead for isGroup/remoteJid context line
      let isGroup = false;
      let remoteJid = from;
      for (let j = i + 1; j <= i + 3 && j < lines.length; j++) {
        const next = parseLogLine(lines[j]);
        const gm = next.message.match(/📊 isGroup=(true|false),\s*remoteJid=(.+)/);
        if (gm) { isGroup = gm[1] === "true"; remoteJid = gm[2].trim(); break; }
      }

      messages.push({
        from,
        remoteJid,
        isGroup,
        text,
        timestamp: parsed.timestamp || null,
      });
    }

    // Newest first, deduplicate consecutive duplicates
    const unique = [];
    const seen = new Set();
    for (const m of messages.reverse()) {
      const key = `${m.from}|${m.text}|${m.timestamp}`;
      if (!seen.has(key)) { seen.add(key); unique.push(m); }
      if (unique.length >= limit) break;
    }

    res.json({ count: unique.length, items: unique });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/messages/today-detail - messages grouped by hour with reply info
app.get("/api/messages/today-detail", async (req, res) => {
  try {
    const messages = await getTodayMessages();

    // Group by hour (newest first within each hour)
    const grouped = {};
    for (let h = 0; h < 24; h++) {
      grouped[h] = [];
    }
    for (const msg of [...messages].reverse()) {
      const h = msg.hour != null ? msg.hour : 0;
      grouped[h].push(msg);
    }

    const now = nowWIBDate();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

    res.json({ date: todayStr, grouped, total: messages.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/ai-queue - AI conversation queue
app.get("/api/ai-queue", async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 20;
    const queuePath = path.join(__dirname, "ai_queue.json");
    let data = { date: null, items: [] };
    try {
      const raw = await fs.readFile(queuePath, "utf8");
      data = JSON.parse(raw);
    } catch (e) {}

    const items = data.items || [];
    const stats = {
      total:   items.length,
      sent:    items.filter(i => i.status === "sent").length,
      pending: items.filter(i => i.status === "pending").length,
      failed:  items.filter(i => i.status === "failed" || i.error).length,
    };

    // Sort: pending first (by createdAt asc), then sent/failed (by processedAt desc)
    const STATUS_ORDER = { pending: 0, failed: 1, sent: 2 };
    const recent = [...items]
      .sort((a, b) => {
        const oa = STATUS_ORDER[a.status] ?? 3;
        const ob = STATUS_ORDER[b.status] ?? 3;
        if (oa !== ob) return oa - ob;
        // Within same status: pending → oldest first (FIFO), sent/failed → newest first
        if (a.status === "pending") return new Date(a.createdAt) - new Date(b.createdAt);
        return new Date(b.processedAt || b.createdAt) - new Date(a.processedAt || a.createdAt);
      })
      .slice(0, limit)
      .map(i => ({
        id:              i.id,
        userName:        i.userName || "—",
        originalMessage: i.originalMessage,
        aiResponse:      i.aiResponse,
        status:          i.status,
        createdAt:       i.createdAt ? toWIB(i.createdAt) : null,
        processedAt:     i.processedAt ? toWIB(i.processedAt) : null,
        attempts:        i.attempts || 0,
        error:           i.error || null,
      }));

    res.json({ date: data.date, stats, items: recent, total: items.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Helper: Estimate send time based on queue position
function estimateSendTime(position) {
  // Bot mengirim setiap ~20 menit, hanya jam 08:00-20:00 WIB
  const now = nowWIBDate();
  let hour = now.getHours();
  let estimatedMinutes = position * 20;

  // Jika di luar jam kirim, mulai dari jam 8 besok
  if (hour < 8 || hour >= 20) {
    const next = new Date(now);
    if (hour >= 20) next.setDate(next.getDate() + 1);
    next.setHours(8, 0, 0, 0);
    return toWIB(next);
  }

  // Hitung estimasi
  const estimated = new Date(now.getTime() + estimatedMinutes * 60 * 1000);

  // Jika melewati jam 20, lanjut besok jam 8
  if (estimated.getHours() >= 20) {
    const remainingMinutes = estimatedMinutes - ((20 - hour) * 60);
    const nextDay = new Date(now);
    nextDay.setDate(nextDay.getDate() + 1);
    nextDay.setHours(8, 0, 0, 0);
    nextDay.setMinutes(remainingMinutes % (12 * 60)); // 12 jam window per hari
    return toWIB(nextDay);
  }

  return toWIB(estimated);
}

// ===============================
// ANALYTICS
// ===============================

// Get analytics data (daily summary + hourly distribution + today's stats)
app.get("/api/analytics", async (req, res) => {
  try {
    const analyticsData = await getAnalyticsData();
    const hourlyAvg = await getHourlyAverage();

    // Build today's date string (no zero-padding, same format as analytics.js)
    const todayDate = nowWIBDate();
    const today = `${todayDate.getFullYear()}-${todayDate.getMonth() + 1}-${todayDate.getDate()}`;

    // Derive today's stats from message_log.json (single source of truth)
    // so chart numbers match the detail modal exactly
    let daily = analyticsData.daily;
    let todayHourly = analyticsData.todayHourly;
    const todayInDaily = daily.some(d => d.date === today);

    let todayMsgs = [];
    try {
      todayMsgs = await getTodayMessages();
    } catch (_) {}

    // Override todayHourly with message_log counts (incoming messages)
    // so Peak Hours chart matches the hour detail modal
    if (todayMsgs.length > 0) {
      const hourlyFromLog = new Array(24).fill(0);
      for (const msg of todayMsgs) {
        const h = msg.hour != null ? msg.hour : 0;
        hourlyFromLog[h]++;
      }
      todayHourly = hourlyFromLog;
    }

    if (!todayInDaily) {
      try {
        const statsRaw = await fs.readFile(path.join(__dirname, "message_stats.json"), "utf8");
        const msgStats = JSON.parse(statsRaw);
        if (msgStats.date === today) {
          // Derive ai/autorespond/miss counts from message_log
          let aiCount = 0, arHits = 0, arMisses = 0;
          for (const msg of todayMsgs) {
            if (msg.replyType === "ai") aiCount++;
            else if (msg.replyType === "autorespond") arHits++;
            else if (!msg.replyType || msg.replyType === "no-reply") arMisses++;
          }

          daily = [
            { date: today, total: todayMsgs.length, dm: msgStats.dm || 0, group: msgStats.group || 0, ai: aiCount, autorespond: arHits, arMisses },
            ...daily,
          ];
        }
      } catch (e) { /* message_stats.json belum ada */ }
    }

    res.json({
      ...analyticsData,
      daily,
      todayHourly,
      hourlyAvg,
    });
  } catch (error) {
    console.error("Error fetching analytics:", error);
    res.status(500).json({ error: error.message });
  }
});

// Get iuran (payment) trend data by month
app.get("/api/analytics/iuran-trend", async (req, res) => {
  try {
    const { getIuranTrend } = require("./iuran");
    const trendData = await getIuranTrend();
    res.json(trendData);
  } catch (error) {
    console.error("Error fetching iuran trend:", error);
    res.status(500).json({ error: error.message });
  }
});

// ===============================
// PENGELUARAN (EXPENSE) MANAGEMENT
// ===============================

// GET /api/pengeluaran - list all (optional ?bulan=2026-3)
app.get("/api/pengeluaran", async (req, res) => {
  try {
    const { getAllPengeluaran } = require("./pengeluaran");
    const bulan = req.query.bulan || null;
    const data = await getAllPengeluaran(bulan);
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/pengeluaran - create new
app.post("/api/pengeluaran", async (req, res) => {
  try {
    const { createPengeluaran } = require("./pengeluaran");
    const entry = await createPengeluaran(req.body);
    res.json({ success: true, data: entry });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// PUT /api/pengeluaran/:id - update
app.put("/api/pengeluaran/:id", async (req, res) => {
  try {
    const { updatePengeluaran } = require("./pengeluaran");
    const entry = await updatePengeluaran(req.params.id, req.body);
    res.json({ success: true, data: entry });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// DELETE /api/pengeluaran/:id - delete
app.delete("/api/pengeluaran/:id", async (req, res) => {
  try {
    const { deletePengeluaran } = require("./pengeluaran");
    const deleted = await deletePengeluaran(req.params.id);
    res.json({ success: true, data: deleted });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// GET /api/iuran/leaderboard - leaderboard across all months
app.get("/api/iuran/leaderboard", async (req, res) => {
  try {
    const { getIuranLeaderboard } = require("./iuran");
    const data = await getIuranLeaderboard();
    res.json({ success: true, ...data });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/iuran/cashflow - cashflow per bulan (pemasukan iuran + pengeluaran)
app.get("/api/iuran/cashflow", async (req, res) => {
  try {
    const { getIuranTrend, formatBulan, getCurrentMonth } = require("./iuran");
    const { getPengeluaranSummary, getAllPengeluaran } = require("./pengeluaran");
    const { parseRupiah } = require("./utils/uang");

    // Get iuran data from spreadsheet
    const trend = await getIuranTrend();
    const pengeluaranByMonth = await getPengeluaranSummary();

    // Build cashflow per month
    // trend has { labels: ['Januari 2026', ...], paid: [count, ...] }
    // We need actual nominal amounts per month from the spreadsheet
    const { google } = require("googleapis");
    const pathMod = require("path");
    const auth = new google.auth.GoogleAuth({
      keyFile: pathMod.join(__dirname, "credentials.json"),
      scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
    });
    const client = await auth.getClient();
    const sheets = google.sheets({ version: "v4", auth: client });
    const sheetRes = await sheets.spreadsheets.values.get({
      spreadsheetId: "1pThkIFIaR920okUQnlDkYT0nvWNxa80UlCJx9pIztR0",
      range: "Iuran!A:ZZ",
    });
    const rows = sheetRes.data.values || [];
    const header = rows[0].map((h) => String(h).trim());

    // Find month columns
    const cashflow = [];
    for (let i = 0; i < header.length; i++) {
      const h = header[i];
      if (!/^\d{4}-\d{1,2}$/.test(h)) continue;

      // Include ALL months (including future) - members may pay ahead
      let pemasukan = 0;
      let jumlahBayar = 0;
      for (const row of rows.slice(1)) {
        if (!row[0]) continue;
        const val = parseRupiah(row[i] || "");
        if (val > 0) {
          pemasukan += val;
          jumlahBayar++;
        }
      }

      const pengeluaranData = pengeluaranByMonth[h] || { totalPengeluaran: 0, items: [] };

      cashflow.push({
        bulan: h,
        bulanFormatted: formatBulan(h),
        pemasukan,
        jumlahBayar,
        pengeluaran: pengeluaranData.totalPengeluaran,
        pengeluaranItems: pengeluaranData.items,
        saldo: pemasukan - pengeluaranData.totalPengeluaran,
      });
    }

    // Sort by month ascending
    cashflow.sort((a, b) => {
      const [ya, ma] = a.bulan.split("-").map(Number);
      const [yb, mb] = b.bulan.split("-").map(Number);
      return (ya * 12 + ma) - (yb * 12 + mb);
    });

    // Calculate running saldo
    let totalPemasukan = 0;
    let totalPengeluaran = 0;
    for (const cf of cashflow) {
      totalPemasukan += cf.pemasukan;
      totalPengeluaran += cf.pengeluaran;
    }

    res.json({
      success: true,
      cashflow,
      totalPemasukan,
      totalPengeluaran,
      saldoAkhir: totalPemasukan - totalPengeluaran,
    });
  } catch (error) {
    console.error("Error fetching cashflow:", error);
    res.status(500).json({ error: error.message });
  }
});

// ===============================
// ===============================
// USER BAN MANAGEMENT
// ===============================

// GET /api/users - list all tracked users with ban status
app.get("/api/users", (req, res) => {
  try {
    const { getBanStatus } = require("./userBan");
    const fsSync = require("fs");
    const raw = fsSync.readFileSync(path.join(__dirname, "userBan.json"), "utf8");
    const data = JSON.parse(raw);
    const now = Date.now();

    const users = Object.entries(data.users || {}).map(([userId, u]) => {
      const banned = u.bannedUntil && now < u.bannedUntil;
      return {
        userId,
        name: u.name || null,
        spamCount: u.spamCount || 0,
        warningCount: u.warningCount || 0,
        lastMessageAt: u.lastMessageAt || null,
        banned: !!banned,
        bannedUntil: u.bannedUntil || null,
      };
    });

    // Sort: banned first, then by lastMessageAt desc
    users.sort((a, b) => {
      if (a.banned !== b.banned) return a.banned ? -1 : 1;
      return (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
    });

    res.json({ users });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/users/:userId/ban - manually ban a user
app.post("/api/users/:userId/ban", (req, res) => {
  try {
    const { banUser } = require("./userBan");
    const userId = decodeURIComponent(req.params.userId);
    banUser(userId);
    res.json({ success: true, message: `${userId} banned` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/users/:userId/unban - unban a user
app.post("/api/users/:userId/unban", (req, res) => {
  try {
    const { unbanUser } = require("./userBan");
    const userId = decodeURIComponent(req.params.userId);
    unbanUser(userId);
    res.json({ success: true, message: `${userId} unbanned` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/users/:userId - remove user from tracking
app.delete("/api/users/:userId", (req, res) => {
  try {
    const fsSync = require("fs");
    const banFile = path.join(__dirname, "userBan.json");
    const raw = fsSync.readFileSync(banFile, "utf8");
    const data = JSON.parse(raw);
    const userId = decodeURIComponent(req.params.userId);
    if (data.users[userId]) {
      delete data.users[userId];
      fsSync.writeFileSync(banFile, JSON.stringify(data, null, 2));
      res.json({ success: true });
    } else {
      res.status(404).json({ error: "User not found" });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===============================
// HELPERS
// ===============================
function formatUptime(ms) {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 0) return `${days}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${seconds}s`;
}

// ===============================
// AUTORESPOND MANAGEMENT
// ===============================

// Get full config + stats
app.get("/api/autorespond", async (req, res) => {
  try {
    const autorespond = require("./autorespond");
    const data = autorespond.getFullConfig();
    if (!data) return res.status(500).json({ error: "Failed to load config" });
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Toggle autorespond on/off
app.put("/api/autorespond/toggle", async (req, res) => {
  try {
    const autorespond = require("./autorespond");
    const { enabled } = req.body;
    if (typeof enabled !== "boolean") {
      return res.status(400).json({ error: "Field 'enabled' (boolean) wajib" });
    }
    const ok = autorespond.setEnabled(enabled);
    res.json({ success: ok, enabled });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Toggle AI fallback
app.put("/api/autorespond/ai-fallback", async (req, res) => {
  try {
    const autorespond = require("./autorespond");
    const { enabled } = req.body;
    if (typeof enabled !== "boolean") {
      return res.status(400).json({ error: "Field 'enabled' (boolean) wajib" });
    }
    const ok = autorespond.setFallbackToAI(enabled);

    // Sync Groq enabled state
    try {
      const { loadConfig, saveConfig } = require("./groq/groqClient");
      const groqConfig = await loadConfig();
      groqConfig.enabled = enabled;
      await saveConfig(groqConfig);
    } catch {}

    res.json({ success: ok, fallbackToAI: enabled });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===============================
// GROQ AI ENDPOINTS
// ===============================

app.get("/api/groq/config", async (req, res) => {
  try {
    const { loadConfig } = require("./groq/groqClient");
    const config = await loadConfig();
    // Mask API key for security
    const masked = { ...config };
    if (masked.apiKey) {
      const key = masked.apiKey;
      masked.apiKey = key.length > 8 ? key.substring(0, 4) + "****" + key.substring(key.length - 4) : "****";
      masked.hasApiKey = true;
    } else {
      masked.hasApiKey = false;
    }
    res.json(masked);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put("/api/groq/config", async (req, res) => {
  try {
    const { loadConfig, saveConfig } = require("./groq/groqClient");
    const current = await loadConfig();
    const updates = req.body;

    // Merge updates
    if (typeof updates.enabled === "boolean") current.enabled = updates.enabled;
    if (updates.apiKey && updates.apiKey !== "" && !updates.apiKey.includes("****")) {
      current.apiKey = updates.apiKey;
    }
    if (updates.model) current.model = updates.model;
    if (typeof updates.maxTokens === "number") current.maxTokens = updates.maxTokens;
    if (typeof updates.temperature === "number") current.temperature = updates.temperature;
    if (updates.systemPrompt) current.systemPrompt = updates.systemPrompt;

    await saveConfig(current);
    res.json({ success: true, enabled: current.enabled, model: current.model });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/groq/test", async (req, res) => {
  try {
    const { testConnection } = require("./groq/groqClient");
    const { apiKey } = req.body || {};
    const result = await testConnection(apiKey);
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get all entries (full detail)
app.get("/api/autorespond/entries", async (req, res) => {
  try {
    const autorespond = require("./autorespond");
    const entries = autorespond.getEntries();
    res.json({ entries });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create new entry
app.post("/api/autorespond/entries", async (req, res) => {
  try {
    const autorespond = require("./autorespond");
    const result = autorespond.addEntry(req.body);
    if (!result.success) return res.status(400).json(result);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update entry
app.put("/api/autorespond/entries/:id", async (req, res) => {
  try {
    const autorespond = require("./autorespond");
    const result = autorespond.updateEntry(req.params.id, req.body);
    if (!result.success) {
      const status = result.error.includes("tidak ditemukan") ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete entry
app.delete("/api/autorespond/entries/:id", async (req, res) => {
  try {
    const autorespond = require("./autorespond");
    const result = autorespond.deleteEntry(req.params.id);
    if (!result.success) return res.status(404).json(result);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Test match (dry run)
app.post("/api/autorespond/test", async (req, res) => {
  try {
    const autorespond = require("./autorespond");
    const { message } = req.body;
    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "Field 'message' (string) wajib" });
    }
    const result = autorespond.testMatch(message);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Reset stats
app.post("/api/autorespond/stats/reset", async (req, res) => {
  try {
    const autorespond = require("./autorespond");
    autorespond.resetStats();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Reload config from disk
app.post("/api/autorespond/reload", async (req, res) => {
  try {
    const autorespond = require("./autorespond");
    autorespond.reloadConfig();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===============================
// SELF-LEARN API
// ===============================
app.get("/api/selflearn", async (req, res) => {
  try {
    const selflearn = require("./selflearn");
    res.json({
      stats: selflearn.getStats(),
      learned: selflearn.getLearnedPatterns(),
      missed: selflearn.getMissedMessages().slice(-50), // last 50
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/selflearn/learned/:id", async (req, res) => {
  try {
    const selflearn = require("./selflearn");
    const result = selflearn.deleteLearnedPattern(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/selflearn/promote/:id", async (req, res) => {
  try {
    const selflearn = require("./selflearn");
    const result = selflearn.promoteToAutorespond(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===============================
// DORMANT GREETING API
// ===============================
app.get("/api/dormant-greeting", async (req, res) => {
  try {
    const dormantGreeting = require("./dormant-greeting");
    const stats = dormantGreeting.getStats();
    res.json(stats);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===============================
// SSE for real-time logs
// ===============================
app.get("/api/logs/stream", (req, res) => {
  // Check auth
  const apiKey = req.query.key;
  if (apiKey !== API_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  // Spawn pm2 logs — --lines 0 to skip history replay (only stream NEW logs)
  const logProcess = spawn("pm2", ["logs", "wa-bot", "--raw", "--lines", "0"]);

  logProcess.stdout.on("data", (data) => {
    const lines = data.toString().split("\n").filter(l => l.trim());
    lines.forEach(line => {
      const parsed = parseLogLine(line);
      const category = categorizeLog(parsed.message);
      res.write(`data: ${JSON.stringify({ message: parsed.message, category, timestamp: parsed.timestamp })}\n\n`);
    });
  });

  logProcess.stderr.on("data", (data) => {
    res.write(`data: ${JSON.stringify({ message: data.toString(), category: "error" })}\n\n`);
  });

  req.on("close", () => {
    logProcess.kill();
  });
});



// ===============================
// SERVE REACT DASHBOARD (static)
// ===============================
const DASHBOARD_DIST = path.join(__dirname, "dashboard", "dist");
app.use(express.static(DASHBOARD_DIST));

// SPA fallback — semua route yang bukan /api/* akan serve index.html
app.get(/^(?!\/api|\/health|\/cek-iuran|\/tk).*/, (req, res) => {
  res.sendFile(path.join(DASHBOARD_DIST, "index.html"));
});

// ===============================
// START SERVER
// ===============================
app.listen(PORT, () => {
  console.log(`🚀 API Server running on port ${PORT}`);
  console.log(`📡 Endpoints:`);
  console.log(`   GET  /health - Health check`);
  console.log(`   GET  /cek-iuran - Cek iuran web page (public)`);
  console.log(`   GET  /api/public/iuran - Public iuran API (public)`);
  console.log(`   GET  /api/status - Bot status`);
  console.log(`   GET  /api/logs - Get logs`);
  console.log(`   GET  /api/logs/errors - Get errors only`);
  console.log(`   GET  /api/logs/stream - Real-time log stream (SSE)`);
  console.log(`   POST /api/bot/restart - Restart bot`);
  console.log(`   POST /api/bot/stop - Stop bot`);
  console.log(`   POST /api/bot/start - Start bot`);
  console.log(`   GET  /api/events/next - Next event`);
  console.log(`   GET  /api/iuran/summary - Iuran summary`);
  console.log(`   GET  /api/messages/pending - Pending DM queue`);
  console.log(`   GET  /api/messages/scheduled - Scheduled activities`);
});
