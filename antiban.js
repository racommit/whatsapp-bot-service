/**
 * antiban.js — Anti-ban toolkit for Baileys
 * Inspired by baileys-antiban (kobie3717)
 *
 * Features:
 * 1. Warm-up protocol (7-day ramp after fresh number/unban)
 * 2. Health monitor with risk scoring
 * 3. Content variator (zero-width chars, punctuation)
 * 4. Gaussian jitter for human-like delays
 * 5. State persistence across restarts
 */

const fs = require("fs").promises;
const fsSync = require("fs");
const path = require("path");

const STATE_FILE = path.join(__dirname, "antiban_state.json");

// ===============================
// GAUSSIAN JITTER
// ===============================
function gaussianRandom(mean, stddev) {
  // Box-Muller transform
  let u1 = Math.random();
  let u2 = Math.random();
  while (u1 === 0) u1 = Math.random();
  const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return Math.max(0, mean + z * stddev);
}

/**
 * Human-like delay with gaussian distribution
 * @param {number} baseMs - base delay
 * @param {number} jitterMs - standard deviation
 * @returns {number} delay in ms
 */
function humanDelay(baseMs, jitterMs) {
  return Math.round(gaussianRandom(baseMs, jitterMs));
}

// ===============================
// CONTENT VARIATOR
// ===============================
const ZERO_WIDTH_CHARS = [
  "\u200B", // zero-width space
  "\u200C", // zero-width non-joiner
  "\u200D", // zero-width joiner
  "\uFEFF", // zero-width no-break space
];

/**
 * Makes message technically unique by inserting zero-width chars
 * Invisible to humans but different to WhatsApp's duplicate detector
 */
function varyContent(text) {
  if (!text || typeof text !== "string") return text;

  // Insert 1-3 zero-width chars at random positions
  let result = text;
  const insertions = 1 + Math.floor(Math.random() * 3);

  for (let i = 0; i < insertions; i++) {
    const pos = Math.floor(Math.random() * (result.length + 1));
    const char = ZERO_WIDTH_CHARS[Math.floor(Math.random() * ZERO_WIDTH_CHARS.length)];
    result = result.slice(0, pos) + char + result.slice(pos);
  }

  // Occasionally vary trailing punctuation
  if (Math.random() < 0.3) {
    if (result.endsWith(".")) {
      // Sometimes remove trailing period
    } else if (result.endsWith("!")) {
      // Sometimes double
      if (Math.random() < 0.3) result += "!";
    } else if (!result.match(/[.!?]$/)) {
      // Sometimes add period
      if (Math.random() < 0.2) result += ".";
    }
  }

  return result;
}

// ===============================
// WARM-UP PROTOCOL
// ===============================
const WARMUP_CONFIG = {
  DAYS: 7,
  DAY_LIMITS: [15, 25, 35, 50, 70, 100, 150], // messages per day, ramp up
  UNLIMITED_AFTER: 200,
};

// ===============================
// HEALTH MONITOR
// ===============================
const RISK_LEVELS = {
  LOW: "low",         // 0-25: all good
  MEDIUM: "medium",   // 26-50: slow down
  HIGH: "high",       // 51-75: auto-pause soon
  CRITICAL: "critical", // 76-100: stop immediately
};

// Auto-pause punya masa berlaku. Tanpa ini bot terkunci selamanya sampai
// ada reset manual — sekali kena 403 beruntun, bot diam permanen.
const PAUSE_DURATION = {
  [RISK_LEVELS.HIGH]: 2 * 60 * 60 * 1000,     // 2 jam
  [RISK_LEVELS.CRITICAL]: 6 * 60 * 60 * 1000, // 6 jam
};

// Risk luruh seiring waktu, tidak bergantung probe. Probe tidak akan pernah
// "ok" selama bot offline, jadi decay berbasis probe bisa deadlock.
const RISK_DECAY = {
  INTERVAL: 30 * 60 * 1000, // tiap 30 menit
  POINTS: 1,
};

// 401/403 saat handshake ≠ pesan kita bermasalah. Beri bobot kecil, dan
// batasi frekuensinya supaya loop reconnect tidak menggelembungkan skor.
const HANDSHAKE_PENALTY = {
  POINTS: 8,
  COOLDOWN: 30 * 60 * 1000,
};

