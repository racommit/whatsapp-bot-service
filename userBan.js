const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "userBan.json");

// === CACHE ===
let memoryCache = null;
let cacheTimestamp = 0;
const CACHE_TTL = 5000; // 5 detik

// === WRITE QUEUE ===
let isWriting = false;
let pendingWrite = null;

// === KONFIGURASI ===
const SPAM_THRESHOLD = 20_000;    // 20 detik = dianggap spam
const WARNING_AT = 3;              // Warning di spam ke-3
const BAN_AT = 5;                  // Ban di spam ke-5
const BAN_DURATION = 48 * 60 * 60 * 1000; // 48 jam
const SPAM_DECAY_TIME = 60_000;    // Reset spam count setelah 1 menit tidak spam

function defaultData() {
  return { users: {} };
}

function load() {
  const now = Date.now();

  // Return cache jika masih valid
  if (memoryCache && (now - cacheTimestamp) < CACHE_TTL) {
    return JSON.parse(JSON.stringify(memoryCache)); // Deep copy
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
    console.error("Error loading userBan.json:", err.message);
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
  };
}

function updateCache(data) {
  memoryCache = JSON.parse(JSON.stringify(data)); // Deep copy
  cacheTimestamp = Date.now();
}

/**
 * Async save dengan debounce
 */
function saveAsync(data) {
  updateCache(data);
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
      console.error("Error saving userBan.json:", err.message);
    } finally {
      isWriting = false;
    }
  });
}

function isBanned(userId) {
  const data = load();
  const user = data.users[userId];
  if (!user || !user.bannedUntil) return false;

  if (Date.now() > user.bannedUntil) {
    // Ban expired, reset user
    delete data.users[userId].bannedUntil;
    data.users[userId].spamCount = 0;
    data.users[userId].warningCount = 0;
    saveAsync(data);
    return false;
  }

  return true;
}

function registerMessage(userId, name) {
  const data = load();
  const now = Date.now();

  if (!data.users[userId]) {
    data.users[userId] = {
      spamCount: 0,
      warningCount: 0,
      lastMessageAt: now,
    };
  }

  const user = data.users[userId];

  // Simpan / update nama jika tersedia
  if (name && typeof name === "string" && name.trim()) {
    user.name = name.trim();
  }

  const delta = now - (user.lastMessageAt || 0);

  // Jika jeda > SPAM_DECAY_TIME, reset spam count (decay)
  if (delta > SPAM_DECAY_TIME) {
    user.spamCount = 0;
  }

  // Jika jeda < SPAM_THRESHOLD, tambah spam count
  if (delta < SPAM_THRESHOLD) {
    user.spamCount++;
  }

  user.lastMessageAt = now;

  // Warning di spam ke-WARNING_AT
  if (user.spamCount === WARNING_AT && user.warningCount === 0) {
    user.warningCount = 1;
    saveAsync(data);
    return { warned: true };
  }

  // Ban di spam ke-BAN_AT
  if (user.spamCount >= BAN_AT) {
    user.bannedUntil = now + BAN_DURATION;
    saveAsync(data);
    return { banned: true };
  }

  saveAsync(data);
  return {};
}

/**
 * Manual ban user (permanent until unban)
 */
function banUser(userId) {
  const data = load();
  if (!data.users[userId]) {
    data.users[userId] = { spamCount: 0, warningCount: 0, lastMessageAt: Date.now() };
  }
  data.users[userId].bannedUntil = Date.now() + 100 * 365 * 24 * 60 * 60 * 1000; // ~100 tahun
  data.users[userId].spamCount = BAN_AT;
  saveAsync(data);
  return true;
}

/**
 * Manual unban user
 */
function unbanUser(userId) {
  const data = load();
  if (data.users[userId]) {
    delete data.users[userId].bannedUntil;
    data.users[userId].spamCount = 0;
    data.users[userId].warningCount = 0;
    saveAsync(data);
    return true;
  }
  return false;
}

/**
 * Get ban status for debugging
 */
function getBanStatus(userId) {
  const data = load();
  const user = data.users[userId];
  if (!user) return null;

  return {
    spamCount: user.spamCount || 0,
    warningCount: user.warningCount || 0,
    isBanned: user.bannedUntil ? Date.now() < user.bannedUntil : false,
    bannedUntil: user.bannedUntil
      ? new Date(user.bannedUntil).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })
      : null,
  };
}

module.exports = {
  isBanned,
  registerMessage,
  banUser,
  unbanUser,
  getBanStatus,
};
