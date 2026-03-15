const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "botNetworkStatus.json");

// Minimal jeda antar pengumuman (anti spam)
const ANNOUNCE_COOLDOWN = 10 * 60 * 1000; // 10 menit

// Minimal durasi offline sebelum announce (untuk filter flicker)
const MIN_OFFLINE_DURATION = 2 * 60 * 1000; // 2 menit

// Cache
let memoryCache = null;
let cacheTimestamp = 0;
const CACHE_TTL = 5000; // 5 detik

// Lock untuk prevent race condition
let isWriting = false;
const writeQueue = [];

/**
 * Default state
 */
function defaultState() {
  return {
    offlineSince: null,
    lastAnnounce: null,
    intentionalRestart: false,
    lastOnline: Date.now(),
  };
}

/**
 * Load data dengan caching dan error handling
 */
function load() {
  const now = Date.now();
  
  // Return cache jika masih valid
  if (memoryCache && (now - cacheTimestamp) < CACHE_TTL) {
    return { ...memoryCache };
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
    
    // Cek file kosong
    if (!raw || raw.trim() === "") {
      const init = defaultState();
      saveSync(init);
      updateCache(init);
      return init;
    }

    // Parse JSON
    const data = JSON.parse(raw);

    // Validasi dan sanitize
    const sanitized = sanitizeData(data);
    updateCache(sanitized);
    
    return sanitized;

  } catch (err) {
    console.error("Error loading botNetworkStatus.json:", err.message);
    
    // Fallback
    const fallback = defaultState();
    
    try {
      saveSync(fallback);
      updateCache(fallback);
    } catch (writeErr) {
      console.error("Failed to write fallback network status:", writeErr.message);
    }
    
    return fallback;
  }
}

/**
 * Validasi dan sanitize data
 */
function sanitizeData(data) {
  const now = Date.now();
  
  if (!data || typeof data !== "object") {
    return defaultState();
  }

  const sanitized = {
    offlineSince: null,
    lastAnnounce: null,
    intentionalRestart: false,
    lastOnline: now,
  };

  // Validate offlineSince
  if (data.offlineSince !== null) {
    if (
      typeof data.offlineSince === "number" &&
      !isNaN(data.offlineSince) &&
      data.offlineSince > 0 &&
      data.offlineSince <= now
    ) {
      sanitized.offlineSince = data.offlineSince;
    }
  }

  // Validate lastAnnounce
  if (data.lastAnnounce !== null) {
    if (
      typeof data.lastAnnounce === "number" &&
      !isNaN(data.lastAnnounce) &&
      data.lastAnnounce > 0 &&
      data.lastAnnounce <= now
    ) {
      sanitized.lastAnnounce = data.lastAnnounce;
    }
  }

  // Validate intentionalRestart
  if (typeof data.intentionalRestart === "boolean") {
    sanitized.intentionalRestart = data.intentionalRestart;
  }

  // Validate lastOnline
  if (
    typeof data.lastOnline === "number" &&
    !isNaN(data.lastOnline) &&
    data.lastOnline > 0
  ) {
    sanitized.lastOnline = data.lastOnline;
  }

  return sanitized;
}

/**
 * Update memory cache
 */
function updateCache(data) {
  memoryCache = { ...data };
  cacheTimestamp = Date.now();
}

/**
 * Synchronous save
 */
function saveSync(data) {
  try {
    const sanitized = sanitizeData(data);
    fs.writeFileSync(FILE, JSON.stringify(sanitized, null, 2), "utf8");
    updateCache(sanitized);
  } catch (err) {
    console.error("Error in saveSync (networkStatus):", err.message);
    throw err;
  }
}

/**
 * Asynchronous save dengan queue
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
    const pending = [...writeQueue];
    writeQueue.length = 0;

    // Merge data (last write wins)
    let finalData = load();
    
    for (const item of pending) {
      finalData = {
        ...finalData,
        ...item.data,
      };
    }

    finalData = sanitizeData(finalData);

    await fs.promises.writeFile(
      FILE,
      JSON.stringify(finalData, null, 2),
      "utf8"
    );

    updateCache(finalData);
    pending.forEach(item => item.resolve());

  } catch (err) {
    console.error("Error in processWriteQueue (networkStatus):", err.message);
    
    const pending = [...writeQueue];
    writeQueue.length = 0;
    pending.forEach(item => item.reject(err));

  } finally {
    isWriting = false;
    
    if (writeQueue.length > 0) {
      setImmediate(processWriteQueue);
    }
  }
}

/**
 * Mark sebagai intentional restart (user triggered)
 */
