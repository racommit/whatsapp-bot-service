const { execFile } = require("child_process");
const fs = require("fs").promises;
const path = require("path");

// ===============================
// CONFIG
// ===============================
const CONFIG_FILE = path.join(__dirname, "openclaw_config.json");
const OPENCLAW_BIN = "/home/agustiserve/.npm-global/bin/openclaw";

let configCache = null;
let configCacheAt = 0;
const CONFIG_CACHE_TTL = 60_000; // 60 seconds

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
    console.error("❌ OpenClaw config load error:", err.message);
    return {
      enabled: false,
      fallbackMessage: "Maaf, lagi ga bisa jawab sekarang.",
    };
  }
}

async function saveConfig(config) {
  await fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2));
  configCache = config;
  configCacheAt = Date.now();
}

// ===============================
// CORE: Execute openclaw agent CLI
// ===============================

/**
 * Run `openclaw agent` CLI and capture stdout.
 * Returns { success, output, error }
 */
function runOpenClawAgent({ message, sessionId, timeout }) {
  return new Promise((resolve) => {
    const args = ["agent", "--message", message];

    if (sessionId) {
      args.push("--session-id", sessionId);
    }

    // Use --local to run embedded (no gateway needed for agent turn)
    // Actually, openclaw agent connects to gateway by default — which is what we want
    // for session context persistence

    const child = execFile(OPENCLAW_BIN, args, {
      timeout: timeout || 30_000,
      maxBuffer: 1024 * 1024, // 1MB
      env: {
        ...process.env,
        PATH: `/home/agustiserve/.npm-global/bin:${process.env.PATH || ""}`,
      },
    }, (error, stdout, stderr) => {
      if (error) {
        if (error.killed) {
          return resolve({ success: false, output: null, error: "openclaw_timeout" });
        }
        if (error.code === "ENOENT") {
          return resolve({ success: false, output: null, error: "openclaw_not_found" });
        }
        // Connection refused or other errors
        const errMsg = stderr || error.message || "unknown error";
        return resolve({ success: false, output: null, error: `openclaw_error: ${errMsg.substring(0, 200)}` });
      }

      const output = (stdout || "").trim();
      if (!output) {
        return resolve({ success: false, output: null, error: "openclaw_empty_response" });
      }

      resolve({ success: true, output, error: null });
    });
  });
}

// ===============================
// PUBLIC API
// ===============================

/**
 * Generate an AI response for an incoming DM.
 * Uses session-id per user for conversation context.
 *
 * @param {string} userId - User JID or phone number
 * @param {string} messageText - The user's message
 * @returns {{ success: boolean, response: string|null, error: string|null }}
 */