// ===============================
// MAIN ANTIBAN CLASS
// ===============================
class AntiBan {
  constructor() {
    this.state = {
      // Warm-up
      warmUpStartDate: null,  // ISO date string
      warmUpDay: 0,

      // Health
      riskScore: 0,
      disconnects: 0,
      failedMessages: 0,
      consecutiveFailures: 0,
      lastDisconnect: null,
      httpErrors: [],

      // Stats
      messagesToday: 0,
      messagesDate: null,  // YYYY-MM-DD
      lastMessageTime: 0,
      recentRecipients: [], // last 10 recipients for pattern detection

      // Control
      paused: false,
      pausedAt: null,
      pauseUntil: null,      // null = pause manual, tidak auto-expire
      pauseReason: null,
      lastRiskDecay: null,
      lastHandshakePenaltyAt: null,

      // Risk history (last 50 events)
      riskHistory: [],

      // Shadow ban probe
      probeStatus: "idle", // idle | pending | ok | failed
      probeId: null,
      probeSentAt: null,
      probeLastOk: null,
      probeFailCount: 0,
      probeTotalChecks: 0,
    };

    this._riskChangeCallback = null;
    this._loaded = false;
  }

  async load() {
    try {
      const data = await fs.readFile(STATE_FILE, "utf8");
      const saved = JSON.parse(data);
      this.state = { ...this.state, ...saved };
      this._loaded = true;
      this._lastSaveTime = Date.now();
      console.log(`🛡️ AntiBan loaded: day ${this.getWarmUpDay()}, risk ${this.state.riskScore}, msgs today ${this.state.messagesToday}`);
    } catch {
      // First run — start warm-up
      this.state.warmUpStartDate = new Date().toISOString();
      this._loaded = true;
      this._lastSaveTime = Date.now();
      await this.save();
      console.log("🛡️ AntiBan initialized — warm-up started (day 1/7)");
    }
    this._resetDailyIfNeeded();
    this._watchForExternalReset();
  }

  /**
   * Watch antiban_state.json for external changes (e.g. from dashboard API).
   * When file is modified externally, reload state into memory.
   */
  _watchForExternalReset() {
    if (this._watcher) return;
    let debounceTimer = null;
    try {
      this._watcher = fsSync.watch(STATE_FILE, { persistent: false }, (eventType) => {
        if (eventType !== "change") return;
        if (this._lastSaveTime && Date.now() - this._lastSaveTime < 2000) return;
        // Debounce: wait 500ms for file write to complete before reading
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(async () => {
          try {
            const data = await fs.readFile(STATE_FILE, "utf8");
            if (!data || !data.trim()) return; // empty file, skip
            const saved = JSON.parse(data);
            const oldRisk = this.state.riskScore;
            this.state = { ...this.state, ...saved };
            console.log(`🛡️ AntiBan state reloaded from file (external change): risk ${oldRisk} → ${this.state.riskScore}`);
          } catch (err) {
            // Ignore parse errors from partial writes
          }
        }, 500);
      });
      console.log("🛡️ AntiBan file watcher active");
    } catch (err) {
      console.error("🛡️ AntiBan file watch setup error:", err.message);
    }
  }

  async save() {
    this._lastSaveTime = Date.now();
    await fs.writeFile(STATE_FILE, JSON.stringify(this.state, null, 2));
  }

  onRiskChange(callback) {
    this._riskChangeCallback = callback;
  }

  // ---- Daily reset ----
  _resetDailyIfNeeded() {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
    if (this.state.messagesDate !== today) {
      this.state.messagesToday = 0;
      this.state.messagesDate = today;
      this.state.consecutiveFailures = 0;
      // Only reduce risk on day change if last probe was OK (proven delivery)
      if (this.state.probeStatus === "ok" && this.state.riskScore > 0) {
        this.state.riskScore = Math.max(0, this.state.riskScore - 10);
        this._logRiskChange(-10, "daily recovery (probe OK)");
        console.log("🛡️ Daily risk recovery -10 (probe was OK)");
      }
      this.save().catch(() => {});
    }
  }

  // ---- Warm-up ----
  getWarmUpDay() {
    if (!this.state.warmUpStartDate) return 999; // no warm-up needed
    const start = new Date(this.state.warmUpStartDate);
    const now = new Date();
    const days = Math.floor((now - start) / (24 * 60 * 60 * 1000)) + 1;
    return days;
  }

