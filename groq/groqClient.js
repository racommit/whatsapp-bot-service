// ===============================
// GROQ API CLIENT
// Zero dependencies — uses native fetch (Node 18+)
// ===============================

const fs = require("fs").promises;
const path = require("path");

const CONFIG_FILE = path.join(__dirname, "groq_config.json");
const API_URL = "https://api.groq.com/openai/v1/chat/completions";

let configCache = null;
let configCacheAt = 0;
const CONFIG_CACHE_TTL = 60_000;

// ===============================
// PER-USER CONVERSATION MEMORY (in-memory, auto-expire)
// ===============================
const conversationHistory = new Map(); // userId -> { messages: [], lastActivity: timestamp }
const HISTORY_MAX_TURNS = 6;           // Simpan 6 turn terakhir (3 tanya + 3 jawab)
const HISTORY_TTL = 30 * 60_000;       // Expire setelah 30 menit idle

function getUserHistory(userId) {
  const entry = conversationHistory.get(userId);
  if (!entry) return [];
  // Expire kalau idle > 30 menit
  if (Date.now() - entry.lastActivity > HISTORY_TTL) {
    conversationHistory.delete(userId);
    return [];
  }
  return entry.messages;
}

function addToHistory(userId, role, content) {
  if (!conversationHistory.has(userId)) {
    conversationHistory.set(userId, { messages: [], lastActivity: Date.now() });
  }
  const entry = conversationHistory.get(userId);
  entry.messages.push({ role, content });
  entry.lastActivity = Date.now();
  // Trim kalau kebanyakan (keep last N)
  if (entry.messages.length > HISTORY_MAX_TURNS) {
    entry.messages = entry.messages.slice(-HISTORY_MAX_TURNS);
  }
}

function clearUserHistory(userId) {
  conversationHistory.delete(userId);
}

// Cleanup expired sessions tiap 10 menit
setInterval(() => {
  const now = Date.now();
  for (const [userId, entry] of conversationHistory) {
    if (now - entry.lastActivity > HISTORY_TTL) {
      conversationHistory.delete(userId);
    }
  }
}, 10 * 60_000);

// ===============================
// CONFIG
// ===============================

async function loadConfig() {
  const now = Date.now();
  if (configCache && now - configCacheAt < CONFIG_CACHE_TTL) {
    return configCache;
  }

  try {
    const data = await fs.readFile(CONFIG_FILE, "utf8");
    configCache = JSON.parse(data);
    configCacheAt = now;
    return configCache;
  } catch (err) {
    console.error("❌ Groq config load error:", err.message);
    return {
      enabled: false,
      apiKey: "",
      fallbackMessage: "Maaf bro, lagi ga bisa jawab sekarang.",
    };
  }
}

async function saveConfig(config) {
  await fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2));
  configCache = config;
  configCacheAt = Date.now();
}

// ===============================
// CORE: Call Groq API
// ===============================

async function callGroqAPI(messages, config) {
  if (!config.apiKey) {
    return { success: false, error: "API key belum diset" };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs || 15000);

  try {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model || "llama-3.3-70b-versatile",
        messages,
        max_tokens: config.maxTokens || 200,
        temperature: config.temperature || 0.7,
      }),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (!response.ok) {
      const errBody = await response.text();
      console.error(`❌ Groq API ${response.status}:`, errBody.substring(0, 200));

      if (response.status === 429) {
        return { success: false, error: "Rate limit exceeded", retryable: true };
      }
      if (response.status === 401) {
        return { success: false, error: "API key tidak valid" };
      }
      return { success: false, error: `HTTP ${response.status}` };
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content?.trim();

    if (!content) {
      return { success: false, error: "Empty response from Groq" };
    }

    return {
      success: true,
      response: content,
      model: data.model,
      usage: data.usage,
    };
  } catch (err) {
    clearTimeout(timeout);
    if (err.name === "AbortError") {
      return { success: false, error: "Timeout", retryable: true };
    }
    console.error("❌ Groq API error:", err.message);
    return { success: false, error: err.message, retryable: true };
  }
}

// ===============================
// PUBLIC: Generate AI Response
// Same interface as openclawClient
// ===============================

async function generateAIResponse(userId, text) {
  const config = await loadConfig();

  if (!config.enabled) {
    return { success: false, error: "Groq disabled" };
  }

  if (!config.apiKey) {
    return { success: false, error: "API key belum diset" };
  }

  const systemPrompt =
    config.systemPrompt ||
    "Kamu adalah Bot Angkatan. Jawab dengan santai, bahasa gaul Indonesia, singkat.";

  // Ambil history percakapan user ini (auto-expire 30 menit)
  const history = getUserHistory(userId);

  const messages = [
    { role: "system", content: systemPrompt },
    ...history,
    { role: "user", content: text },
  ];

  console.log(`🤖 Groq: generating for "${text.substring(0, 50)}..." (history: ${history.length} msgs)`);

  const result = await callGroqAPI(messages, config);

  if (result.success) {
    // Simpan turn ini ke history
    addToHistory(userId, "user", text);
    addToHistory(userId, "assistant", result.response);
    console.log(
      `🤖 Groq OK [${result.model}] ${result.usage?.total_tokens || "?"}tok → "${result.response.substring(0, 80)}..."`
    );
  } else {
    console.log(`🤖 Groq FAIL: ${result.error}`);
  }

  return result;
}

// ===============================
// HEALTH CHECK
// ===============================

async function checkHealth() {
  const config = await loadConfig();

  if (!config.enabled) {
    return { healthy: false, reason: "Groq disabled" };
  }
  if (!config.apiKey) {
    return { healthy: false, reason: "API key belum diset" };
  }

  const result = await callGroqAPI(
    [
      { role: "system", content: "Reply with exactly: OK" },
      { role: "user", content: "health check" },
    ],
    { ...config, maxTokens: 10 }
  );

  return {
    healthy: result.success,
    reason: result.success ? "Connected" : result.error,
    model: config.model,
  };
}

// ===============================
// TEST CONNECTION (for dashboard)
// ===============================

async function testConnection(apiKey) {
  const config = await loadConfig();
  const testConfig = { ...config, apiKey: apiKey || config.apiKey, maxTokens: 100 };

  const result = await callGroqAPI(
    [
      {
        role: "system",
        content:
          "Kamu adalah Bot Angkatan 36. Jawab singkat dan santai dalam bahasa Indonesia gaul.",
      },
      { role: "user", content: "Halo, apa kabar? Perkenalkan diri dong!" },
    ],
    testConfig
  );

  return result;
}

module.exports = {
  loadConfig,
  saveConfig,
  generateAIResponse,
  checkHealth,
  testConnection,
  clearUserHistory,
};
