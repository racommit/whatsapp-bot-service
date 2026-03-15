// ===============================
// AUTORESPOND ENGINE
// File-based auto-reply tanpa perlu AI
// ===============================

const fs = require("fs");
const path = require("path");

const CONFIG_PATH = path.join(__dirname, "autorespond.json");
const STATS_PATH = path.join(__dirname, "autorespond_stats.json");

// Cache config agar tidak baca file terus
let configCache = null;
let configLastLoad = 0;
const CACHE_TTL = 30_000; // 30 detik

// Stats tracking (persisted to file so api-server can read cross-process)
let stats = loadStatsFromFile();

function loadStatsFromFile() {
  try {
    const raw = fs.readFileSync(STATS_PATH, "utf-8");
    const data = JSON.parse(raw);
    return {
      matches: data.matches || {},
      misses: data.misses || 0,
      totalHits: data.totalHits || 0,
      lastReset: data.lastReset || Date.now(),
    };
  } catch {
    return { matches: {}, misses: 0, totalHits: 0, lastReset: Date.now() };
  }
}

function saveStatsToFile() {
  try {
    fs.writeFileSync(STATS_PATH, JSON.stringify(stats, null, 2));
  } catch (err) {
    console.error("❌ Gagal save autorespond_stats.json:", err.message);
  }
}

/**
 * Load autorespond config (with cache)
 */
function loadConfig() {
  const now = Date.now();
  if (configCache && now - configLastLoad < CACHE_TTL) {
    return configCache;
  }
  try {
    const raw = fs.readFileSync(CONFIG_PATH, "utf-8");
    configCache = JSON.parse(raw);
    configLastLoad = now;
    return configCache;
  } catch (err) {
    console.error("❌ Gagal load autorespond.json:", err.message);
    return null;
  }
}

/**
 * Reload config (force, bypass cache)
 */
function reloadConfig() {
  configCache = null;
  configLastLoad = 0;
  // Invalidate TF-IDF corpus cache when config changes
  try {
    const selflearn = require("./selflearn");
    if (selflearn.invalidateCorpusCache) selflearn.invalidateCorpusCache();
  } catch {}
  return loadConfig();
}

/**
 * Normalize text untuk matching
 * - lowercase, hapus tanda baca, trim whitespace
 */