  isInWarmUp() {
    return this.getWarmUpDay() <= WARMUP_CONFIG.DAYS;
  }

  getWarmUpLimit() {
    const day = this.getWarmUpDay();
    if (day > WARMUP_CONFIG.DAYS) return WARMUP_CONFIG.UNLIMITED_AFTER;
    return WARMUP_CONFIG.DAY_LIMITS[day - 1] || WARMUP_CONFIG.DAY_LIMITS[0];
  }

  // ---- Risk scoring ----
  getRiskLevel() {
    const score = this.state.riskScore;
    if (score >= 76) return RISK_LEVELS.CRITICAL;
    if (score >= 51) return RISK_LEVELS.HIGH;
    if (score >= 26) return RISK_LEVELS.MEDIUM;
    return RISK_LEVELS.LOW;
  }

  _logRiskChange(delta, reason) {
    this.state.riskHistory.push({
      at: Date.now(),
      delta, // +5, -1, etc.
      score: this.state.riskScore,
      reason,
    });
    // Keep last 50 entries
    if (this.state.riskHistory.length > 50) {
      this.state.riskHistory = this.state.riskHistory.slice(-50);
    }
  }

  _addRisk(points, reason) {
    const oldScore = this.state.riskScore;
    const oldLevel = this.getRiskLevel();
    this.state.riskScore = Math.min(100, this.state.riskScore + points);
    const newLevel = this.getRiskLevel();

    this._logRiskChange(+points, reason);

    if (newLevel !== oldLevel) {
      console.log(`🛡️ Risk level changed: ${oldLevel} → ${newLevel} (score: ${this.state.riskScore}, reason: ${reason})`);
      if (this._riskChangeCallback) {
        this._riskChangeCallback({
          oldLevel,
          newLevel,
          score: this.state.riskScore,
          reason,
          recommendation: this._getRecommendation(newLevel),
        });
      }

      // Auto-pause at HIGH or CRITICAL — selalu berbatas waktu
      if (newLevel === RISK_LEVELS.HIGH || newLevel === RISK_LEVELS.CRITICAL) {
        this.pause(
          `Auto-pause: risk ${newLevel} (${this.state.riskScore}/100) — ${reason}`,
          PAUSE_DURATION[newLevel]
        );
      }
    }

    this.save().catch(() => {});
  }

  /**
   * Luruhkan risk berdasarkan waktu berjalan. Dipanggil dari jalur yang sering
   * dilewati (beforeSend, getStats, reset harian).
   */
  _decayRisk() {
    if (this.state.riskScore === 0) {
      this.state.lastRiskDecay = Date.now();
      return;
    }
    if (!this.state.lastRiskDecay) {
      this.state.lastRiskDecay = Date.now();
      return;
    }
    const elapsed = Date.now() - this.state.lastRiskDecay;
    const ticks = Math.floor(elapsed / RISK_DECAY.INTERVAL);
    if (ticks < 1) return;

    const points = Math.min(this.state.riskScore, ticks * RISK_DECAY.POINTS);
    this.state.lastRiskDecay += ticks * RISK_DECAY.INTERVAL;
    if (points > 0) {
      this.state.riskScore -= points;
      this._logRiskChange(-points, "time decay");
      console.log(`🛡️ Risk decay -${points} → ${this.state.riskScore}`);
      this.save().catch(() => {});
    }
  }

  /**
   * Cek apakah auto-pause sudah kedaluwarsa; kalau ya, resume otomatis.
   */
  _checkPauseExpiry() {
    if (!this.state.paused || !this.state.pauseUntil) return;
    if (Date.now() < this.state.pauseUntil) return;

    // Turunkan skor ke bawah ambang HIGH supaya tidak langsung kepause lagi
    // pada event kecil berikutnya.
    if (this.state.riskScore >= 51) {
      this.state.riskScore = 45;
      this._logRiskChange(0, "risk diturunkan ke 45 setelah pause berakhir");
    }
    this.state.paused = false;
    this.state.pausedAt = null;
    this.state.pauseUntil = null;
    this.state.pauseReason = null;
    this.state.lastRiskDecay = Date.now();
    console.log("🛡️ AntiBan auto-resume — masa pause berakhir");
    this.save().catch(() => {});
  }

  /**
   * Satu-satunya sumber kebenaran status pause (sudah memperhitungkan expiry).
   */
  isPaused() {
    this._checkPauseExpiry();
    return this.state.paused;
  }

