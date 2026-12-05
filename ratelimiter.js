const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "rateLimit.json");

// === KONFIGURASI ===
const USER_COOLDOWN = 15_000;           // 15 detik
const GLOBAL_WINDOW = 5 * 60_000;       // 5 menit
const GLOBAL_LIMIT = 30;

const USER_DAILY_LIMIT = 10;
const ADMIN_DAILY_LIMIT = 25;

// === CACHE ===
let memoryCache = null;
let cacheTimestamp = 0;
const CACHE_TTL = 5000; // 5 detik

// === WRITE QUEUE ===
let isWriting = false;
let pendingWrite = null;

// === UTIL ===
function todayWIB() {
  const now = new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" })
  );
  return now.toISOString().slice(0, 10);
}

function defaultData() {
  return { users: {}, global: [] };
}

function loadData() {
  const now = Date.now();

  // Return cache jika masih valid
  if (memoryCache && (now - cacheTimestamp) < CACHE_TTL) {
    return { ...memoryCache, users: { ...memoryCache.users }, global: [...memoryCache.global] };
  }

  try {
    if (!fs.existsSync(FILE)) {
      const init = defaultData();
      fs.writeFileSync(FILE, JSON.stringify(init, null, 2));
      updateCache(init);
      return init;
    }

    const raw = fs.readFileSync(FILE, "utf8");
    if (!raw || raw.trim() === "") {
      const init = defaultData();
      fs.writeFileSync(FILE, JSON.stringify(init, null, 2));
      updateCache(init);
      return init;
    }

    const data = JSON.parse(raw);
    const sanitized = sanitizeData(data);
    updateCache(sanitized);
    return sanitized;

  } catch (err) {
    console.error("Error loading rateLimit.json:", err.message);
    const fallback = defaultData();
    updateCache(fallback);
    return fallback;
  }
}

function sanitizeData(data) {
  if (!data || typeof data !== "object") {
    return defaultData();
  }

  return {
    users: data.users && typeof data.users === "object" ? data.users : {},
    global: Array.isArray(data.global) ? data.global : [],
  };
}

function updateCache(data) {
  memoryCache = {
    users: { ...data.users },
    global: [...data.global]
  };
  cacheTimestamp = Date.now();
}

/**
 * Async save dengan debounce untuk mengurangi disk I/O
 */
function saveDataAsync(data) {
  // Update cache immediately
  updateCache(data);

  // Debounce write
  pendingWrite = data;

  if (isWriting) return;

  setImmediate(async () => {
    if (isWriting) return;
    isWriting = true;

    try {
      while (pendingWrite) {
        const toWrite = pendingWrite;
        pendingWrite = null;

        await fs.promises.writeFile(
          FILE,
          JSON.stringify(toWrite, null, 2),
          "utf8"
        );
      }
    } catch (err) {
      console.error("Error saving rateLimit.json:", err.message);
    } finally {
      isWriting = false;
    }
  });
}

/**
 * @param {Object} options
 * @param {string} options.userId
 * @param {boolean} options.isGroup
 * @param {boolean} options.isAdmin
 */
function checkRateLimit({ userId, isGroup, isAdmin }) {
  const now = Date.now();
  const data = loadData();
  const todayKey = todayWIB();

  // === A. USER COOLDOWN ===
  const lastUsed = data.users[userId]?.last || 0;
  const diff = now - lastUsed;

  if (diff < USER_COOLDOWN) {
    const waitSec = Math.ceil((USER_COOLDOWN - diff) / 1000);
    return {
      blocked: true,
      reason: "cooldown",
      wait: waitSec,
    };
  }

  // === B. GLOBAL LIMIT ===
  data.global = data.global.filter(t => now - t < GLOBAL_WINDOW);
  if (data.global.length >= GLOBAL_LIMIT) {
    saveDataAsync(data);
    return {
      blocked: true,
      reason: "global",
      message: "gua lagi sibuk. Silakan coba beberapa saat lagi.",
    };
  }

  // === C. LIMIT SOSIAL (HARIAN) - untuk group DAN DM ===
  if (!data.users[userId] || data.users[userId].date !== todayKey) {
    data.users[userId] = { last: 0, date: todayKey, count: 0 };
  }

  const limit = isAdmin ? ADMIN_DAILY_LIMIT : USER_DAILY_LIMIT;

  if (data.users[userId].count >= limit) {
    saveDataAsync(data);
    return {
      blocked: true,
      reason: "daily",
      reset: "besok",
      limit,
    };
  }

  data.users[userId].count++;

  // === UPDATE UMUM ===
  data.users[userId] = {
    ...(data.users[userId] || {}),
    last: now,
    date: data.users[userId]?.date || todayKey,
    count: data.users[userId]?.count || 0,
  };

  data.global.push(now);
  saveDataAsync(data);

  return { blocked: false };
}

module.exports = { checkRateLimit };
