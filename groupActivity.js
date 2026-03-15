const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "groupActivity.json");
const BOT_COOLDOWN = 72 * 60 * 60 * 1000;  // 72 jam (3 hari) — seberapa sering bot boleh kirim ke grup
const HUMAN_COOLDOWN = 24 * 60 * 60 * 1000; // 24 jam — grup harus sepi dulu sebelum bot ngomong

// Simple in-memory cache to reduce file I/O
let memoryCache = null;
let cacheTimestamp = 0;
const CACHE_TTL = 5000; // 5 detik

// Lock mechanism untuk prevent race condition
let isWriting = false;
const writeQueue = [];

/**
 * Default state
 */
function defaultState() {
  const now = Date.now();
  return {
    lastMessageAt: now,
    lastBotMessageAt: null,
    lastBotLocation: null,    // Track lokasi bot terakhir bicara
    lastSummaryMonth: null,   // Track bulan terakhir summary dikirim
    lastEventSentKey: null,   // Track event hari besar terakhir yang sudah dikirim (format: "YYYY-MM-DD")
  };
}

function saveState(data) {
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

/**
 * Format timestamp ke WIB untuk display
 */
function formatWIB(ts) {
  if (!ts) return null;
  
  try {
    return new Date(ts).toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      hour12: false,
    });
  } catch (err) {
    console.error("Error formatting WIB:", err);
    return new Date(ts).toISOString();
  }
}

/**
 * Get state untuk display (formatted)
 */
function getState() {
  const data = load();
  return {
    lastMessageAt: formatWIB(data.lastMessageAt),
    lastBotMessageAt: data.lastBotMessageAt
      ? formatWIB(data.lastBotMessageAt)
      : null,
    lastBotLocation: data.lastBotLocation || null,
    lastSummaryMonth: data.lastSummaryMonth || null, // NEW
  };
}

/**
 * Get raw state (untuk logic, bukan display)
 * Returns raw timestamps instead of formatted strings
 */
function getRawStateForLogic() {
  const data = load();
  return {
    lastMessageAt: data.lastMessageAt,
    lastBotMessageAt: data.lastBotMessageAt,
    lastBotLocation: data.lastBotLocation || null,
    lastSummaryMonth: data.lastSummaryMonth || null,
  };
}

/**
 * Load data dari file dengan caching
 */
function load() {
  // Return cache jika masih valid
  const now = Date.now();
  if (memoryCache && (now - cacheTimestamp) < CACHE_TTL) {
    return { ...memoryCache }; // return copy untuk prevent mutation
  }

  try {
    // Cek apakah file ada
    if (!fs.existsSync(FILE)) {
      const init = defaultState();
      saveSync(init);
      updateCache(init);
      return init;
    }

    // Baca file
    const raw = fs.readFileSync(FILE, "utf8");
    
    // Cek apakah file kosong
    if (!raw || raw.trim() === "") {
      const init = defaultState();
      saveSync(init);
      updateCache(init);
      return init;
    }

    // Parse JSON
    const data = JSON.parse(raw);

    // Validasi dan sanitize data
    const sanitized = sanitizeData(data);
    
    // Update cache
    updateCache(sanitized);
    
    return sanitized;

  } catch (err) {
    console.error("Error loading groupActivity.json:", err.message);
    
    // Fallback: buat file baru
    const fallback = defaultState();
    
    try {
      saveSync(fallback);
      updateCache(fallback);
    } catch (writeErr) {
      console.error("Failed to write fallback state:", writeErr.message);
    }
    
    return fallback;
  }
}

/**
 * Validasi dan sanitize data
 */
function sanitizeData(data) {
  const now = Date.now();
  
  // Ensure data is object
  if (!data || typeof data !== "object") {
    return defaultState();
  }

  // Validate lastMessageAt
  if (
    typeof data.lastMessageAt !== "number" || 
    isNaN(data.lastMessageAt) ||
    data.lastMessageAt < 0 ||
    data.lastMessageAt > now + 86400000 // max 1 hari ke depan (clock drift tolerance)
  ) {
    data.lastMessageAt = now;
  }

  // Validate lastBotMessageAt
  if (data.lastBotMessageAt !== null) {
    if (
      typeof data.lastBotMessageAt !== "number" ||
      isNaN(data.lastBotMessageAt) ||
      data.lastBotMessageAt < 0 ||
      data.lastBotMessageAt > now + 86400000
    ) {
      data.lastBotMessageAt = null;
    }
  }

  // Validate lastBotLocation (NEW)
  if (data.lastBotLocation !== null && data.lastBotLocation !== undefined) {
    if (typeof data.lastBotLocation !== "string") {
      data.lastBotLocation = null;
    }
  } else {
    data.lastBotLocation = null;
  }

  // Validate lastSummaryMonth
  if (data.lastSummaryMonth !== null && data.lastSummaryMonth !== undefined) {
    if (typeof data.lastSummaryMonth !== "string") {
      data.lastSummaryMonth = null;
    }
  } else {
    data.lastSummaryMonth = null;
  }

  // Validate lastEventSentKey (format: "YYYY-MM-DD")
  if (data.lastEventSentKey !== null && data.lastEventSentKey !== undefined) {
    if (typeof data.lastEventSentKey !== "string") {
      data.lastEventSentKey = null;
    }
  } else {
    data.lastEventSentKey = null;
  }

  return {
    lastMessageAt: data.lastMessageAt,
    lastBotMessageAt: data.lastBotMessageAt,
    lastBotLocation: data.lastBotLocation,
    lastSummaryMonth: data.lastSummaryMonth,
    lastEventSentKey: data.lastEventSentKey,
  };
}

/**
 * Update memory cache
 */