  _reduceRisk(points, reason = "recovery") {
    if (this.state.riskScore === 0) return; // don't log if already 0
    this.state.riskScore = Math.max(0, this.state.riskScore - points);
    this._logRiskChange(-points, reason);
    this.save().catch(() => {});
  }

  _getRecommendation(level) {
    switch (level) {
      case RISK_LEVELS.LOW: return "All clear, continue normally";
      case RISK_LEVELS.MEDIUM: return "Slow down — increase delays between messages";
      case RISK_LEVELS.HIGH: return "Pause messaging for 1-2 hours";
      case RISK_LEVELS.CRITICAL: return "Stop all messaging immediately for 6+ hours";
      default: return "";
    }
  }

  // ---- Before/After send hooks ----

  /**
   * Call before sending a message. Returns { allowed, delayMs, reason }
   */
  async beforeSend(recipient, content, options = {}) {
    this._resetDailyIfNeeded();
    this._decayRisk();

    // Check if paused
    if (this.isPaused()) {
      return { allowed: false, delayMs: 0, reason: `Paused: ${this.state.pauseReason}` };
    }

    // Skip checks for command responses
    if (options.mode === "command") {
      return { allowed: true, delayMs: 0, reason: "command" };
    }

    // Warm-up limit check
    if (this.state.messagesToday >= this.getWarmUpLimit()) {
      return {
        allowed: false,
        delayMs: 0,
        reason: `Warm-up day ${this.getWarmUpDay()}: limit ${this.getWarmUpLimit()} reached (sent ${this.state.messagesToday})`,
      };
    }

    // Risk-based delay multiplier
    let delayMultiplier = 1.0;
    const riskLevel = this.getRiskLevel();
    switch (riskLevel) {
      case RISK_LEVELS.MEDIUM: delayMultiplier = 1.5; break;
      case RISK_LEVELS.HIGH: delayMultiplier = 2.5; break;
      case RISK_LEVELS.CRITICAL: return { allowed: false, delayMs: 0, reason: "Risk critical" };
    }

    // Calculate human-like delay with gaussian jitter
    const baseDelay = options.isNewChat ? 3000 : 1500;
    const jitter = 1000;
    let delayMs = Math.round(humanDelay(baseDelay, jitter) * delayMultiplier);

    // Extra delay if sending to same recipient recently
    if (this.state.recentRecipients.includes(recipient)) {
      delayMs += humanDelay(2000, 500);
    }

    return { allowed: true, delayMs, reason: "ok" };
  }

  /**
   * Call after successfully sending a message
   */
  afterSend(recipient, content) {
    this.state.messagesToday++;
    this.state.lastMessageTime = Date.now();
    this.state.consecutiveFailures = 0;

    // Track recent recipients (keep last 10)
    this.state.recentRecipients.push(recipient);
    if (this.state.recentRecipients.length > 10) {
      this.state.recentRecipients.shift();
    }

    // Reduce risk slightly on success
    this._reduceRisk(1, "message sent OK");
    this.save().catch(() => {});
  }

  /**
   * Call after a failed send
   */
  afterFail(recipient, error) {
    this.state.failedMessages++;
    this.state.consecutiveFailures++;

    // Risk escalation based on failure pattern
    if (this.state.consecutiveFailures >= 5) {
      this._addRisk(25, `${this.state.consecutiveFailures} consecutive failures`);
    } else if (this.state.consecutiveFailures >= 3) {
      this._addRisk(15, `${this.state.consecutiveFailures} consecutive failures`);
    } else {
      this._addRisk(5, "message failed");
    }

    this.save().catch(() => {});
  }

  // ---- Connection event hooks ----