function markIntentionalRestart() {
  try {
    const data = load();
    data.intentionalRestart = true;
    
    save(data).catch(err => {
      console.error("Failed to mark intentional restart:", err);
    });
    
    updateCache(data);
    console.log("✅ Marked as intentional restart");
    
  } catch (err) {
    console.error("Error in markIntentionalRestart:", err);
  }
}

/**
 * Clear intentional restart flag
 */
function clearIntentionalRestart() {
  try {
    const data = load();
    data.intentionalRestart = false;
    data.lastOnline = Date.now();
    
    // PENTING: Jika intentional restart, clear offlineSince juga
    // Agar tidak announce saat restart manual
    if (data.offlineSince) {
      console.log("Clearing offlineSince due to intentional restart");
      data.offlineSince = null;
    }
    
    save(data).catch(err => {
      console.error("Failed to clear intentional restart:", err);
    });
    
    updateCache(data);
    console.log("✅ Cleared intentional restart flag");
    
  } catch (err) {
    console.error("Error in clearIntentionalRestart:", err);
  }
}

/**
 * Mark bot sebagai offline
 */
function markOffline() {
  try {
    const data = load();
    
    // Hanya set jika belum offline
    if (!data.offlineSince) {
      data.offlineSince = Date.now();
      
      save(data).catch(err => {
        console.error("Failed to mark offline:", err);
      });
      
      updateCache(data);
      console.log("📉 Marked as offline");
    }
    
  } catch (err) {
    console.error("Error in markOffline:", err);
  }
}

/**
 * Check apakah harus announce "bot online kembali"
 */
function shouldAnnounceOnline() {
  try {
    const data = load();
    const now = Date.now();

    // 1. Jika intentional restart, JANGAN announce
    if (data.intentionalRestart) {
      console.log("❌ No announce: intentional restart");
      return false;
    }

    // 2. Jika tidak pernah offline, JANGAN announce
    if (!data.offlineSince) {
      console.log("❌ No announce: never went offline");
      return false;
    }

    // 3. Jika offline duration terlalu singkat (< 2 menit), JANGAN announce
    // Ini untuk filter network flicker
    const offlineDuration = now - data.offlineSince;
    if (offlineDuration < MIN_OFFLINE_DURATION) {
      console.log(`❌ No announce: offline too short (${Math.floor(offlineDuration / 1000)}s)`);
      return false;
    }

    // 4. Jika baru saja announce (< 10 menit yang lalu), JANGAN announce lagi
    if (data.lastAnnounce && (now - data.lastAnnounce) < ANNOUNCE_COOLDOWN) {
      const remaining = Math.floor((ANNOUNCE_COOLDOWN - (now - data.lastAnnounce)) / 1000);
      console.log(`❌ No announce: cooldown active (${remaining}s remaining)`);
      return false;
    }

    // Semua kondisi terpenuhi, boleh announce
    console.log("✅ Should announce online");
    return true;

  } catch (err) {
    console.error("Error in shouldAnnounceOnline:", err);
    return false;
  }
}

/**
 * Mark bahwa sudah announce
 */
function markAnnounced() {
  try {
    const data = load();
    data.offlineSince = null;
    data.lastAnnounce = Date.now();
    data.lastOnline = Date.now();
    
    save(data).catch(err => {
      console.error("Failed to mark announced:", err);
    });
    
    updateCache(data);
    console.log("✅ Marked as announced");
    
  } catch (err) {
    console.error("Error in markAnnounced:", err);
  }
}

/**
 * Get current status (untuk debugging)
 */
function getStatus() {
  try {
    const data = load();
    const now = Date.now();
    
    return {
      isOffline: data.offlineSince !== null,
      offlineSince: data.offlineSince 
        ? new Date(data.offlineSince).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })
        : null,
      offlineDuration: data.offlineSince 
        ? `${Math.floor((now - data.offlineSince) / 1000)} detik`
        : null,
      lastAnnounce: data.lastAnnounce
        ? new Date(data.lastAnnounce).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })
        : null,
      intentionalRestart: data.intentionalRestart,
      lastOnline: new Date(data.lastOnline).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }),
      shouldAnnounce: shouldAnnounceOnline(),
    };
  } catch (err) {
    console.error("Error getting status:", err);
    return null;
  }
}

/**
 * Reset state (untuk testing)
 */
function resetState() {
  try {
    const init = defaultState();
    saveSync(init);
    console.log("✅ Network status reset");
  } catch (err) {
    console.error("Error resetting state:", err);
  }
}

module.exports = {
  markOffline,
  shouldAnnounceOnline,
  markAnnounced,
  markIntentionalRestart,
  clearIntentionalRestart,
  getStatus,
  resetState,
};