function updateCache(data) {
  memoryCache = { ...data };
  cacheTimestamp = Date.now();
}

/**
 * Synchronous save (untuk fallback)
 */
function saveSync(data) {
  try {
    const sanitized = sanitizeData(data);
    fs.writeFileSync(FILE, JSON.stringify(sanitized, null, 2), "utf8");
    updateCache(sanitized);
  } catch (err) {
    console.error("Error in saveSync:", err.message);
    throw err;
  }
}

/**
 * Asynchronous save dengan queue untuk prevent race condition
 */
async function save(data) {
  return new Promise((resolve, reject) => {
    writeQueue.push({ data, resolve, reject });
    processWriteQueue();
  });
}

/**
 * Process write queue
 */
async function processWriteQueue() {
  if (isWriting || writeQueue.length === 0) {
    return;
  }

  isWriting = true;

  try {
    // Ambil semua pending writes
    const pending = [...writeQueue];
    writeQueue.length = 0;

    // Merge all data (last write wins for each field)
    let finalData = load();
    
    for (const item of pending) {
      finalData = {
        ...finalData,
        ...item.data,
      };
    }

    // Sanitize
    finalData = sanitizeData(finalData);

    // Write to file
    await fs.promises.writeFile(
      FILE,
      JSON.stringify(finalData, null, 2),
      "utf8"
    );

    // Update cache
    updateCache(finalData);

    // Resolve all pending promises
    pending.forEach(item => item.resolve());

  } catch (err) {
    console.error("Error in processWriteQueue:", err.message);
    
    // Reject all pending promises
    const pending = [...writeQueue];
    writeQueue.length = 0;
    pending.forEach(item => item.reject(err));

  } finally {
    isWriting = false;
    
    // Process remaining queue if any
    if (writeQueue.length > 0) {
      setImmediate(processWriteQueue);
    }
  }
}

/**
 * Mark human message (update timestamp)
 */
function markHumanMessage() {
  try {
    const now = Date.now();

    // Only pass the field we're changing — avoids overwriting other fields in the write queue
    save({ lastMessageAt: now }).catch(err => {
      console.error("Failed to save human message timestamp:", err);
    });

    // Update cache immediately
    const data = load();
    data.lastMessageAt = now;
    updateCache(data);

  } catch (err) {
    console.error("Error in markHumanMessage:", err);
  }
}

/**
 * Check if bot can speak (cooldown logic)
 */
function canBotSpeak() {
  try {
    const data = load();
    const now = Date.now();

    // Fix: jika clock jump ke depan, reset lastMessageAt
    if (data.lastMessageAt > now) {
      console.warn("Clock jump detected, resetting lastMessageAt");
      data.lastMessageAt = now;
      save(data).catch(err => console.error("Failed to save after clock jump:", err));
    }

    // Cek cooldown bot message
    // Jika bot baru saja ngomong (dalam 24 jam), tidak boleh ngomong lagi
    if (data.lastBotMessageAt !== null) {
      const timeSinceLastBotMessage = now - data.lastBotMessageAt;
      
      if (timeSinceLastBotMessage < BOT_COOLDOWN) {
        return false;
      }
    }

    // Cek cooldown human message
    // Bot hanya boleh ngomong jika sudah 24 jam sejak manusia terakhir ngomong
    const timeSinceLastHumanMessage = now - data.lastMessageAt;

    return timeSinceLastHumanMessage >= HUMAN_COOLDOWN;

  } catch (err) {
    console.error("Error in canBotSpeak:", err);
    // Default: bot tidak boleh ngomong jika ada error
    return false;
  }
}

/**
 * Mark bot message (update timestamp + location)
 * @param {string} chatId - Chat ID where bot sent message (optional)
 */
function markBotMessage(chatId = null) {
  try {
    const now = Date.now();

    // Only pass the fields we're changing — avoids overwriting other fields (e.g. lastSummaryMonth) in the write queue
    const update = { lastBotMessageAt: now };
    if (chatId !== null) {
      update.lastBotLocation = chatId;
    }

    save(update).catch(err => {
      console.error("Failed to save bot message timestamp:", err);
    });

    // Update cache immediately
    const data = load();
    data.lastBotMessageAt = now;
    if (chatId !== null) data.lastBotLocation = chatId;
    updateCache(data);

  } catch (err) {
    console.error("Error in markBotMessage:", err);
  }
}

/**
 * Cek key event terakhir yang sudah dikirim
 */
function getLastEventSentKey() {
  try {
    const data = load();
    return data.lastEventSentKey || null;
  } catch (err) {
    console.error("Error in getLastEventSentKey:", err);
    return null;
  }
}

/**
 * Tandai event sudah dikirim (simpan key = tanggal event "YYYY-MM-DD")
 */
function markEventSent(key) {
  try {
    save({ lastEventSentKey: key }).catch(err => {
      console.error("Failed to save lastEventSentKey:", err);
    });

    // Update cache immediately
    const data = load();
    data.lastEventSentKey = key;
    updateCache(data);
  } catch (err) {
    console.error("Error in markEventSent:", err);
  }
}

/**
 * Reset cooldown (untuk testing)
 */
function resetCooldown() {
  try {
    const data = defaultState();
    saveSync(data);
    console.log("Cooldown reset successfully");
  } catch (err) {
    console.error("Error resetting cooldown:", err);
  }
}

/**
 * Get raw data (untuk debugging)
 */
function getRawState() {
  return load();
}

module.exports = {
  markHumanMessage,
  canBotSpeak,
  markBotMessage,
  getState,
  getRawStateForLogic,
  resetCooldown,
  getRawState,
  getLastEventSentKey,
  markEventSent,
  saveState: save, // Use async save with queue instead of sync saveState
};