  onDisconnect(statusCode, options = {}) {
    this.state.lastDisconnect = Date.now();

    if (statusCode) {
      this.state.httpErrors.push({ code: statusCode, at: Date.now() });
      // Keep last 20 errors only
      if (this.state.httpErrors.length > 20) {
        this.state.httpErrors = this.state.httpErrors.slice(-20);
      }
    }

    // Skip risk penalty if already paused — prevent reconnect loop from inflating score
    if (this.isPaused()) {
      console.log("🛡️ Disconnect while paused — skipping risk penalty");
      this.save().catch(() => {});
      return;
    }

    this.state.disconnects++;

    // Ditolak saat handshake: koneksi/IP yang ditolak, bukan bukti perilaku
    // pengiriman kita bermasalah. Penalti kecil + cooldown supaya loop
    // reconnect tidak menumpuk skor sampai terkunci.
    if (options.handshakeFailure) {
      const last = this.state.lastHandshakePenaltyAt || 0;
      if (Date.now() - last < HANDSHAKE_PENALTY.COOLDOWN) {
        console.log(`🛡️ HTTP ${statusCode} saat handshake — masih cooldown, skip penalti`);
        this.save().catch(() => {});
        return;
      }
      this.state.lastHandshakePenaltyAt = Date.now();
      this._addRisk(
        HANDSHAKE_PENALTY.POINTS,
        `HTTP ${statusCode} saat handshake — koneksi ditolak server`
      );
      this.save().catch(() => {});
      return;
    }

    // Banned indicators
    if (statusCode === 401 || statusCode === 403) {
      this._addRisk(40, `HTTP ${statusCode} — possible ban indicator`);
    } else if (statusCode === 440) {
      this._addRisk(5, "conflict (440)");
    } else if (this.state.disconnects >= 5) {
      this._addRisk(15, `${this.state.disconnects} disconnects`);
    } else {
      this._addRisk(3, "disconnect");
    }

    this.save().catch(() => {});
  }

  onReconnect() {
    // Only reduce risk if we had a real disconnect (not just a restart)
    if (this.state.lastDisconnect && (Date.now() - this.state.lastDisconnect < 5 * 60 * 1000)) {
      this._reduceRisk(2, "reconnected after disconnect");
      console.log("🛡️ Reconnected after disconnect — risk -2");
    }
    this.save().catch(() => {});
  }

  // ---- Controls ----

  pause(reason = "manual", durationMs = null) {
    this.state.paused = true;
    this.state.pausedAt = Date.now();
    this.state.pauseUntil = durationMs ? Date.now() + durationMs : null;
    this.state.pauseReason = reason;
    const until = durationMs
      ? ` (auto-resume dalam ${(durationMs / 3600000).toFixed(1)} jam)`
      : " (manual — perlu resume manual)";
    console.log(`🛡️ AntiBan PAUSED: ${reason}${until}`);
    this.save().catch(() => {});
  }

  resume() {
    this.state.paused = false;
    this.state.pausedAt = null;
    this.state.pauseUntil = null;
    this.state.pauseReason = null;
    this.state.lastRiskDecay = Date.now();
    console.log("🛡️ AntiBan RESUMED");
    this.save().catch(() => {});
  }

  reset() {
    this.state.riskScore = 0;
    this.state.disconnects = 0;
    this.state.failedMessages = 0;
    this.state.consecutiveFailures = 0;
    this.state.httpErrors = [];
    this.state.paused = false;
    this.state.pausedAt = null;
    this.state.pauseUntil = null;
    this.state.pauseReason = null;
    this.state.lastRiskDecay = Date.now();
    this.state.lastHandshakePenaltyAt = null;
    this.state.probeFailCount = 0;
    this.state.probeStatus = "idle";
    this.state.riskHistory = [];
    console.log("🛡️ AntiBan RESET");
    this.save().catch(() => {});
  }

  /**
   * Reset only risk score and probe state (called from dashboard API).
   */
  resetRisk() {
    this.state.riskScore = 0;
    this.state.disconnects = 0;
    this.state.failedMessages = 0;
    this.state.consecutiveFailures = 0;
    this.state.httpErrors = [];
    this.state.paused = false;
    this.state.pausedAt = null;
    this.state.pauseUntil = null;
    this.state.pauseReason = null;
    this.state.lastRiskDecay = Date.now();
    this.state.lastHandshakePenaltyAt = null;
    this.state.probeFailCount = 0;
    this.state.probeStatus = "idle";
    this.state.riskHistory = [];
    console.log("🛡️ AntiBan RISK RESET (via API)");
    this.save().catch(() => {});
  }

  /**
   * Reset warm-up (call after number gets unbanned)
   */
  resetWarmUp() {
    this.state.warmUpStartDate = new Date().toISOString();
    this.state.messagesToday = 0;
    this.reset();
    console.log("🛡️ Warm-up RESET — starting fresh 7-day ramp");
    this.save().catch(() => {});
  }

  // ---- Shadow Ban Probe ----