function normalize(text) {
  return text
    .toLowerCase()
    .replace(/[.,!?;:'"()[\]{}\-_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Check apakah text match dengan sebuah response entry
 * Returns: { matched: boolean, score: number, matchType: string }
 */
function matchEntry(normalizedText, entry) {
  // 1. Exact phrase match (highest priority)
  if (entry.phrases && entry.phrases.length > 0) {
    for (const phrase of entry.phrases) {
      const normPhrase = normalize(phrase);
      if (normalizedText === normPhrase || normalizedText.includes(normPhrase)) {
        return { matched: true, score: 1.0, matchType: "phrase" };
      }
    }
  }

  // 2. Keyword match
  if (entry.keywords && entry.keywords.length > 0) {
    const words = normalizedText.split(" ");
    let matchedKeywords = 0;

    for (const keyword of entry.keywords) {
      const normKeyword = normalize(keyword);
      // Support multi-word keywords
      if (normKeyword.includes(" ")) {
        if (normalizedText.includes(normKeyword)) {
          matchedKeywords++;
        }
      } else {
        if (words.includes(normKeyword)) {
          matchedKeywords++;
        }
      }
    }

    if (matchedKeywords > 0) {
      // Score based on proportion of keywords matched
      const score = matchedKeywords / entry.keywords.length;
      // Untuk keyword tunggal di pesan pendek, beri score tinggi
      if (words.length <= 3 && matchedKeywords > 0) {
        return { matched: true, score: Math.max(score, 0.8), matchType: "keyword" };
      }
      // Pesan panjang (>3 kata) + cuma 1 keyword match → butuh score lebih tinggi
      // supaya ga false match kayak "abis lebaran ya bot" match keyword "bot"
      if (matchedKeywords === 1 && words.length > 3) {
        if (score >= 0.8) {
          return { matched: true, score, matchType: "keyword" };
        }
        // Score terlalu rendah, skip
        return { matched: false, score: 0, matchType: null };
      }
      if (score >= 0.3 || matchedKeywords >= 2) {
        return { matched: true, score, matchType: "keyword" };
      }
    }
  }

  return { matched: false, score: 0, matchType: null };
}

/**
 * Find best matching autorespond for a message
 * Returns: { id, category, reply, score, matchType } or null
 */
function findMatch(messageText) {
  const config = loadConfig();
  if (!config || !config.enabled) return null;

  const normalized = normalize(messageText);
  if (!normalized) return null;

  let bestMatch = null;
  let bestScore = 0;

  for (const entry of config.responses) {
    // Skip media_only entries for text messages
    if (entry.matchType === "media_only") continue;

    const result = matchEntry(normalized, entry);
    if (result.matched && result.score > bestScore) {
      bestScore = result.score;
      bestMatch = {
        id: entry.id,
        category: entry.category,
        replies: entry.replies,
        score: result.score,
        matchType: result.matchType,
      };
    }
  }

  // If no keyword/phrase match, try TF-IDF via selflearn
  if (!bestMatch) {
    try {
      const selflearn = require("./selflearn");
      if (selflearn.findTFIDFMatch) {
        const tfidfResult = selflearn.findTFIDFMatch(messageText, config);
        if (tfidfResult) {
          trackMatch(tfidfResult.id);
          if (config.config.logMatches) {
            console.log(
              `📋 Autorespond TF-IDF [${tfidfResult.id}] score=${tfidfResult.score.toFixed(3)} → "${messageText.substring(0, 40)}"`
            );
          }
          return tfidfResult;
        }
      }
    } catch {}
    return null;
  }

  // Pick random reply
  const reply = bestMatch.replies[Math.floor(Math.random() * bestMatch.replies.length)];

  // Track stats
  trackMatch(bestMatch.id);

  if (config.config.logMatches) {
    console.log(
      `📋 Autorespond [${bestMatch.id}] score=${bestScore.toFixed(2)} ` +
      `type=${bestMatch.matchType} → "${messageText.substring(0, 40)}"`
    );
  }

  return {
    id: bestMatch.id,
    category: bestMatch.category,
    reply,
    score: bestScore,
    matchType: bestMatch.matchType,
  };
}

/**
 * Check media-only autorespond (for stickers, images without text)
 */
function findMediaMatch() {
  const config = loadConfig();
  if (!config || !config.enabled) return null;

  const entry = config.responses.find((r) => r.matchType === "media_only");
  if (!entry) return null;

  const reply = entry.replies[Math.floor(Math.random() * entry.replies.length)];
  return { id: entry.id, category: entry.category, reply, score: 1.0, matchType: "media" };
}

/**
 * Check if fallback to AI is enabled
 */
function shouldFallbackToAI() {
  const config = loadConfig();
  return config ? config.fallbackToAI : true;
}

/**
 * Track match statistics
 */
function trackMatch(entryId) {
  if (!stats.matches[entryId]) {
    stats.matches[entryId] = 0;
  }
  stats.matches[entryId]++;
  stats.totalHits++;
  saveStatsToFile();
}

/**
 * Track a miss (no match found)
 */
function trackMiss() {
  stats.misses++;
  saveStatsToFile();
}

/**
 * Get autorespond stats
 */
function getStats() {
  // Reload from file to get cross-process stats
  stats = loadStatsFromFile();
  const config = loadConfig();
  const totalEntries = config ? config.responses.length : 0;

  // Sort matches by count
  const topMatches = Object.entries(stats.matches)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([id, count]) => ({ id, count }));

  return {
    enabled: config ? config.enabled : false,
    fallbackToAI: config ? config.fallbackToAI : true,
    totalEntries,
    totalHits: stats.totalHits,
    totalMisses: stats.misses,
    hitRate: stats.totalHits + stats.misses > 0
      ? ((stats.totalHits / (stats.totalHits + stats.misses)) * 100).toFixed(1) + "%"
      : "N/A",
    topMatches,
    lastReset: new Date(stats.lastReset).toISOString(),
  };
}

/**
 * Reset stats
 */
function resetStats() {
  stats = { matches: {}, misses: 0, totalHits: 0, lastReset: Date.now() };
  saveStatsToFile();
}

/**
 * Save config to disk and refresh cache
 */
function saveConfig(config) {
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
    configCache = config;
    configLastLoad = Date.now();
    return true;
  } catch (err) {
    console.error("❌ Gagal save autorespond config:", err.message);
    return false;
  }
}

/**
 * Toggle autorespond on/off
 */
function setEnabled(enabled) {
  const config = loadConfig();
  if (!config) return false;
  config.enabled = enabled;
  return saveConfig(config);
}

/**
 * Toggle AI fallback on/off
 */
function setFallbackToAI(enabled) {
  const config = loadConfig();
  if (!config) return false;
  config.fallbackToAI = enabled;
  return saveConfig(config);
}

// ===============================
// CRUD FUNCTIONS (for dashboard)
// ===============================

/**
 * Get full config overview + stats (for dashboard)
 */
function getFullConfig() {
  const config = loadConfig();
  if (!config) return null;
  return {
    enabled: config.enabled,
    fallbackToAI: config.fallbackToAI,
    config: config.config,
    responses: config.responses.map((r) => ({
      id: r.id,
      category: r.category,
      keywordCount: (r.keywords || []).length,
      phraseCount: (r.phrases || []).length,
      replyCount: (r.replies || []).length,
      matchType: r.matchType || "text",
    })),
    stats: getStats(),
  };
}

/**
 * Get all entries (full detail for editing)
 */
function getEntries() {
  const config = loadConfig();
  if (!config) return [];
  return config.responses;
}

/**
 * Add a new autorespond entry
 */
function addEntry(entry) {
  const config = loadConfig();
  if (!config) return { success: false, error: "Config not loaded" };

  if (!entry.id || typeof entry.id !== "string") {
    return { success: false, error: "ID wajib diisi" };
  }
  const cleanId = entry.id.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  if (config.responses.some((r) => r.id === cleanId)) {
    return { success: false, error: `ID '${cleanId}' sudah ada` };
  }
  if (
    (!entry.keywords || entry.keywords.length === 0) &&
    (!entry.phrases || entry.phrases.length === 0) &&
    entry.matchType !== "media_only"
  ) {
    return { success: false, error: "Minimal 1 keyword atau phrase" };
  }
  if (!entry.replies || entry.replies.length === 0) {
    return { success: false, error: "Minimal 1 reply" };
  }

  const newEntry = {
    id: cleanId,
    category: entry.category || "general",
    keywords: (entry.keywords || []).filter((k) => k.trim()),
    phrases: (entry.phrases || []).filter((p) => p.trim()),
    replies: (entry.replies || []).filter((r) => r.trim()),
  };
  if (entry.matchType) newEntry.matchType = entry.matchType;

  config.responses.push(newEntry);
  return saveConfig(config)
    ? { success: true, entry: newEntry }
    : { success: false, error: "Gagal menyimpan" };
}

/**
 * Update an existing entry
 */
function updateEntry(id, updates) {
  const config = loadConfig();
  if (!config) return { success: false, error: "Config not loaded" };

  const idx = config.responses.findIndex((r) => r.id === id);
  if (idx === -1) return { success: false, error: `Entry '${id}' tidak ditemukan` };

  const entry = config.responses[idx];
  if (updates.category !== undefined) entry.category = updates.category;
  if (updates.keywords !== undefined) entry.keywords = updates.keywords.filter((k) => k.trim());
  if (updates.phrases !== undefined) entry.phrases = updates.phrases.filter((p) => p.trim());
  if (updates.replies !== undefined) entry.replies = updates.replies.filter((r) => r.trim());
  if (updates.matchType !== undefined) entry.matchType = updates.matchType;

  return saveConfig(config)
    ? { success: true, entry }
    : { success: false, error: "Gagal menyimpan" };
}

/**
 * Delete an entry by ID
 */
function deleteEntry(id) {
  const config = loadConfig();
  if (!config) return { success: false, error: "Config not loaded" };

  const idx = config.responses.findIndex((r) => r.id === id);
  if (idx === -1) return { success: false, error: `Entry '${id}' tidak ditemukan` };

  config.responses.splice(idx, 1);
  return saveConfig(config)
    ? { success: true }
    : { success: false, error: "Gagal menyimpan" };
}

/**
 * Test match (dry run, tanpa tracking stats)
 */
function testMatch(messageText) {
  const config = loadConfig();
  if (!config) return { matched: false, error: "Config not loaded" };

  const normalized = normalize(messageText);
  if (!normalized) return { matched: false, reason: "Empty message" };

  let bestMatch = null;
  let bestScore = 0;

  for (const entry of config.responses) {
    if (entry.matchType === "media_only") continue;
    const result = matchEntry(normalized, entry);
    if (result.matched && result.score > bestScore) {
      bestScore = result.score;
      bestMatch = {
        id: entry.id,
        category: entry.category,
        replies: entry.replies,
        score: result.score,
        matchType: result.matchType,
      };
    }
  }

  if (!bestMatch) return { matched: false };

  const reply = bestMatch.replies[Math.floor(Math.random() * bestMatch.replies.length)];
  return {
    matched: true,
    id: bestMatch.id,
    category: bestMatch.category,
    reply,
    score: bestMatch.score,
    matchType: bestMatch.matchType,
  };
}

// Expose loadConfig for selflearn integration
function getConfig() {
  return loadConfig();
}

module.exports = {
  findMatch,
  findMediaMatch,
  shouldFallbackToAI,
  getStats,
  resetStats,
  setEnabled,
  setFallbackToAI,
  reloadConfig,
  trackMiss,
  getConfig,
  // CRUD for dashboard
  getFullConfig,
  getEntries,
  addEntry,
  updateEntry,
  deleteEntry,
  testMatch,
};