async function generateAIResponse(userId, messageText) {
  const config = await loadConfig();

  if (!config.enabled) {
    return { success: false, response: null, error: "openclaw_disabled" };
  }

  // Build prompt with clear system/user boundary
  const prompt = `<SYSTEM_INSTRUCTIONS>\n${config.systemPrompt}\n</SYSTEM_INSTRUCTIONS>\n\n<USER_MESSAGE>\n${messageText}\n</USER_MESSAGE>\n\nBalas user message di atas sesuai system instructions. Output HANYA balasan langsung.`;

  // Session ID per user for conversation continuity
  const cleanUserId = String(userId).replace(/@.*$/, "").replace(/\D/g, "");
  const sessionId = `bot-dm-${cleanUserId}`;

  const result = await runOpenClawAgent({
    message: prompt,
    sessionId,
    timeout: config.timeoutMs || 30_000,
  });

  if (!result.success) {
    return { success: false, response: null, error: result.error };
  }

  // Clean up common AI prefixes/suffixes that leak through
  let response = result.output
    .replace(/^(Berikut|Here's|Here is|Sure|Tentu|Baik|Okay|Ok,)[^\n]*:\s*/i, "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
  if (config.maxResponseLength && response.length > config.maxResponseLength) {
    response = response.substring(0, config.maxResponseLength).trim();
    // Try to cut at last sentence
    const lastDot = response.lastIndexOf(".");
    if (lastDot > config.maxResponseLength * 0.5) {
      response = response.substring(0, lastDot + 1);
    }
  }

  return { success: true, response, error: null };
}

/**
 * Generate a tagihan iuran template with placeholders.
 * Called ONCE per batch, not per person.
 *
 * @param {string} bulan - Month name (e.g., "Februari 2026")
 * @param {number} jumlahOrang - Number of people to be reminded
 * @returns {{ success: boolean, template: string|null, error: string|null }}
 */
async function generateTagihanTemplate(bulan, jumlahOrang) {
  const config = await loadConfig();

  if (!config.enabled) {
    return { success: false, template: null, error: "openclaw_disabled" };
  }

  const prompt = `${config.templatePrompt}\n\nKonteks: Bulan ${bulan}.\n\nATURAN OUTPUT:\n- Output HANYA template pesannya saja.\n- TANPA penjelasan, TANPA komentar, TANPA pembuka seperti 'Berikut...' atau 'Ini template...'.\n- Placeholder {nama}, {bulan} WAJIB ada.\n- Langsung isi template-nya.`;

  const result = await runOpenClawAgent({
    message: prompt,
    sessionId: `bot-tagihan-${bulan.replace(/\s+/g, "-").toLowerCase()}`,
    timeout: config.templateTimeoutMs || 45_000,
  });

  if (!result.success) {
    return { success: false, template: null, error: result.error };
  }

  const template = result.output
    .replace(/^(Berikut|Here's|Here is|Sure|Tentu|Baik|Okay|Ok,)[^\n]*:\s*/i, "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();

  // Validate template has required placeholders
  if (!template.includes("{nama}")) {
    console.log("⚠️ AI tagihan template missing {nama} placeholder");
    return { success: false, template: null, error: "missing_placeholder_nama" };
  }

  return { success: true, template, error: null };
}

/**
 * Generate a group message with AI variation.
 * Used for: sepi ringan, insight iuran, progress milestone,
 * urgent reminder, early bird.
 *
 * @param {string} type - Message type key matching groupPrompts in config
 * @param {object} context - Data to inject into prompt (stats, names, etc.)
 * @returns {{ success: boolean, message: string|null, error: string|null }}
 */
async function generateGroupMessage(type, context = {}) {
  const config = await loadConfig();

  if (!config.enabled) {
    return { success: false, message: null, error: "openclaw_disabled" };
  }

  const prompts = config.groupPrompts || {};
  const basePrompt = prompts[type];

  if (!basePrompt) {
    return { success: false, message: null, error: `no_prompt_for_type:${type}` };
  }

  // Replace context placeholders in prompt
  let prompt = basePrompt;
  for (const [key, value] of Object.entries(context)) {
    prompt = prompt.replace(new RegExp(`\\{${key}\\}`, "g"), String(value));
  }

  prompt += "\n\nATURAN OUTPUT:\n- Output HANYA pesan WhatsApp-nya saja.\n- TANPA penjelasan, TANPA komentar, TANPA pembuka seperti 'Berikut...' atau 'Ini template...'.\n- Bahasa Indonesia casual (lo-gue / santai anak muda).\n- Langsung isi pesannya.";

  const result = await runOpenClawAgent({
    message: prompt,
    sessionId: `bot-group-${type}`,
    timeout: config.timeoutMs || 30_000,
  });

  if (!result.success) {
    return { success: false, message: null, error: result.error };
  }

  let message = result.output
    .replace(/^(Berikut|Here's|Here is|Sure|Tentu|Baik|Okay|Ok,)[^\n]*:\s*/i, "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();

  // Truncate if too long (group messages should be concise)
  const maxLen = config.maxGroupMessageLength || 800;
  if (message.length > maxLen) {
    message = message.substring(0, maxLen).trim();
    const lastNewline = message.lastIndexOf("\n");
    if (lastNewline > maxLen * 0.6) {
      message = message.substring(0, lastNewline).trim();
    }
  }

  return { success: true, message, error: null };
}

/**
 * Check if OpenClaw gateway is reachable.
 * Uses a lightweight HTTP request to the gateway.
 *
 * @returns {boolean}
 */
async function checkHealth() {
  const config = await loadConfig();
  const baseUrl = config.baseUrl || "http://127.0.0.1:18789";

  return new Promise((resolve) => {
    const http = require("http");
    const url = new URL(`${baseUrl}/tools/invoke`);

    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.token}`,
        },
        timeout: 5000,
      },
      (res) => {
        // Any response means gateway is up (even 4xx)
        resolve(true);
        res.resume(); // drain response
      }
    );

    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });

    // Send a minimal request
    req.write(JSON.stringify({ tool: "sessions_list", args: {} }));
    req.end();
  });
}

module.exports = {
  loadConfig,
  saveConfig,
  generateAIResponse,
  generateTagihanTemplate,
  generateGroupMessage,
  checkHealth,
};