  /**
   * Generate a unique probe marker string
   */
  _probeMarker(id) {
    return `\u200B\u200C\u200D__PROBE_${id}__\u200D\u200C\u200B`;
  }

  /**
   * Start a delivery probe. Returns { probeId, text } to send to self.
   * Caller must actually send the message via sock.sendMessage.
   */
  startProbe() {
    const probeId = `p${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.state.probeId = probeId;
    this.state.probeSentAt = Date.now();
    this.state.probeStatus = "pending";
    this.state.probeTotalChecks++;
    this.save().catch(() => {});

    console.log(`🛡️ Shadow probe started: ${probeId}`);
    return {
      probeId,
      text: this._probeMarker(probeId),
    };
  }

  /**
   * Call from messages.upsert when a fromMe message matches the probe marker.
   * Returns true if it was the current probe.
   */
  confirmProbe(messageText) {
    if (!this.state.probeId || this.state.probeStatus !== "pending") return false;
    const expected = this._probeMarker(this.state.probeId);
    if (!messageText || !messageText.includes(`__PROBE_${this.state.probeId}__`)) return false;

    this.state.probeStatus = "ok";
    this.state.probeLastOk = Date.now();
    this.state.probeFailCount = 0;
    this._reduceRisk(3, "probe delivery confirmed");
    console.log(`🛡️ Shadow probe CONFIRMED ✅ (${Date.now() - this.state.probeSentAt}ms)`);
    this.save().catch(() => {});
    return true;
  }

  /**
   * Check if pending probe has timed out. Call periodically (e.g., every 10s).
   * @param {number} timeoutMs - default 30000 (30s)
   * @returns {boolean} true if shadow ban detected
   */
  checkProbeTimeout(timeoutMs = 30000) {
    if (this.state.probeStatus !== "pending") return false;
    if (!this.state.probeSentAt) return false;
    if (Date.now() - this.state.probeSentAt < timeoutMs) return false;

    // Probe timed out — shadow ban suspected
    this.state.probeStatus = "failed";
    this.state.probeFailCount++;
    console.log(`🛡️ Shadow probe TIMEOUT ❌ (fail #${this.state.probeFailCount})`);

    if (this.state.probeFailCount >= 3) {
      this._addRisk(35, `Shadow ban suspected: ${this.state.probeFailCount} consecutive probe failures`);
    } else if (this.state.probeFailCount >= 2) {
      this._addRisk(20, `Shadow ban warning: ${this.state.probeFailCount} probe failures`);
    } else {
      this._addRisk(10, "Probe delivery timeout — possible shadow ban");
    }

    this.save().catch(() => {});
    return true;
  }

  // ---- Status ----

  getStats() {
    this._decayRisk();
    this._checkPauseExpiry();
    return {
      warmUpDay: this.getWarmUpDay(),
      warmUpLimit: this.getWarmUpLimit(),
      isInWarmUp: this.isInWarmUp(),
      messagesToday: this.state.messagesToday,
      riskScore: this.state.riskScore,
      riskLevel: this.getRiskLevel(),
      paused: this.state.paused,
      pauseReason: this.state.pauseReason,
      pauseUntil: this.state.pauseUntil,
      disconnects: this.state.disconnects,
      failedMessages: this.state.failedMessages,
      recommendation: this._getRecommendation(this.getRiskLevel()),
      // Probe
      probeStatus: this.state.probeStatus,
      probeLastOk: this.state.probeLastOk,
      probeFailCount: this.state.probeFailCount,
      probeTotalChecks: this.state.probeTotalChecks,
    };
  }

  getStatusText() {
    const s = this.getStats();
    const warmUp = s.isInWarmUp
      ? `🔥 Warm-up day ${s.warmUpDay}/7 (limit: ${s.warmUpLimit} msgs)`
      : `✅ Warm-up complete`;
    const risk = `🛡️ Risk: ${s.riskLevel} (${s.riskScore}/100)`;
    const msgs = `📊 Today: ${s.messagesToday}/${s.warmUpLimit} messages`;
    const paused = s.paused ? `⏸️ PAUSED: ${s.pauseReason}` : `▶️ Active`;
    return `${warmUp}\n${risk}\n${msgs}\n${paused}\n💡 ${s.recommendation}`;
  }
}

module.exports = {
  AntiBan,
  varyContent,
  humanDelay,
  RISK_LEVELS,
};
