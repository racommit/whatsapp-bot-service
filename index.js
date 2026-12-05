const {
  default: makeWASocket,
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  delay,
} = require("@whiskeysockets/baileys");
const pino = require("pino");
const cron = require("node-cron");
const dns = require("dns");
const fs = require("fs").promises;
const path = require("path");
const { isBanned, registerMessage, banUser, unbanUser } = require("./userBan");
const { getBadgeDisplay, getLeaderboard, getMonthlyLeaderboard } = require("./badgeSystem");
const { Boom } = require("@hapi/boom");

// ===============================
// INTERNAL MODULES
// ===============================
const { getConfig } = require("./config");
const { generateReport } = require("./report");
const { checkRateLimit } = require("./ratelimiter");
const { getIuranByNama, getIuranSummary, getAllMembersStatus, getDormantMembers } = require("./iuran");
const { canSendReport } = require("./reportGuard");
const {
  markHumanMessage,
  canBotSpeak,
  markBotMessage,
  getState,
  getRawStateForLogic,
  saveState,
  getLastEventSentKey,
  markEventSent,
} = require("./groupActivity");
const {
  markOffline,
  shouldAnnounceOnline,
  markAnnounced,
  markIntentionalRestart,
  clearIntentionalRestart,
} = require("./networkStatus");
const pool = require("./messagePool");
const {
  checkAndSendProgressBar,
  checkAndSendEarlyBird,
  getVariedMessageWithPaymentLink,
  sendThankYou,
  generateHallOfFame: generateHallOfFameFromEngagement,
  resetMonthlyState,
  loadThankQueue,
  detectNewPayers,
  queueThankYouMessages,
  getThankYouDueToday,
  markThankYouSent,
} = require("./smartEngagement");
const { getVersionString, VERSION } = require("./version");
const updateLogger = require("./updateLogger");
const {
  generateAIResponse,
  checkHealth: checkGroqHealth,
  loadConfig: loadGroqConfig,
  saveConfig: saveGroqConfig,
} = require("./groq/groqClient");
const {
  AI_QUEUE_CONFIG,
  queueAIResponse,
  getAIPending,
  markAIProcessed,
  canUserReceiveAI,
  reserveAISlot,
  cancelAIReservation,
  getAIQueueStats,
  resetAIQueueDaily,
  cleanupExpiredItems: cleanupExpiredAIItems,
  getAIRetryable,
  resetAIItemForRetry,
  setScheduledSendAt,
} = require("./aiResponseQueue");
const {
  findMatch: findAutorespond,
  findMediaMatch,
  shouldFallbackToAI,
  getStats: getAutorespondStats,
  resetStats: resetAutorespondStats,
  setEnabled: setAutorespondEnabled,
  setFallbackToAI: setAutorespondFallback,
  reloadConfig: reloadAutorespondConfig,
  trackMiss: trackAutorespondMiss,
  getConfig: getAutorespondConfig,
} = require("./autorespond");
const selflearn = require("./selflearn");
const dormantGreeting = require("./dormant-greeting");
const {
  recordHourlyHit,
  archiveDay,
  recordIncomingMessage,
  updateMessageReply,
} = require("./analytics");
const { getNickname } = require("./nicknames");
const { AntiBan, varyContent, RISK_LEVELS } = require("./antiban");

// ===============================
// ANTIBAN INSTANCE
// ===============================
const antiban = new AntiBan();

// ===============================
// CONFIG
// ===============================
const MESSAGE_CONFIG = {
  MIN_MESSAGE_DELAY: 150 * 1000,  // 2.5 menit (anti-ban)
  MAX_MESSAGE_DELAY: 240 * 1000,  // 4 menit
  TYPING_DURATION: 3000,
  MAX_MESSAGES_PER_DAY: 80,
  MAX_DM_PER_DAY: 40,
  MAX_AI_DM_PER_DAY: 25,
  MAX_GROUP_MSG_PER_DAY: 20,
  START_HOUR: 8,
  END_HOUR: 22,
  // Channel separation: extra delay saat switch antara grup <-> DM
  CHANNEL_SWITCH_MIN_DELAY: 180 * 1000,  // 3 menit minimum
  CHANNEL_SWITCH_MAX_DELAY: 300 * 1000,  // 5 menit maximum
};

const DM_CONFIG = {
  MIN_DELAY: 15 * 60 * 1000,      // 15 menit (anti-ban)
  MAX_DELAY: 45 * 60 * 1000,      // 45 menit
  BATCH_SIZE: 2,                  // Batch kecil biar lebih human
  BATCH_BREAK: 150 * 60 * 1000,   // 2.5 jam
  MAX_RETRIES: 1,
  RETRY_DELAY: 10 * 60 * 1000,
  MAX_OUTBOUND_PERSONS_PER_DAY: 5, // Max orang unik yang di-DM duluan per hari
};
const DM_INITIATION_LIMIT_CODE = "DM_INITIATION_LIMIT";

const GROUP_ID = "120363024508096916@g.us";
const GROUP_ID_TESTING = "120363422934600566@g.us";

// ===============================
// FILES
// ===============================
const QUEUE_FILE = path.join(__dirname, "dm_queue.json");
const STATS_FILE = path.join(__dirname, "dm_stats.json");
const MESSAGE_STATS_FILE = path.join(__dirname, "message_stats.json");
const DAILY_NOTICE_FILE = path.join(__dirname, "dailyLimitNotice.json");
const OUTBOUND_TODAY_FILE = path.join(__dirname, "outbound_today.json");
const INCOMING_REPLY_STATE_FILE = path.join(__dirname, "incoming_reply_state.json");
const AUTH_FOLDER = path.join(__dirname, "baileys_auth");

// ===============================
// STATE
// ===============================
let sock;
let clientReady = false;
let connectionState = "close";
let isSendingDM = false;

// --- Reconnect backoff & watchdog ---
const RECONNECT_CONFIG = {
  BASE_DELAY: 5 * 1000,         // percobaan pertama
  MAX_DELAY: 5 * 60 * 1000,     // cap normal: 5 menit
  FORBIDDEN_BASE: 15 * 60 * 1000, // 401/403 = ditolak server, jangan gedor
  FORBIDDEN_MAX: 60 * 60 * 1000,  // cap 403: 1 jam
  CONNECT_TIMEOUT: 60 * 1000,   // socket wajib "open" dalam 60s
};
let reconnectAttempts = 0;        // dipakai untuk backoff normal
let forbiddenAttempts = 0;        // dipakai untuk backoff 401/403
let reconnectTimer = null;        // hanya boleh ada satu reconnect terjadwal
let connectWatchdog = null;       // deteksi socket nyangkut di "connecting"
const scheduledAITimers = new Set(); // item ID yang sudah punya timer aktif
let lastMessageTime = 0;

// ===============================
// DM RESTRICTION DETECTION
// ===============================
let consecutiveDMFailures = 0;
let dmPaused = false;
let dmPausedAt = null;
let dmManualPause = false; // Manual pause via /dm-pause (no auto-resume)
const DM_FAIL_THRESHOLD = 3;         // Pause after 3 consecutive DM failures
const DM_PAUSE_AUTO_RESUME = 6 * 60 * 60 * 1000; // Auto-resume after 6 hours
let dmRestrictionNotified = false;    // Prevent spam notifications
const DM_PAUSE_FILE = path.join(__dirname, "dm_pause.json");

// Load persistent DM pause state on startup
try {
  const pauseData = require("fs").readFileSync(DM_PAUSE_FILE, "utf8");
  const parsed = JSON.parse(pauseData);
  if (parsed.paused) {
    dmManualPause = true;
    dmPaused = true;
    dmPausedAt = parsed.pausedAt || Date.now();
    console.log("🛑 DM manual pause restored from file");
  }
} catch (e) {
  // File doesn't exist = not paused, that's fine
}

function saveDMPauseState(paused) {
  try {
    require("fs").writeFileSync(DM_PAUSE_FILE, JSON.stringify({
      paused,
      pausedAt: paused ? Date.now() : null,
      reason: paused ? "manual" : null,
    }, null, 2));
  } catch (e) {
    console.error("❌ Failed to save DM pause state:", e.message);
  }
}

function isDMPaused() {
  // Manual pause — never auto-resume, harus /dm-resume
  if (dmManualPause) return true;

  if (!dmPaused) return false;
  // Auto-resume after DM_PAUSE_AUTO_RESUME (only for auto-detected restrictions)
  if (dmPausedAt && Date.now() - dmPausedAt > DM_PAUSE_AUTO_RESUME) {
    console.log("🔄 DM auto-resume after 6 hours cooldown");
    dmPaused = false;
    dmPausedAt = null;
    consecutiveDMFailures = 0;
    dmRestrictionNotified = false;
    return false;
  }
  return true;
}

function recordDMSuccess() {
  if (consecutiveDMFailures > 0) {
    console.log(`✅ DM success — resetting failure counter (was ${consecutiveDMFailures})`);
  }
  consecutiveDMFailures = 0;
  // If was paused and a DM somehow succeeds, auto-resume
  if (dmPaused) {
    console.log("🔄 DM success while paused — auto-resuming");
    dmPaused = false;
    dmPausedAt = null;
    dmRestrictionNotified = false;
  }
}

async function recordDMFailure(chatId, errorMsg) {
  // Only count DM failures (not group message failures)
  if (chatId.endsWith("@g.us")) return;

  consecutiveDMFailures++;
  console.log(`⚠️ DM failure #${consecutiveDMFailures}/${DM_FAIL_THRESHOLD}: ${errorMsg}`);

  if (consecutiveDMFailures >= DM_FAIL_THRESHOLD && !dmPaused) {
    dmPaused = true;
    dmPausedAt = Date.now();
    console.log("🛑 DM RESTRICTION DETECTED — All DM queues paused!");

    // Send dual notification (WA Group + Telegram)
    if (!dmRestrictionNotified) {
      dmRestrictionNotified = true;
      await notifyDMRestriction(errorMsg);
    }
  }
}

async function notifyDMRestriction(lastError) {
  const timestamp = new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" });
  const alertMsg = `🚨 *DM RESTRICTION DETECTED*

⏱️ ${timestamp}
❌ ${consecutiveDMFailures}x DM gagal berturut-turut
📝 Error terakhir: ${lastError || "unknown"}

🛑 *Semua DM queue otomatis di-PAUSE:*
• Tagihan iuran queue
• AI response queue

⏳ Auto-resume dalam 6 jam, atau ketik:
\`/dm-resume\` untuk resume manual
\`/dm-status\` untuk cek status`;

  // 1. Notify WA Grup Testing
  try {
    if (sock && clientReady) {
      await sock.sendMessage(GROUP_ID_TESTING, { text: alertMsg });
      console.log("✅ DM restriction alert sent to WA group");
    }
  } catch (err) {
    console.error("❌ Failed to send WA group alert:", err.message);
  }

  // 2. Notify Telegram via OpenClaw CLI
  try {
    const { execFile } = require("child_process");
    const telegramMsg = alertMsg.replace(/\*/g, "**"); // Markdown bold for TG

    execFile(
      "/home/agustiserve/.npm-global/bin/openclaw",
      [
        "message", "send",
        "--channel", "telegram",
        "--target", "6299322116",
        "--message", telegramMsg,
      ],
      { timeout: 15_000, env: { ...process.env, PATH: `/home/agustiserve/.npm-global/bin:${process.env.PATH || ""}` } },
      (error, stdout, stderr) => {
        if (error) {
          console.error("❌ Failed to send Telegram alert:", stderr || error.message);
        } else {
          console.log("✅ DM restriction alert sent to Telegram");
        }
      }
    );
  } catch (err) {
    console.error("❌ Telegram notification error:", err.message);
  }
}

// ===============================
// MESSAGE QUEUE
// ===============================
const messageQueue = [];
let isProcessingQueue = false;
let lastMessageChannel = null; // "group" atau "dm" — untuk channel separation

// ===============================
// ADMIN LIST (hardcoded untuk keamanan)
// ===============================
const ADMIN_NUMBERS = [
  // Tambahkan nomor admin di sini (format: 628xxxx)
  // Contoh: "6281234567890"
  "6285691964185",
  "6285885894823",
];

// ===============================
// UTILITIES
// ===============================

/**
 * Check if user is admin (group admin or in ADMIN_NUMBERS list)
 * @param {string} remoteJid - Group ID
 * @param {string} participant - User ID (sender)
 * @returns {Promise<boolean>}
 */
async function isUserAdmin(remoteJid, participant) {
  try {
    // Check if in hardcoded admin list first
    const phoneNumber = participant?.replace("@s.whatsapp.net", "");
    if (ADMIN_NUMBERS.includes(phoneNumber)) {
      return true;
    }

    // If not a group, check hardcoded list only
    if (!remoteJid?.endsWith("@g.us")) {
      return ADMIN_NUMBERS.includes(phoneNumber);
    }

    // Get group metadata to check admin status
    const groupMetadata = await sock.groupMetadata(remoteJid);
    const admins = groupMetadata.participants
      .filter(p => p.admin === "admin" || p.admin === "superadmin")
      .map(p => p.id);

    return admins.includes(participant);
  } catch (err) {
    console.error("Error checking admin status:", err.message);
    // Fallback to hardcoded list on error
    const phoneNumber = participant?.replace("@s.whatsapp.net", "");
    return ADMIN_NUMBERS.includes(phoneNumber);
  }
}

function toMB(b) {
  return (b / 1024 / 1024).toFixed(1);
}

function formatUptime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}j ${m}m`;
}

function nowWIB() {
  return new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" })
  );
}

function getTodayDateString() {
  const now = nowWIB();
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

function getCurrentMonth() {
  const now = nowWIB();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function isWorkingHours() {
  const hour = nowWIB().getHours();
  return hour >= MESSAGE_CONFIG.START_HOUR && hour < MESSAGE_CONFIG.END_HOUR;
}

function getRandomDelay(min, max) {
  return Math.floor(min + Math.random() * (max - min));
}

function getLimitMessage() {
  const messages = [
    "😵‍💫 Bot lagi capek hari ini. Kuota obrolan sudah penuh. Coba lagi besok ya.",
    "🤖 Sistem lagi rehat dulu. Otak bot butuh tidur. Balik besok 🙏",
    "⚡ Energi bot hari ini habis. Besok kita ngobrol lagi.",
    "🪫 Bot kelelahan sosial. Hari ini cukup ya. Sampai besok 👋",
    "😴 Hari ini bot sudah kerja keras. Lanjut besok biar tetap waras.",
  ];
  return messages[Math.floor(Math.random() * messages.length)];
}

// ===============================
// MESSAGE STATS
// ===============================
async function loadMessageStats() {
  try {
    const data = await fs.readFile(MESSAGE_STATS_FILE, "utf8");
    return JSON.parse(data);
  } catch {
    return { date: getTodayDateString(), total: 0, dm: 0, group: 0 };
  }
}

async function saveMessageStats(stats) {
  try {
    await fs.writeFile(MESSAGE_STATS_FILE, JSON.stringify(stats, null, 2));
  } catch (err) {
    console.error("Error saving message stats:", err);
  }
}

async function getMessageStats() {
  const stats = await loadMessageStats();
  const today = getTodayDateString();

  if (stats.date !== today) {
    // Archive yesterday's stats before resetting
    await archiveDay(stats);
    return { date: today, total: 0, dm: 0, group: 0 };
  }

  return stats;
}

async function canSendMessage(type = "general") {
  const stats = await getMessageStats();

  if (stats.total >= MESSAGE_CONFIG.MAX_MESSAGES_PER_DAY) {
    return false;
  }

  if (type === "dm" && stats.dm >= MESSAGE_CONFIG.MAX_DM_PER_DAY) {
    return false;
  }

  if (type === "group" && stats.group >= MESSAGE_CONFIG.MAX_GROUP_MSG_PER_DAY) {
    return false;
  }

  return true;
}

async function incrementMessageStats(type = "general") {
  const stats = await getMessageStats();
  stats.total++;

  if (type === "dm") stats.dm++;
  if (type === "group") stats.group++;

  await saveMessageStats(stats);
  
  // Track hourly distribution for analytics
  await recordHourlyHit();
  
  console.log(
    `📊 Messages today: ${stats.total}/${MESSAGE_CONFIG.MAX_MESSAGES_PER_DAY} (DM: ${stats.dm}, Group: ${stats.group})`
  );
}

// ===============================
// DM STATS
// ===============================
async function loadStats() {
  try {
    const data = await fs.readFile(STATS_FILE, "utf8");
    return JSON.parse(data);
  } catch {
    return { date: getTodayDateString(), count: 0, dmCount: 0, aiCount: 0 };
  }
}

async function saveStats(stats) {
  try {
    await fs.writeFile(STATS_FILE, JSON.stringify(stats, null, 2));
  } catch (err) {
    console.error("Error saving stats:", err);
  }
}

async function getDMStats() {
  const stats = await loadStats();
  const today = getTodayDateString();

  if (stats.date !== today) {
    return { date: today, count: 0, dmCount: 0, aiCount: 0 };
  }

  // Migrasi dari format lama (hanya count) ke format baru
  if (stats.dmCount === undefined) stats.dmCount = 0;
  if (stats.aiCount === undefined) stats.aiCount = 0;

  return stats;
}

// Increment untuk DM broadcast/schedule
async function incrementDMCount() {
  const stats = await getDMStats();
  stats.count++;
  stats.dmCount++;
  await saveStats(stats);
  console.log(`📨 DM Broadcast: ${stats.dmCount}/${MESSAGE_CONFIG.MAX_DM_PER_DAY} (total: ${stats.count})`);
  return stats.dmCount;
}

// Increment untuk AI response
async function incrementAIDMCount() {
  const stats = await getDMStats();
  stats.count++;
  stats.aiCount++;
  await saveStats(stats);
  console.log(`🤖 AI DM: ${stats.aiCount}/${MESSAGE_CONFIG.MAX_AI_DM_PER_DAY} (total: ${stats.count})`);
  return stats.aiCount;
}

// Cek quota DM broadcast
async function canSendMoreDM() {
  const stats = await getDMStats();
  return stats.dmCount < MESSAGE_CONFIG.MAX_DM_PER_DAY;
}

// Cek quota AI response
async function canSendMoreAIDM() {
  const stats = await getDMStats();
  return stats.aiCount < MESSAGE_CONFIG.MAX_AI_DM_PER_DAY;
}

// ===============================
// DAILY OUTBOUND PERSON LIMITER
// ===============================
function normalizeDMRecipient(value) {
  if (!value) return null;

  const raw = String(value).trim();
  if (!raw || raw.endsWith("@g.us")) return null;

  if (raw.includes("@")) {
    const jidClean = raw.replace(/@.*$/, "");
    const digits = jidClean.replace(/[^\d]/g, "");
    return digits || null;
  }

  const digits = raw.replace(/[^\d]/g, "");
  return digits || null;
}

function uniqRecipients(values = []) {
  return [...new Set(values.map(normalizeDMRecipient).filter(Boolean))];
}

function createOutboundTodayState() {
  return {
    date: getTodayDateString(),
    outboundRecipients: [],
    inboundRecipients: [],
    // Backward compatibility untuk format lama.
    recipients: [],
  };
}

function sanitizeOutboundToday(raw) {
  const today = getTodayDateString();
  if (!raw || raw.date !== today) {
    return createOutboundTodayState();
  }

  const outboundRecipients = uniqRecipients(
    Array.isArray(raw.outboundRecipients)
      ? raw.outboundRecipients
      : Array.isArray(raw.recipients)
        ? raw.recipients
        : []
  );
  const inboundRecipients = uniqRecipients(raw.inboundRecipients);

  return {
    date: today,
    outboundRecipients,
    inboundRecipients,
    recipients: outboundRecipients,
  };
}

async function loadOutboundToday() {
  try {
    const data = await fs.readFile(OUTBOUND_TODAY_FILE, "utf8");
    return sanitizeOutboundToday(JSON.parse(data));
  } catch {
    return createOutboundTodayState();
  }
}

async function saveOutboundToday(data) {
  const sanitized = sanitizeOutboundToday(data);
  await fs.writeFile(OUTBOUND_TODAY_FILE, JSON.stringify(sanitized, null, 2));
}

/**
 * Cek apakah DM ke user ini butuh slot outbound baru atau bisa bypass.
 * Kalau user chat duluan hari ini, bot boleh balas tanpa makan slot.
 */
async function getDMInitiationDecision(chatId) {
  const recipient = normalizeDMRecipient(chatId);
  if (!recipient) {
    return {
      allowed: true,
      reason: "not_dm",
      recipient: null,
      used: 0,
      max: DM_CONFIG.MAX_OUTBOUND_PERSONS_PER_DAY,
    };
  }

  const data = await loadOutboundToday();
  const used = data.outboundRecipients.length;

  if (data.inboundRecipients.includes(recipient)) {
    return {
      allowed: true,
      reason: "inbound_session",
      recipient,
      used,
      max: DM_CONFIG.MAX_OUTBOUND_PERSONS_PER_DAY,
    };
  }

  if (data.outboundRecipients.includes(recipient)) {
    return {
      allowed: true,
      reason: "already_initiated",
      recipient,
      used,
      max: DM_CONFIG.MAX_OUTBOUND_PERSONS_PER_DAY,
    };
  }

  if (used >= DM_CONFIG.MAX_OUTBOUND_PERSONS_PER_DAY) {
    return {
      allowed: false,
      reason: "limit_reached",
      recipient,
      used,
      max: DM_CONFIG.MAX_OUTBOUND_PERSONS_PER_DAY,
    };
  }

  return {
    allowed: true,
    reason: "slot_available",
    recipient,
    used,
    max: DM_CONFIG.MAX_OUTBOUND_PERSONS_PER_DAY,
  };
}

async function markInboundSession(chatId) {
  const recipient = normalizeDMRecipient(chatId);
  if (!recipient) return false;

  const data = await loadOutboundToday();
  if (data.inboundRecipients.includes(recipient)) return false;

  data.inboundRecipients.push(recipient);
  await saveOutboundToday(data);
  console.log(`↩️ DM session opened by user: ${recipient}`);
  return true;
}

/**
 * Catat user ini makan slot outbound hari ini.
 * Kalau user sudah chat duluan hari ini, jangan dihitung sebagai outbound-initiation.
 */
async function markOutboundToday(chatId) {
  const recipient = normalizeDMRecipient(chatId);
  if (!recipient) return false;

  const data = await loadOutboundToday();
  if (data.inboundRecipients.includes(recipient) || data.outboundRecipients.includes(recipient)) {
    return false;
  }

  data.outboundRecipients.push(recipient);
  await saveOutboundToday(data);
  console.log(`📋 Outbound init today: ${data.outboundRecipients.length}/${DM_CONFIG.MAX_OUTBOUND_PERSONS_PER_DAY} orang`);
  return true;
}

function createDMInitiationLimitError(decision) {
  const err = new Error(
    `Outbound initiation limit ${decision.used}/${decision.max} reached`
  );
  err.code = DM_INITIATION_LIMIT_CODE;
  err.decision = decision;
  return err;
}

function isDMInitiationLimitError(err) {
  return err?.code === DM_INITIATION_LIMIT_CODE;
}

function getOutboundTodayCount() {
  try {
    const data = require("fs").readFileSync(OUTBOUND_TODAY_FILE, "utf8");
    const parsed = sanitizeOutboundToday(JSON.parse(data));
    if (parsed.date !== getTodayDateString()) return 0;
    return parsed.outboundRecipients.length;
  } catch {
    return 0;
  }
}

// ===============================
// INCOMING AUTO-REPLY GUARD
// ===============================
const INCOMING_REPLY_CONFIG = {
  MAX_UNIQUE_USERS_PER_DAY: 30,
  USER_COOLDOWN_MS: 30 * 1000,        // 30 detik cooldown per user
  AI_START_AT_MESSAGE: 1,             // Langsung respond dari pesan pertama
};

function createIncomingReplyState() {
  return {
    date: getTodayDateString(),
    repliedUsers: [],
    users: {},
  };
}

function sanitizeIncomingReplyUser(raw) {
  return {
    messageCount: Number.isFinite(raw?.messageCount) ? raw.messageCount : 0,
    lastAutoReplyAt: Number.isFinite(raw?.lastAutoReplyAt) ? raw.lastAutoReplyAt : 0,
    lastAutoReplyType: typeof raw?.lastAutoReplyType === "string" ? raw.lastAutoReplyType : null,
    lastIncomingAt: typeof raw?.lastIncomingAt === "string" ? raw.lastIncomingAt : null,
  };
}

function sanitizeIncomingReplyState(raw) {
  const today = getTodayDateString();
  if (!raw || raw.date !== today) {
    return createIncomingReplyState();
  }

  const users = {};
  for (const [userId, value] of Object.entries(raw.users || {})) {
    const normalized = normalizeDMRecipient(userId);
    if (!normalized) continue;
    users[normalized] = sanitizeIncomingReplyUser(value);
  }

  return {
    date: today,
    repliedUsers: uniqRecipients(raw.repliedUsers),
    users,
  };
}

async function loadIncomingReplyState() {
  try {
    const data = await fs.readFile(INCOMING_REPLY_STATE_FILE, "utf8");
    return sanitizeIncomingReplyState(JSON.parse(data));
  } catch {
    return createIncomingReplyState();
  }
}

async function saveIncomingReplyState(state) {
  const sanitized = sanitizeIncomingReplyState(state);
  await fs.writeFile(INCOMING_REPLY_STATE_FILE, JSON.stringify(sanitized, null, 2));
}

async function recordIncomingAutoMessage(chatId) {
  const userId = normalizeDMRecipient(chatId);
  if (!userId) return null;

  const state = await loadIncomingReplyState();
  const user = state.users[userId] || sanitizeIncomingReplyUser();
  user.messageCount += 1;
  user.lastIncomingAt = new Date().toISOString();
  state.users[userId] = user;
  await saveIncomingReplyState(state);

  return {
    userId,
    messageCount: user.messageCount,
    hasAutoReplyToday: state.repliedUsers.includes(userId),
    lastAutoReplyAt: user.lastAutoReplyAt || 0,
  };
}

async function getIncomingAutoReplyDecision(chatId, replyType) {
  const userId = normalizeDMRecipient(chatId);
  if (!userId) {
    return { allowed: false, reason: "invalid_user" };
  }

  const state = await loadIncomingReplyState();
  const user = state.users[userId] || sanitizeIncomingReplyUser();
  const now = Date.now();
  const alreadyRepliedToday = state.repliedUsers.includes(userId);

  if (replyType === "ai" && user.messageCount < INCOMING_REPLY_CONFIG.AI_START_AT_MESSAGE) {
    return {
      allowed: false,
      reason: "wait_second_message",
      messageCount: user.messageCount,
    };
  }

  const cooldownRemaining = user.lastAutoReplyAt
    ? INCOMING_REPLY_CONFIG.USER_COOLDOWN_MS - (now - user.lastAutoReplyAt)
    : 0;
  if (cooldownRemaining > 0) {
    return {
      allowed: false,
      reason: "cooldown",
      remainingMs: cooldownRemaining,
      messageCount: user.messageCount,
    };
  }

  if (!alreadyRepliedToday && state.repliedUsers.length >= INCOMING_REPLY_CONFIG.MAX_UNIQUE_USERS_PER_DAY) {
    return {
      allowed: false,
      reason: "unique_cap_reached",
      used: state.repliedUsers.length,
      max: INCOMING_REPLY_CONFIG.MAX_UNIQUE_USERS_PER_DAY,
      messageCount: user.messageCount,
    };
  }

  return {
    allowed: true,
    reason: alreadyRepliedToday ? "existing_user" : "new_user",
    messageCount: user.messageCount,
    used: state.repliedUsers.length,
    max: INCOMING_REPLY_CONFIG.MAX_UNIQUE_USERS_PER_DAY,
  };
}

async function reserveIncomingAutoReply(chatId, replyType) {
  const userId = normalizeDMRecipient(chatId);
  if (!userId) {
    return { allowed: false, reason: "invalid_user" };
  }

  const decision = await getIncomingAutoReplyDecision(chatId, replyType);
  if (!decision.allowed) {
    return decision;
  }

  const state = await loadIncomingReplyState();
  const user = state.users[userId] || sanitizeIncomingReplyUser();
  const alreadyRepliedToday = state.repliedUsers.includes(userId);
  const now = Date.now();
  const previousLastAutoReplyAt = user.lastAutoReplyAt || 0;
  const previousLastAutoReplyType = user.lastAutoReplyType || null;

  user.lastAutoReplyAt = now;
  user.lastAutoReplyType = replyType;
  state.users[userId] = user;
  if (!alreadyRepliedToday) {
    state.repliedUsers.push(userId);
  }
  await saveIncomingReplyState(state);

  return {
    allowed: true,
    reason: alreadyRepliedToday ? "existing_user" : "new_user",
    messageCount: user.messageCount,
    used: state.repliedUsers.length,
    max: INCOMING_REPLY_CONFIG.MAX_UNIQUE_USERS_PER_DAY,
    userId,
    wasAlreadyCounted: alreadyRepliedToday,
    previousLastAutoReplyAt,
    previousLastAutoReplyType,
  };
}

async function rollbackIncomingAutoReplyReservation(decision) {
  if (!decision?.allowed || !decision.userId) return false;

  const state = await loadIncomingReplyState();
  const user = state.users[decision.userId] || sanitizeIncomingReplyUser();
  user.lastAutoReplyAt = decision.previousLastAutoReplyAt || 0;
  user.lastAutoReplyType = decision.previousLastAutoReplyType || null;
  state.users[decision.userId] = user;

  if (!decision.wasAlreadyCounted) {
    state.repliedUsers = state.repliedUsers.filter((id) => id !== decision.userId);
  }

  await saveIncomingReplyState(state);
  return true;
}

function getIncomingReplySkipReason(decision) {
  switch (decision?.reason) {
    case "wait_second_message":
      return `tunggu pesan ke-${INCOMING_REPLY_CONFIG.AI_START_AT_MESSAGE} (sekarang ${decision.messageCount || 0})`;
    case "cooldown":
      return `cooldown ${Math.ceil((decision.remainingMs || 0) / 1000)}s`;
    case "unique_cap_reached":
      return `cap user unik ${decision.used}/${decision.max} hari ini`;
    default:
      return decision?.reason || "blocked";
  }
}

async function scheduleIncomingAutoReply({
  chatId,
  replyType,
  replyText,
  quotedMsg = null,
  minDelayMs = 3000,
  maxDelayMs = 10000,
}) {
  const decision = await reserveIncomingAutoReply(chatId, replyType);
  if (!decision.allowed) {
    console.log(`⏭️ Incoming ${replyType} skipped for ${chatId}: ${getIncomingReplySkipReason(decision)}`);
    return { queued: false, reason: decision.reason, decision };
  }

  const delayMs = maxDelayMs <= minDelayMs
    ? minDelayMs
    : Math.floor(minDelayMs + Math.random() * (maxDelayMs - minDelayMs));

  setTimeout(async () => {
    try {
      await safeSendMessage(chatId, replyText, {
        type: "dm",
        mode: "command",
        quoted: quotedMsg,
      });
    } catch (err) {
      console.error(`❌ Incoming ${replyType} send error:`, err.message);
    }
  }, delayMs);

  return { queued: true, decision, delayMs };
}

// ===============================
// SAFE MESSAGE SENDER
// ===============================
function isConnectionClosedError(err) {
  const message = (err?.message || "").toLowerCase();
  const statusCode = err?.output?.statusCode || err?.statusCode || err?.data?.statusCode;
  return (
    message.includes("connection closed") ||
    message.includes("precondition required") ||
    statusCode === 428
  );
}

async function safeSendMessage(chatId, content, options = {}) {
  if (!clientReady || !sock) {
    return Promise.reject(new Error("Client not ready"));
  }

  // Block DMs when restriction detected (groups still allowed)
  const isDM = !chatId.endsWith("@g.us");
  if (isDM && isDMPaused() && options.mode !== "command") {
    return Promise.reject(new Error("DM paused — restriction detected"));
  }

  return new Promise((resolve, reject) => {
    messageQueue.push({
      chatId,
      content,
      options,
      resolve,
      reject,
      type: options.type || "general",
      mode: options.mode || "system",
      skipQuota: !!options.skipQuota,
      requiresInitiationSlot: !!options.requiresInitiationSlot,
      quoted: options.quoted || null,
      attempts: 0,
      addedAt: Date.now(),
    });

    processMessageQueue();
  });
}

async function processMessageQueue() {
  if (isProcessingQueue || !clientReady || messageQueue.length === 0) {
    return;
  }

  isProcessingQueue = true;

  while (messageQueue.length > 0) {
    if (!clientReady || !sock || connectionState !== "open") {
      break;
    }

    const item = messageQueue.shift();
    const now = Date.now();

    const minDelay = MESSAGE_CONFIG.MIN_MESSAGE_DELAY;
    const maxDelay = MESSAGE_CONFIG.MAX_MESSAGE_DELAY;
    const timeSinceLastMessage = now - lastMessageTime;

    if (timeSinceLastMessage < minDelay) {
      const waitTime = minDelay - timeSinceLastMessage;
      console.log(
        `⏳ Anti-spam delay: ${Math.round(waitTime / 1000)}s before next message`
      );
      await delay(waitTime);
      if (!clientReady || connectionState !== "open") {
        messageQueue.unshift(item);
        break;
      }
    }

    // Channel separation: extra delay saat switch grup <-> DM (skip untuk command responses)
    const currentChannel = item.chatId.endsWith("@g.us") ? "group" : "dm";
    if (
      lastMessageChannel &&
      lastMessageChannel !== currentChannel &&
      item.mode !== "command"
    ) {
      const switchDelay = getRandomDelay(
        MESSAGE_CONFIG.CHANNEL_SWITCH_MIN_DELAY,
        MESSAGE_CONFIG.CHANNEL_SWITCH_MAX_DELAY
      );
      console.log(
        `🔀 Channel switch (${lastMessageChannel} → ${currentChannel}): extra delay ${Math.round(switchDelay / 1000)}s`
      );
      await delay(switchDelay);
      if (!clientReady || connectionState !== "open") {
        messageQueue.unshift(item);
        break;
      }
    }

    // Allow commands anytime, only restrict scheduled messages
    if (!isWorkingHours() && item.mode === "scheduled") {
      const hour = nowWIB().getHours();
      console.log(
        `⏰ Outside working hours (${hour}:00). Skipping scheduled message.`
      );
      item.reject(new Error("Outside working hours"));
      continue;
    }

    let initiationDecision = null;
    if (item.requiresInitiationSlot) {
      initiationDecision = await getDMInitiationDecision(item.chatId);
      if (!initiationDecision.allowed) {
        console.log(
          `🛑 Outbound init limit reached: ${initiationDecision.used}/${initiationDecision.max} orang hari ini`
        );
        item.reject(createDMInitiationLimitError(initiationDecision));
        continue;
      }
    }

    const shouldSkipQuota = item.skipQuota || item.mode === "command" || item.mode === "system";
    if (!shouldSkipQuota) {
      const canSend = await canSendMessage(item.type);
      if (!canSend) {
        console.log(`🚫 Daily quota reached for ${item.type}. Message skipped.`);
        item.reject(new Error("Gua lagi cape bang coba lagi besok ya"));
        continue;
      }
    }

    try {
      console.log(`💬 Sending ${item.type} message...`);

      // AntiBan: beforeSend check (warm-up limit, risk, jitter delay)
      // Mode "system" dan "command" bypass AntiBan (event reminder, user commands)
      const bypassAntiBan = item.mode === "system" || item.mode === "command";
      const abDecision = bypassAntiBan
        ? { allowed: true, delayMs: 0 }
        : await antiban.beforeSend(item.chatId, item.content, {
            mode: item.mode,
            isNewChat: !antiban.state.recentRecipients.includes(item.chatId),
          });
      if (!abDecision.allowed) {
        console.log(`🛡️ AntiBan blocked: ${abDecision.reason}`);
        item.reject(new Error(`AntiBan: ${abDecision.reason}`));
        continue;
      }
      if (abDecision.delayMs > 0) {
        console.log(`🛡️ AntiBan jitter: +${Math.round(abDecision.delayMs / 1000)}s`);
        await delay(abDecision.delayMs);
        if (!clientReady || connectionState !== "open") {
          messageQueue.unshift(item);
          break;
        }
      }

      if (item.mode === "interactive" || item.mode === "automated") {
        const typingDelay = MESSAGE_CONFIG.TYPING_DURATION;
        console.log(`⌨️ Simulating typing for ${typingDelay / 1000}s...`);

        await sock.presenceSubscribe(item.chatId);
        await sock.sendPresenceUpdate("composing", item.chatId);
        await delay(typingDelay);
        await sock.sendPresenceUpdate("paused", item.chatId);
        if (!clientReady || connectionState !== "open") {
          messageQueue.unshift(item);
          break;
        }
      }

      // Send message
      if (!clientReady || connectionState !== "open") {
        messageQueue.unshift(item);
        break;
      }
      // Media (mis. kartu iuran): content sudah berupa payload Baileys utuh
      const isMedia = item.content !== null && typeof item.content === "object";
      // AntiBan: vary content to make each message unique
      const variedContent =
        !isMedia && item.mode !== "command" ? varyContent(item.content) : item.content;
      const msgPayload = isMedia ? item.content : { text: variedContent };
      const sendOpts = item.quoted ? { quoted: item.quoted } : undefined;
      await sock.sendMessage(item.chatId, msgPayload, sendOpts);
      if (!shouldSkipQuota) {
        await incrementMessageStats(item.type);
      }

      if (item.requiresInitiationSlot && initiationDecision?.reason !== "inbound_session") {
        try {
          await markOutboundToday(item.chatId);
        } catch (markErr) {
          console.error("⚠️ Failed to persist outbound DM state:", markErr.message);
        }
      }

      // AntiBan: track success
      antiban.afterSend(item.chatId, item.content);

      lastMessageTime = Date.now();
      lastMessageChannel = currentChannel;

      if (item.mode === "interactive" || item.mode === "automated") {
        const extraDelay = getRandomDelay(minDelay, maxDelay);
        console.log(
          `⏱️ Extra delay: ${Math.round(extraDelay / 1000)}s`
        );
        await delay(extraDelay);
      }

      // Track DM success for restriction detection
      if (item.type === "dm") recordDMSuccess();

      item.resolve();
    } catch (err) {
      console.error("❌ Failed to send message:", err.message);

      // AntiBan: track failure
      antiban.afterFail(item.chatId, err.message);

      // Track DM failure for restriction detection
      if (item.type === "dm") {
        await recordDMFailure(item.chatId, err.message);
      }

      if (isConnectionClosedError(err)) {
        item.attempts = (item.attempts || 0) + 1;
        if (item.attempts <= 3) {
          console.log(`🔁 Connection not ready; requeueing message (${item.attempts}/3)`);
          messageQueue.unshift(item);
        } else {
          console.log("⛔ Dropping message after 3 retries");
          item.reject(err);
        }
        isProcessingQueue = false;
        return;
      }

      item.reject(err);
    }
  }

  isProcessingQueue = false;
}

// ===============================
// DM QUEUE
// ===============================
async function loadQueue() {
  try {
    const data = await fs.readFile(QUEUE_FILE, "utf8");
    return JSON.parse(data);
  } catch {
    return { items: [], meta: null, createdAt: null };
  }
}

async function saveQueue(queue) {
  await fs.writeFile(QUEUE_FILE, JSON.stringify(queue, null, 2));
}

async function canNotifyLimit(userId) {
  try {
    const data = await fs.readFile(DAILY_NOTICE_FILE, "utf8");
    const notice = JSON.parse(data);
    const today = getTodayDateString();

    if (notice.date !== today) {
      await fs.writeFile(
        DAILY_NOTICE_FILE,
        JSON.stringify({ date: today, users: [userId] }, null, 2)
      );
      return true;
    }

    if (notice.users.includes(userId)) {
      return false;
    }

    notice.users.push(userId);
    await fs.writeFile(DAILY_NOTICE_FILE, JSON.stringify(notice, null, 2));
    return true;
  } catch {
    await fs.writeFile(
      DAILY_NOTICE_FILE,
      JSON.stringify({ date: getTodayDateString(), users: [userId] }, null, 2)
    );
    return true;
  }
}

// ===============================
// QUEUE MANAGEMENT
// ===============================
const DM_RETRY_DAYS = 7; // Minimal 7 hari sebelum DM ulang
const DM_MAX_PER_MONTH = 2; // Maksimal 2x DM per orang per bulan

function daysSinceLastDM(sentAt) {
  if (!sentAt) return Infinity;
  const lastDM = new Date(sentAt);
  const now = new Date();
  const diffMs = now - lastDM;
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

async function addToQueue(targets, meta) {
  const queue = await loadQueue();
  const isSameMonth = queue.meta && queue.meta.bulan === meta.bulan;

  // Simpan history DM (sukses) untuk tracking
  const historyMap = {};
  // Track jumlah DM per orang bulan ini
  const dmCountMap = {};
  if (isSameMonth) {
    queue.items.forEach(item => {
      if (item.status === "sukses") {
        historyMap[item.nomorWa] = item;
        dmCountMap[item.nomorWa] = (dmCountMap[item.nomorWa] || 0) + (item.dmCount || 1);
      }
    });
    console.log(`📊 Found ${Object.keys(historyMap).length} users with DM history this month`);
  } else {
    console.log(`🔄 New month detected: ${meta.bulan} (previous: ${queue.meta?.bulan || 'N/A'})`);
  }

  // Buat queue baru berdasarkan Sheet (yang masih belum bayar)
  const duplicates = {};
  const newItems = [];
  const historyToKeep = [];
  let skippedRecent = 0;
  let retriedAfter7Days = 0;

  for (const t of targets) {
    if (!t.nomorWa) continue;

    const cleanNomor = t.nomorWa.toString().replace(/[\s\-\+]/g, "");

    // Skip duplikat
    if (duplicates[cleanNomor]) {
      console.warn(`⚠️ DUPLIKASI: ${t.nama} (${cleanNomor}) - sudah ada di ${duplicates[cleanNomor]}`);
      continue;
    }
    duplicates[cleanNomor] = t.nama;

    // Cek history DM
    const prevDM = historyMap[cleanNomor];
    const monthlyCount = dmCountMap[cleanNomor] || 0;

    if (prevDM) {
      // Cek limit bulanan dulu: max 2x DM per orang per bulan
      if (monthlyCount >= DM_MAX_PER_MONTH) {
        console.log(`🚫 ${t.nama} sudah di-DM ${monthlyCount}x bulan ini (max ${DM_MAX_PER_MONTH}), skip`);
        historyToKeep.push(prevDM);
        skippedRecent++;
        continue;
      }

      const daysSince = daysSinceLastDM(prevDM.sentAt);

      if (daysSince < DM_RETRY_DAYS) {
        // Belum 7 hari, skip tapi simpan history
        console.log(`⏭️ ${t.nama} di-DM ${daysSince} hari lalu, tunggu ${DM_RETRY_DAYS - daysSince} hari lagi`);
        historyToKeep.push(prevDM);
        skippedRecent++;
        continue;
      } else {
        // Sudah > 7 hari, DM ulang!
        console.log(`🔄 ${t.nama} sudah ${daysSince} hari sejak DM terakhir, DM ulang! (${monthlyCount + 1}/${DM_MAX_PER_MONTH} bulan ini)`);
        retriedAfter7Days++;
      }
    }

    newItems.push({
      ...t,
      nomorWa: cleanNomor,
      status: "pending",
      attempts: 0,
      addedAt: new Date().toISOString(),
      dmCount: prevDM ? monthlyCount + 1 : 1, // Track jumlah DM bulan ini
      // Simpan info retry jika ada
      ...(prevDM ? { previousDM: prevDM.sentAt, retryCount: (prevDM.retryCount || 0) + 1 } : {}),
    });
  }

  // Gabung: pending baru + history yang belum 7 hari (untuk tracking)
  queue.items = [...newItems, ...historyToKeep];
  queue.meta = meta;
  queue.createdAt = new Date().toISOString();

  await saveQueue(queue);

  console.log(`✅ Queue refreshed: ${newItems.length} pending (${retriedAfter7Days} retry) | ${skippedRecent} recent (<${DM_RETRY_DAYS} days) | ${Object.keys(duplicates).length} total unpaid`);
}

// ===============================
// REFRESH DM QUEUE (DAILY)
// ===============================
async function refreshDMQueue() {
  try {
    console.log("📋 Refreshing DM queue from Google Sheets...");

    const config = await getConfig();
    if (!config.bot_active) {
      console.log("ℹ️ Bot not active in config, skipping refresh");
      return;
    }

    const report = await generateReport(config);

    // Ambil yang belum bayar dan punya nomor WA
    const allUnpaid = report.belum.filter((o) => o.nomorWa);

    // Filter out dormant members (3+ bulan ga bayar) kecuali yang sudah bales sapa dormant
    let dormantSet = new Set();
    try {
      const dormantList = await getDormantMembers(3);
      dormantSet = new Set(dormantList.map(d => d.nomorWa.toString().replace(/[\s\-\+]/g, "")));
    } catch (err) {
      console.error("⚠️ Gagal fetch dormant members, skip filter dormant:", err.message);
    }

    const targets = allUnpaid.filter((o) => {
      const cleanNomor = o.nomorWa.toString().replace(/[\s\-\+]/g, "");
      // Skip banned users
      const jid = `${cleanNomor}@s.whatsapp.net`;
      if (isBanned(jid)) {
        console.log(`⛔ ${o.nama} di-ban, skip DM queue`);
        return false;
      }
      if (dormantSet.has(cleanNomor)) {
        // Dormant member — hanya masuk queue kalau sudah bales sapa dormant (shouldTagih)
        if (dormantGreeting.shouldBeTagihed(cleanNomor)) {
          console.log(`🏷️ ${o.nama} dormant tapi sudah bales sapa, masuk DM queue`);
          dormantGreeting.clearTagihFlag(cleanNomor);
          return true;
        }
        console.log(`😴 ${o.nama} dormant 3+ bulan, skip DM queue (tunggu sapa dormant)`);
        return false;
      }
      return true;
    });

    if (!targets.length) {
      console.log("🎉 Semua sudah bayar atau dormant! Mengosongkan queue.");
      await saveQueue({ items: [], meta: report.meta, createdAt: new Date().toISOString() });
      return;
    }

    await addToQueue(targets, report.meta);
    console.log(`📋 Queue di-refresh: ${targets.length} orang belum bayar`);
  } catch (err) {
    console.error("❌ Error refreshing DM queue:", err);
  }
}

async function getNextPending(limit = null) {
  const queue = await loadQueue();
  const pending = queue.items.filter((i) => i.status === "pending");
  if (limit == null) return pending;
  return pending.slice(0, limit);
}

async function markAsProcessed(nomorWa, status, error = null) {
  const queue = await loadQueue();
  const item = queue.items.find((i) => i.nomorWa === nomorWa);

  if (item) {
    item.status = status;
    item.processedAt = new Date().toISOString();
    if (error) item.error = error;
    if (status === "sukses") item.sentAt = new Date().toISOString();
    await saveQueue(queue);
  }
}

async function getQueueStats() {
  const queue = await loadQueue();
  if (!queue.items.length) return null;

  return {
    total: queue.items.length,
    pending: queue.items.filter((i) => i.status === "pending").length,
    sukses: queue.items.filter((i) => i.status === "sukses").length,
    gagal: queue.items.filter((i) => i.status === "gagal").length,
    meta: queue.meta,
    createdAt: queue.createdAt,
  };
}

// ===============================
// MESSAGE VARIATIONS (WITH PAYMENT LINK)
// ===============================
function getVariedMessage(nama, bulan, nomorWa) {
  // Use smart engagement version with payment link
  return getVariedMessageWithPaymentLink(nama, bulan, nomorWa);
}

// ===============================
// DM SENDER WITH RETRY
// ===============================
async function sendDMWithRetry(orang, bulan, retryCount = 0, aiTemplate = null) {
  if (!orang?.nomorWa) {
    console.error("❌ Nomor WA tidak ada:", orang);
    return {
      status: "gagal",
      nama: orang?.nama || "Unknown",
      error: "Nomor WA tidak ada",
    };
  }

  const cleanNomor = orang.nomorWa.toString().replace(/[\s\-\+]/g, "");

  if (!/^\d{10,15}$/.test(cleanNomor)) {
    console.error(
      `❌ Format nomor tidak valid: ${orang.nomorWa} (cleaned: ${cleanNomor})`
    );
    await markAsProcessed(orang.nomorWa, "gagal", "Format nomor tidak valid");
    return {
      status: "gagal",
      nama: orang.nama,
      error: "Format nomor tidak valid",
    };
  }

  console.log(`📬 Kirim DM langsung: ${orang.nama} (${cleanNomor})`);

  try {
    const jid = `${cleanNomor}@s.whatsapp.net`;
    // Use AI template if available, fallback to static template
    const nick = getNickname(orang.nama);
    const text = orang.customMessage || (aiTemplate
      ? aiTemplate
        .replace(/\{nama\}/g, nick)
        .replace(/\{jumlah\}/g, "Rp 25.000")
        .replace(/\{bulan\}/g, bulan)
      : getVariedMessage(orang.nama, bulan, cleanNomor));
    await safeSendMessage(jid, text, {
      type: "dm",
      mode: "automated",
      requiresInitiationSlot: true,
    });
    await incrementDMCount();
    await markAsProcessed(orang.nomorWa, "sukses");

    console.log(`✅ DM terkirim: ${orang.nama}`);
    return { status: "sukses", nama: orang.nama };
  } catch (err) {
    if (isDMInitiationLimitError(err)) {
      console.log(
        `🛑 Outbound init limit reached sebelum DM ke ${orang.nama} (${cleanNomor})`
      );
      return { status: "limit_reached", nama: orang.nama, error: err.message };
    }

    console.error(
      `❌ Gagal kirim DM: ${orang.nama} (${cleanNomor}) - ${err.message}`
    );

    if (retryCount < DM_CONFIG.MAX_RETRIES) {
      console.log(
        `🔄 Retry ${retryCount + 1}/${DM_CONFIG.MAX_RETRIES} untuk ${orang.nama}`
      );
      await delay(DM_CONFIG.RETRY_DELAY);
      return sendDMWithRetry(orang, bulan, retryCount + 1, aiTemplate);
    }

    await markAsProcessed(orang.nomorWa, "gagal", err.message);
    return { status: "gagal", nama: orang.nama, error: err.message };
  }
}

// ===============================
// PROCESS DM QUEUE
// ===============================
async function processDMQueue() {
  if (isSendingDM) return;
  if (isDMPaused()) {
    console.log("🛑 DM paused (restriction detected), skip processDMQueue");
    return;
  }
  isSendingDM = true;

  try {
    if (!isWorkingHours()) {
      console.log("🌙 Diluar jam kerja");
      return;
    }

    const pending = await getNextPending();

    if (!pending.length) {
      console.log("✅ Tidak ada pending DM");
      return;
    }

    const queue = await loadQueue();
    const bulan = queue.meta?.bulan || "ini";

    // Static template (hemat token AI)
    const aiTemplate = null;

    console.log(`\n🚀 Kirim ${pending.length} DM (static template)\n`);

    let sentCount = 0;
    let handledCount = 0;
    let batchCount = 0;

    for (let i = 0; i < pending.length; i++) {
      if (!isWorkingHours()) break;

      const result = await sendDMWithRetry(pending[i], bulan, 0, aiTemplate);
      if (result.status === "limit_reached") {
        console.log(`🛑 Outbound limit ${DM_CONFIG.MAX_OUTBOUND_PERSONS_PER_DAY} orang/hari tercapai, stop DM queue`);
        break;
      }

      handledCount++;
      if (result.status === "sukses") {
        sentCount++;
      }

      if (handledCount % DM_CONFIG.BATCH_SIZE === 0 && i < pending.length - 1) {
        batchCount++;
        console.log(
          `\n🛑 Batch ${batchCount} selesai - Istirahat ${DM_CONFIG.BATCH_BREAK / 60000
          }m\n`
        );
        await delay(DM_CONFIG.BATCH_BREAK);
      } else if (i < pending.length - 1) {
        const delayTime = getRandomDelay(
          DM_CONFIG.MIN_DELAY,
          DM_CONFIG.MAX_DELAY
        );
        console.log(`⏸️ Delay ${Math.floor(delayTime / 60000)}m`);
        await delay(delayTime);
      }
    }

    console.log(`\n✅ Selesai ${sentCount} DM\n`);
  } catch (err) {
    console.error("❌ Error process queue:", err);
  } finally {
    isSendingDM = false;
  }
}

// ===============================
// PROCESS DORMANT GREETING QUEUE (persistent, tahan restart)
// ===============================
let isDormantProcessing = false;

async function processDormantQueue() {
  if (isDormantProcessing) return;
  if (!dormantGreeting.hasQueuePending()) return;

  isDormantProcessing = true;
  console.log("👋 Dormant queue: mulai proses...");

  try {
    while (true) {
      const item = dormantGreeting.getNextPending();
      if (!item) break;

      if (!isWorkingHours()) {
        console.log("🌙 Dormant queue: diluar jam kerja, lanjut nanti");
        break;
      }

      try {
        const jid = `${item.nomorWa}@s.whatsapp.net`;
        // Skip banned users
        if (isBanned(jid)) {
          console.log(`⛔ Dormant queue: ${item.nama} di-ban, skip`);
          dormantGreeting.markQueueItem(item.nomorWa, "failed");
          continue;
        }
        await safeSendMessage(jid, item.greeting, {
          type: "dm",
          mode: "automated",
          requiresInitiationSlot: true,
        });
        dormantGreeting.markQueueItem(item.nomorWa, "sent");
        console.log(`👋 Dormant queue: sapa ${item.nama} ✅`);
      } catch (err) {
        if (isDMInitiationLimitError(err)) {
          console.log(`🛑 Outbound limit ${DM_CONFIG.MAX_OUTBOUND_PERSONS_PER_DAY} orang/hari tercapai, stop dormant queue`);
          break;
        }
        console.error(`❌ Dormant queue: gagal sapa ${item.nama}:`, err.message);
        dormantGreeting.markQueueItem(item.nomorWa, "failed");
      }

      // Delay 5-10 menit antar sapaan
      if (dormantGreeting.hasQueuePending()) {
        const sapDelay = DM_CONFIG.MIN_DELAY + Math.random() * (DM_CONFIG.MAX_DELAY - DM_CONFIG.MIN_DELAY);
        console.log(`⏸️ Dormant queue: delay ${Math.floor(sapDelay / 60000)}m`);
        await delay(sapDelay);
      }
    }

    // Cek apakah selesai
    if (!dormantGreeting.hasQueuePending()) {
      const qs = dormantGreeting.getQueueStats();
      console.log(`✅ Dormant queue selesai! Terkirim: ${qs.sent}, Gagal: ${qs.failed}`);
      dormantGreeting.clearQueue();
    }
  } catch (err) {
    console.error("❌ Dormant queue error:", err.message);
  } finally {
    isDormantProcessing = false;
  }
}

// ===============================
// MONTHLY REPORT GENERATOR
// ===============================
async function trySendMonthlyReport() {
  try {
    const config = await getConfig();
    if (!config.bot_active) {
      console.log("ℹ️ Bot not active in config");
      return;
    }

    const guard = canSendReport();
    if (!guard.allowed) {
      console.log(`⏭️ Skip report: ${guard.reason}`);
      // Tetap refresh queue meski skip report
      await refreshDMQueue();
      return;
    }

    console.log("📊 Generating monthly report...");
    const report = await generateReport(config);

    // Send report to group
    await safeSendMessage(GROUP_ID, report.text, {
      type: "group",
      mode: "system",
    });

    console.log("✅ Laporan terkirim ke grup");

    // SELALU refresh queue setelah report (semua fase)
    const targets = report.belum.filter((o) => o.nomorWa);
    if (!targets.length) {
      console.log("🎉 Semua sudah bayar! Mengosongkan queue.");
      await saveQueue({ items: [], meta: report.meta, createdAt: new Date().toISOString() });
      return;
    }

    await addToQueue(targets, report.meta);
    console.log(`📋 Queue updated: ${targets.length} orang belum bayar`);

    // NOTE: processDMQueue() dipanggil oleh cron utama, bukan di sini
  } catch (err) {
    console.error("❌ Error laporan:", err);
  }
}

// ===============================
// THANK YOU QUEUE ORCHESTRATORS
// ===============================
async function detectAndQueueThankYous() {
  try {
    console.log("🔍 Detecting new payers for thank you...");
    const allMembers = await getAllMembersStatus(true);
    const payers = detectNewPayers(allMembers);
    console.log(`📊 Found ${payers.length} payers total`);
    const queued = await queueThankYouMessages(payers);
    console.log(`✅ Thank you detection done: ${queued} new items queued`);
  } catch (err) {
    console.error("❌ Error detecting new payers:", err);
  }
}

async function processThankYouQueue() {
  try {
    console.log("📤 Processing thank you queue...");

    const queue = await loadThankQueue();
    const dueItems = getThankYouDueToday(queue);

    if (!dueItems.length) {
      console.log("✅ No thank you DMs due today");
      return;
    }

    console.log(`📋 ${dueItems.length} thank you DMs due today`);

    let sentCount = 0;

    for (let i = 0; i < dueItems.length; i++) {
      const item = dueItems[i];

      const result = await sendThankYou(item, safeSendMessage, queue.month || "");
      if (result.limitReached) {
        console.log(`🛑 Outbound limit ${DM_CONFIG.MAX_OUTBOUND_PERSONS_PER_DAY} orang/hari tercapai, stop thank you queue`);
        break;
      }

      await markThankYouSent(
        item.nomorWa,
        result.success,
        result.success ? null : (result.error || "handoff failed")
      );

      if (result.success) {
        sentCount++;
      }

      // Anti-ban delays
      if (i < dueItems.length - 1) {
        if (sentCount > 0 && sentCount % DM_CONFIG.BATCH_SIZE === 0) {
          console.log(`🛑 Thank you batch break: ${DM_CONFIG.BATCH_BREAK / 60000}m`);
          await delay(DM_CONFIG.BATCH_BREAK);
        } else {
          const delayTime = getRandomDelay(DM_CONFIG.MIN_DELAY, DM_CONFIG.MAX_DELAY);
          console.log(`⏸️ Thank you delay: ${Math.floor(delayTime / 60000)}m`);
          await delay(delayTime);
        }
      }
    }

    console.log(`✅ Thank you queue done: ${sentCount} sent`);
  } catch (err) {
    console.error("❌ Error processing thank you queue:", err);
  }
}

// ===============================
// AI RESPONSE - INDEPENDENT PER-USER TIMER
// ===============================

const aiRescheduleCount = new Map(); // itemId -> reschedule count
const AI_MAX_RESCHEDULES = 5; // Max 5 reschedules before giving up

function scheduleAIItem(itemId, userId, aiResponse, overrideDelayMs = null, quotedMsg = null) {
  if (scheduledAITimers.has(itemId)) return; // sudah punya timer
  scheduledAITimers.add(itemId);

  const delayMs = overrideDelayMs != null
    ? overrideDelayMs
    : getRandomDelay(AI_QUEUE_CONFIG.MIN_DELAY_AI_RESPONSE, AI_QUEUE_CONFIG.MAX_DELAY_AI_RESPONSE);
  const mins = Math.floor(delayMs / 60000);
  const secs = Math.floor((delayMs % 60000) / 1000);
  console.log(`🤖 AI dijadwalkan: ${userId} dalam ${mins}m${secs}s`);

  // Simpan waktu kirim yang dijadwalkan agar dashboard bisa tampilkan countdown akurat
  const scheduledSendAt = new Date(Date.now() + delayMs).toISOString();
  setScheduledSendAt(itemId, scheduledSendAt).catch(() => {});

  setTimeout(async () => {
    try {
      // Verifikasi item masih pending (bisa sudah di-drop jika user kirim pesan baru)
      const pendingItems = await getAIPending(100);
      if (!pendingItems.find((i) => i.id === itemId)) {
        console.log(`⏭️ AI timer: ${itemId} sudah tidak pending, skip`);
        scheduledAITimers.delete(itemId);
        aiRescheduleCount.delete(itemId);
        return;
      }

      // Kondisi sementara: reschedule, tapi dengan batas max agar ga infinite loop
      if (isDMPaused() || antiban.isPaused()) {
        const count = (aiRescheduleCount.get(itemId) || 0) + 1;
        aiRescheduleCount.set(itemId, count);

        if (count >= AI_MAX_RESCHEDULES) {
          const reason = isDMPaused() ? "DM paused" : "AntiBan paused";
          console.log(`🛑 AI timer: ${reason}, max reschedules (${AI_MAX_RESCHEDULES}) reached for ${userId} — marking failed`);
          await markAIProcessed(itemId, false, `${reason}: exceeded max reschedules`);
          scheduledAITimers.delete(itemId);
          aiRescheduleCount.delete(itemId);
          return;
        }

        const reason = isDMPaused() ? "DM paused" : "AntiBan paused";
        console.log(`🛑 AI timer: ${reason}, reschedule ${userId} (${count}/${AI_MAX_RESCHEDULES})`);
        scheduledAITimers.delete(itemId);
        scheduleAIItem(itemId, userId, aiResponse, null, quotedMsg);
        return;
      }

      if (!(await canSendMoreAIDM())) {
        console.log(`📊 AI timer: quota AI habis hari ini, skip ${userId}`);
        scheduledAITimers.delete(itemId);
        return; // Quota AI habis hari ini — biarkan, besok reset
      }

      // Jika DM sedang jalan, tunggu 30-60 detik saja lalu tetap kirim
      if (isSendingDM) {
        const extra = getRandomDelay(30_000, 60_000);
        console.log(`⏭️ AI timer: DM running, extra ${Math.floor(extra / 1000)}s untuk ${userId}`);
        await delay(extra);
      }

      // Mark processed BEFORE sending to prevent race with catchUpAIQueue cron
      // This ensures the 3-minute cron won't re-schedule this item while we're sending
      await markAIProcessed(itemId, true);
      try {
        await safeSendMessage(userId, aiResponse, { type: "dm", mode: "automated", quoted: quotedMsg });
        await incrementAIDMCount();
        console.log(`✅ AI terkirim: ${userId}`);
      } catch (sendErr) {
        // Send failed after marking processed — mark as failed so it can be retried
        console.error(`❌ AI send failed after marking processed: ${sendErr.message}`);
        await markAIProcessed(itemId, false, sendErr.message);
      }
      aiRescheduleCount.delete(itemId);
    } catch (err) {
      console.error(`❌ AI timer error: ${err.message}`);
      await markAIProcessed(itemId, false, err.message);
      aiRescheduleCount.delete(itemId);
    }
  }, delayMs);
}

// Catch-up: jadwalkan timer untuk item pending yang belum punya timer (setelah restart)
async function catchUpAIQueue() {
  if (isDMPaused() || antiban.isPaused()) return;
  await cleanupExpiredAIItems();

  // blocked list must match same rules used elsewhere
  const NO_AI_USERS = new Set([
    ""
  ]);
  function isUserBlockedForAI(id) {
    if (!id) return false;
    const clean = String(id).replace(/@.*$/, "");
    return NO_AI_USERS.has(clean) || NO_AI_USERS.has(id);
  }

  // 1. Item pending biasa
  const pending = await getAIPending(50);
  let scheduled = 0;
  for (const item of pending) {
    if (isUserBlockedForAI(item.userId)) {
      console.log(`🤖 Removing queued AI for blocked user ${item.userId} (id=${item.id})`);
      await markAIProcessed(item.id, false, "blocked_user");
      continue;
    }
    if (!scheduledAITimers.has(item.id)) {
      // Kalau item sudah nunggu > 2 menit (misal timer hilang karena restart),
      // kirim dengan delay pendek 10-30 detik saja, jangan delay penuh lagi
      const ageMs = Date.now() - new Date(item.createdAt).getTime();
      const shortDelay = ageMs > 2 * 60_000 ? getRandomDelay(10_000, 30_000) : null;
      scheduleAIItem(item.id, item.userId, item.aiResponse, shortDelay);
      scheduled++;
    }
  }

  // 2. Item failed karena koneksi → reset ke pending lalu jadwalkan ulang (max 1x retry)
  const retryable = await getAIRetryable(20);
  let retried = 0;
  for (const item of retryable) {
    if (isUserBlockedForAI(item.userId)) {
      console.log(`🤖 Dropping retryable AI for blocked user ${item.userId} (id=${item.id})`);
      await markAIProcessed(item.id, false, "blocked_user");
      continue;
    }
    if (!scheduledAITimers.has(item.id)) {
      await resetAIItemForRetry(item.id);
      // Retry items sudah nunggu lama, pakai delay pendek
      const ageMs = Date.now() - new Date(item.createdAt).getTime();
      const shortDelay = ageMs > 2 * 60_000 ? getRandomDelay(10_000, 30_000) : null;
      scheduleAIItem(item.id, item.userId, item.aiResponse, shortDelay);
      retried++;
    }
  }

  if (scheduled > 0 || retried > 0) {
    console.log(`🔄 AI catch-up: ${scheduled} pending dijadwalkan, ${retried} failed di-retry`);
  }
}

// ===============================
// SCHEDULED TASKS (CRON)
// ===============================

// ===============================
// DAILY DM SYSTEM - 8 AM Start
// ===============================
// Setiap hari jam 8 pagi: refresh queue + mulai DM
// Hari report (3, 14, 27): kirim report dulu baru DM
cron.schedule(
  "0 8 * * *",
  async () => {
    if (!clientReady) return;

    const day = new Date().getDate();
    console.log(`⏰ Cron 8 AM: Day ${day}`);

    // ── Iuran reguler ───────────────────────────────────────────────────────
    const isReportDay = [3, 14, 27].includes(day);
    console.log(`📋 Report day: ${isReportDay}`);

    if (isReportDay) {
      console.log("📊 Report day - sending report first...");
      await trySendMonthlyReport();

      // Hall of Fame on 27th
      if (day === 27) {
        try {
          console.log("🏆 Generating Hall of Fame...");
          await delay(5 * 60 * 1000);

          const { google } = require("googleapis");
          const auth = new google.auth.GoogleAuth({
            keyFile: path.join(__dirname, "credentials.json"),
            scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
          });
          const client = await auth.getClient();
          const sheets = google.sheets({ version: "v4", auth: client });
          const SPREADSHEET_ID = "1pThkIFIaR920okUQnlDkYT0nvWNxa80UlCJx9pIztR0";

          const hallOfFame = await generateHallOfFameFromEngagement(sheets, SPREADSHEET_ID);
          await safeSendMessage(GROUP_ID, hallOfFame, { type: "group", mode: "scheduled" });
          console.log("✅ Hall of Fame sent");
        } catch (err) {
          console.error("❌ Error sending Hall of Fame:", err);
        }
      }
    } else {
      console.log("📋 Non-report day - refreshing DM queue...");
      await refreshDMQueue();
    }

    console.log("🚀 Starting DM queue processing...");
    await processDMQueue();

    console.log("🙏 Detecting new payers for thank you...");
    await detectAndQueueThankYous();
  },
  { timezone: "Asia/Jakarta" }
);

// Setiap jam dari 09:00 - 21:00: lanjutkan proses DM
cron.schedule(
  "0 9-21 * * *",
  async () => {
    if (!clientReady) return;
    const hour = nowWIB().getHours();
    console.log(`⏰ Cron ${hour}:00 WIB - Hourly DM check...`);

    await processDMQueue();
  },
  { timezone: "Asia/Jakarta" }
);

// Thank you queue processing - Pass 1 (14:00) and Pass 2 (16:00)
cron.schedule(
  "0 14 * * *",
  async () => {
    if (!clientReady) return;
    console.log("⏰ Cron 14:00 - Thank you queue pass 1...");
    await processThankYouQueue();
  },
  { timezone: "Asia/Jakarta" }
);

cron.schedule(
  "0 16 * * *",
  async () => {
    if (!clientReady) return;
    console.log("⏰ Cron 16:00 - Thank you queue pass 2...");
    await processThankYouQueue();
  },
  { timezone: "Asia/Jakarta" }
);

// AI catch-up setiap 10 menit (handle restart — timer in-memory hilang)
cron.schedule(
  "*/3 * * * *",
  async () => {
    if (!clientReady) return;
    await catchUpAIQueue();
  },
  { timezone: "Asia/Jakarta" }
);

// Daily stats reset at midnight
cron.schedule(
  "0 0 * * *",
  async () => {
    const stats = await getMessageStats();
    console.log(`📊 Daily reset - Yesterday: ${stats.total} messages`);
    await saveMessageStats({
      date: getTodayDateString(),
      total: 0,
      dm: 0,
      group: 0,
    });

    // Reset AI queue daily
    await resetAIQueueDaily();
  },
  { timezone: "Asia/Jakarta" }
);

console.log("⏰ Cron jobs scheduled:");
console.log("   - 08:00 WIB (setiap hari): Refresh queue + mulai DM + detect thank you");
console.log("   - 09:00-19:00 WIB (setiap jam): Lanjut proses DM queue");
console.log("   - Setiap 10 menit (24 jam): AI queue check");
console.log("   - 14:00 WIB (setiap hari): Thank you queue pass 1");
console.log("   - 16:00 WIB (setiap hari): Thank you queue pass 2");
console.log("   - 00:00 WIB (setiap hari): Daily stats reset + AI queue reset");
console.log("   - 12:00 WIB (tanggal 1, 11, 21): Check progress milestones");
console.log("   - 20:00 WIB (tanggal 5-7): Check early bird badge");
console.log("   - 09:00 WIB (setiap hari): H-3 hari besar reminder (prioritas, bypass cooldown)");

// ===============================
// SMART ENGAGEMENT CRON JOBS
// ===============================

// Check progress milestones (3x per month at 12:00)
cron.schedule(
  "0 12 1,11,21 * *",
  async () => {
    if (!clientReady) return;

    try {
      console.log("📊 Checking progress milestones...");
      const summary = await getIuranSummary();

      if (!summary) {
        console.log("⏭️ No summary available");
        return;
      }

      await checkAndSendProgressBar(summary, safeSendMessage, GROUP_ID);
    } catch (err) {
      console.error("❌ Error checking progress:", err);
    }
  },
  { timezone: "Asia/Jakarta" }
);


// Check early bird badge (daily at 8 PM, only day 5-7)
cron.schedule(
  "0 20 * * *",
  async () => {
    if (!clientReady) return;

    const day = new Date().getDate();
    if (day < 5 || day > 7) return;

    try {
      console.log("🎖️ Checking early bird badge...");
      const summary = await getIuranSummary();

      if (!summary) {
        console.log("⏭️ No summary available");
        return;
      }

      // Get full list for early bird
      const summaryWithList = {
        ...summary,
        sudahList: summary.sudahList || [],
      };

      await checkAndSendEarlyBird(summaryWithList, safeSendMessage, GROUP_ID);
    } catch (err) {
      console.error("❌ Error checking early bird:", err);
    }
  },
  { timezone: "Asia/Jakarta" }
);

// Monthly state reset (1st of month at midnight)
cron.schedule(
  "0 0 1 * *",
  async () => {
    try {
      console.log("🔄 Resetting monthly engagement state...");
      await resetMonthlyState();
    } catch (err) {
      console.error("❌ Error resetting state:", err);
    }
  },
  { timezone: "Asia/Jakarta" }
);

// Hari besar H-3 reminder — coba jam 09:00, retry tiap jam sampai berhasil
async function sendH3Reminder() {
  if (!clientReady) return;

  try {
    const h3 = pool.getH3Event();
    if (!h3) return; // tidak ada event H-3 hari ini

    const lastSentKey = getLastEventSentKey();
    if (lastSentKey === h3.key) {
      console.log(`⏭️ H-3 event sudah dikirim sebelumnya: ${h3.key}`);
      return;
    }

    console.log(`🎉 Mengirim pengingat H-3: ${h3.event.title} (${h3.key})`);

    const messageText = h3.message;

    await safeSendMessage(GROUP_ID, messageText, {
      type: "group",
      mode: "system", // bypass kuota harian normal + AntiBan
    });

    markEventSent(h3.key);
    console.log(`✅ H-3 reminder terkirim dan dikunci: ${h3.key}`);
  } catch (err) {
    console.error("❌ Error H-3 event reminder (will retry next hour):", err);
  }
}

// Primary: jam 09:00
cron.schedule("0 9 * * *", sendH3Reminder, { timezone: "Asia/Jakarta" });

// Retry: tiap jam 10-21, cek apakah ada H-3 yang belum terkirim
cron.schedule(
  "0 10-21 * * *",
  sendH3Reminder,
  { timezone: "Asia/Jakarta" }
);

// ===============================
// GROUP OUTBOX (from API/dashboard)
// ===============================
const GROUP_OUTBOX_FILE = path.join(__dirname, "group_outbox.json");

async function processGroupOutbox() {
  if (!clientReady) return;
  try {
    const data = await fs.readFile(GROUP_OUTBOX_FILE, "utf8");
    const items = JSON.parse(data);
    if (!items.length) return;

    for (const item of items) {
      try {
        if (item.type === "iuran-card") {
          await sendIuranCardAndMark(item.groupId || GROUP_ID);
        } else {
          await sock.sendMessage(item.groupId, { text: item.text });
          console.log(`✅ Group outbox sent to ${item.groupId}`);
        }
      } catch (err) {
        console.error(`❌ Group outbox failed:`, err.message);
      }
    }

    // Clear outbox
    await fs.writeFile(GROUP_OUTBOX_FILE, "[]");
  } catch (_) {
    // File doesn't exist or empty — normal
  }
}

// ===============================
// KARTU IURAN EVENT (PNG dari web)
// ===============================
const WEB_API = process.env.WEB_API_URL || "http://127.0.0.1:5050";
const IURAN_CARD_EVENT_ID = process.env.IURAN_CARD_EVENT_ID || "1783268661673";

function _rupiah(n) {
  return "Rp " + String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function _sisaHari(deadline) {
  const d = new Date(`${deadline}T00:00:00+07:00`);
  if (isNaN(d)) return null;
  const today = new Date(nowWIB().toDateString());
  return Math.round((d - today) / 86_400_000);
}

function buildCardCaption(ev) {
  const pct = ev.target ? Math.round((ev.terkumpul / ev.target) * 100) : 0;
  const sisa = _sisaHari(ev.deadline);
  const lines = [
    `*Update ${ev.nama}*`,
    "",
    `Terkumpul ${_rupiah(ev.terkumpul)} dari ${_rupiah(ev.target)} (${pct}%)`,
    `${ev.lunas} dari ${ev.total} orang sudah ikut 🙏`,
  ];
  if (sisa !== null && sisa > 0) {
    lines.push("", `Deadline ${ev.deadline} — sisa ${sisa} hari.`);
  } else if (sisa === 0) {
    lines.push("", `Deadline *hari ini*.`);
  }
  lines.push("", "Cek status kamu di tigaenam.biz.id");
  return lines.join("\n");
}

async function sendIuranCard(groupId = GROUP_ID) {
  const res = await fetch(`${WEB_API}/api/events`);
  if (!res.ok) throw new Error(`Web API ${res.status}`);
  const { events } = await res.json();
  const ev = (events || []).find((e) => String(e.id) === String(IURAN_CARD_EVENT_ID));
  if (!ev) throw new Error(`Event ${IURAN_CARD_EVENT_ID} tidak ditemukan`);

  const imgRes = await fetch(`${WEB_API}/api/events/${ev.id}/card.png`);
  if (!imgRes.ok) throw new Error(`Card render ${imgRes.status}`);
  const image = Buffer.from(await imgRes.arrayBuffer());

  await safeSendMessage(
    groupId,
    { image, caption: buildCardCaption(ev) },
    { type: "group", mode: "system" }
  );
  console.log(`✅ Kartu iuran terkirim ke ${groupId} (${ev.lunas}/${ev.total})`);
}

// ── Jadwal: tiap 3 hari sampai deadline, jam 19:00 WIB ──
const IURAN_CARD_STATE_FILE = path.join(__dirname, "iuran_card_state.json");
const IURAN_CARD_DAYS = [16, 19, 22, 25, 28, 31]; // Juli 2026
const IURAN_CARD_MONTH = 7;
const IURAN_CARD_YEAR = 2026;
const IURAN_CARD_HOUR = 19;

function _dateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

async function loadIuranCardState() {
  try {
    return JSON.parse(await fs.readFile(IURAN_CARD_STATE_FILE, "utf8"));
  } catch (_) {
    return { lastSentDate: null };
  }
}

/** Tanggal jadwal terakhir yang sudah lewat/hari ini. null = di luar masa kampanye. */
function currentIuranCardDue(now) {
  if (now.getFullYear() !== IURAN_CARD_YEAR || now.getMonth() + 1 !== IURAN_CARD_MONTH) {
    return null;
  }
  const day = now.getDate();
  const due = [...IURAN_CARD_DAYS].reverse().find((d) => d <= day);
  return due ? `${IURAN_CARD_YEAR}-07-${String(due).padStart(2, "0")}` : null;
}

async function sendIuranCardAndMark(groupId = GROUP_ID) {
  await sendIuranCard(groupId);
  const state = await loadIuranCardState();
  state.lastSentDate = _dateKey(nowWIB());
  await fs.writeFile(IURAN_CARD_STATE_FILE, JSON.stringify(state, null, 2));
}

/**
 * Kirim kartu bila siklus jadwal ini belum terkirim.
 * Jam 19:00 = slot utama; setelah itu jadi percobaan ulang tiap jam sampai
 * berhasil — termasuk hari-hari berikutnya bila bot mati semalaman.
 */
async function maybeSendIuranCard() {
  const now = nowWIB();
  const due = currentIuranCardDue(now);
  if (!due) return; // belum mulai / kampanye sudah lewat

  const state = await loadIuranCardState();
  if (state.lastSentDate && state.lastSentDate >= due) return; // siklus ini sudah terkirim

  const todayKey = _dateKey(now);
  const isPrimarySlot = due === todayKey && now.getHours() === IURAN_CARD_HOUR;
  const isCatchUp = due < todayKey || (due === todayKey && now.getHours() > IURAN_CARD_HOUR);
  if (!isPrimarySlot && !isCatchUp) return;

  try {
    await sendIuranCardAndMark();
  } catch (e) {
    console.error(`❌ Kartu iuran (jadwal ${due}) gagal — coba lagi jam berikutnya:`, e.message);
  }
}

// Slot utama 19:00, sisanya percobaan ulang bila slot utama gagal
cron.schedule("0 9-21 * * *", maybeSendIuranCard, { timezone: "Asia/Jakarta" });

setInterval(processGroupOutbox, 15_000); // check every 15 seconds

// ===============================
// MESSAGE HANDLER
// ===============================
const _recentMsgIds = new Map(); // msgId -> { ts, isLid }, untuk dedup
setInterval(() => {
  const cutoff = Date.now() - 60_000; // bersihkan setelah 60 detik
  for (const [id, entry] of _recentMsgIds) {
    if (entry.ts < cutoff) _recentMsgIds.delete(id);
  }
}, 30_000);

async function handleMessage(msg) {
  try {
    if (!clientReady) {
      console.log("⚠️ Message ignored: client not ready");
      return;
    }

    // Extract message info DULU sebelum dedup
    const messageType = Object.keys(msg.message || {})[0];

    console.log(`📨 Message type: ${messageType}`);

    // Support more message types
    // senderKeyDistributionMessage sering dibundle bareng conversation/extendedTextMessage, jangan skip kalau ada text
    const hasTextContent = msg.message?.conversation || msg.message?.extendedTextMessage?.text || msg.message?.imageMessage?.caption || msg.message?.videoMessage?.caption;
    if (!messageType || messageType === "protocolMessage" || (messageType === "senderKeyDistributionMessage" && !hasTextContent)) {
      console.log("⏭️ Skipping protocol message");
      return; // Skip protocol messages — JANGAN masuk dedup cache
    }

    // Skip stub messages (join/leave/etc) — jangan masuk dedup cache
    if (msg.messageStubType && !msg.message) {
      return;
    }

    // Dedup: WhatsApp bisa kirim event yang sama 2x (LID + s.whatsapp.net)
    // PENTING: dedup SETELAH filter non-text, biar stub message ga block pesan asli
    // Prefer @s.whatsapp.net over @lid karena phone number dibutuhkan untuk tracking (dormant greeting dll)
    const msgId = msg.key?.id;
    const isLidMessage = msg.key?.remoteJid?.endsWith("@lid") || msg.key?.participant?.endsWith("@lid");
    if (msgId) {
      if (_recentMsgIds.has(msgId)) {
        const prev = _recentMsgIds.get(msgId);
        // Kalau sebelumnya LID dan sekarang s.whatsapp.net, proses ulang pakai phone number
        if (prev.isLid && !isLidMessage) {
          console.log(`🔄 Re-processing message ${msgId}: LID → s.whatsapp.net`);
          // Lanjut proses, jangan return
        } else {
          console.log(`⏭️ Duplicate message ignored: ${msgId}`);
          return;
        }
      }
      _recentMsgIds.set(msgId, { ts: Date.now(), isLid: isLidMessage });
    }

    const rawText =
      msg.message.conversation ||
      msg.message.extendedTextMessage?.text ||
      msg.message.imageMessage?.caption ||
      "";

    // Normalize: "! iuran" -> "!iuran", "/ help" -> "/help"
    const text = rawText.replace(/^([!\/])\s+/, "$1");

    // Handle sticker/media without text — check media autorespond
    if (!text || text.trim() === "") {
      const isSticker = messageType === "stickerMessage";
      const isMedia = isSticker || messageType === "imageMessage" || messageType === "videoMessage";

      if (isMedia) {
        const remoteJid = msg.key.remoteJid;
        if (remoteJid === "status@broadcast") return;

        const isGroup = remoteJid.endsWith("@g.us");
        // Only respond to stickers/media in DMs (not groups) to avoid spam
        if (!isGroup) {
          const userId = remoteJid;
          await markInboundSession(remoteJid).catch((err) => {
            console.error("⚠️ Failed to mark inbound DM session:", err.message);
          });
          if (isBanned(userId)) {
            console.log(`⛔ Media message from banned user: ${userId}`);
            return;
          }
          await recordIncomingAutoMessage(remoteJid).catch((err) => {
            console.error("⚠️ Failed to record incoming DM media:", err.message);
          });
          const mediaMatch = findMediaMatch();
          if (mediaMatch) {
            console.log(`🎨 Media autorespond [${mediaMatch.id}] for ${userId} (type: ${messageType})`);
            await scheduleIncomingAutoReply({
              chatId: remoteJid,
              replyType: "media",
              replyText: mediaMatch.reply,
              quotedMsg: msg,
              minDelayMs: 5000,
              maxDelayMs: 15000,
            });
            return;
          }
        }
      }

      console.log("⏭️ No text content");
      return; // Skip if no text
    }

    const remoteJid = msg.key.remoteJid;

    // Skip WhatsApp status updates
    if (remoteJid === "status@broadcast") {
      return;
    }

    const participant = msg.key.participant;
    const isGroup = remoteJid.endsWith("@g.us");
    const userId = isGroup ? participant : remoteJid;

    if (!isGroup) {
      await markInboundSession(remoteJid).catch((err) => {
        console.error("⚠️ Failed to mark inbound DM session:", err.message);
      });
    }

    console.log(`📩 Message: "${text.substring(0, 50)}" from ${userId}`);
    console.log(`📊 isGroup=${isGroup}, remoteJid=${remoteJid}`);

    // Record to persistent message log (await so _msgLogId is available for replyType tracking)
    let _msgLogId = null;
    try {
      _msgLogId = await recordIncomingMessage({ from: userId, text, isGroup, remoteJid });
    } catch {}


    const isTargetGroup = remoteJid === GROUP_ID;
    const isTargetGroup2 = remoteJid === GROUP_ID_TESTING;

    // Track human activity in target group
    if (isTargetGroup && !text.startsWith("!") && !text.startsWith("/")) {
      markHumanMessage();
    }

    // ===============================
    // SELF-LEARN: Handle admin reply in testing group
    // ===============================
    if (isTargetGroup2 && !text.startsWith("!") && !text.startsWith("/")) {
      // Extract quoted stanzaId from any message type
      const contextInfo = msg.message?.extendedTextMessage?.contextInfo
        || msg.message?.imageMessage?.contextInfo
        || msg.message?.videoMessage?.contextInfo
        || msg.message?.audioMessage?.contextInfo
        || msg.message?.documentMessage?.contextInfo
        || Object.values(msg.message || {}).find(v => v?.contextInfo)?.contextInfo;
      const quotedId = contextInfo?.stanzaId;
      if (quotedId) {
        const pending = selflearn.getPendingLearn(quotedId);
        if (pending) {
          // Admin replied to a selflearn forward
          selflearn.learnFromReply(pending.originalText, text, pending.userId);
          console.log(`🧠 Admin taught: "${pending.originalText}" → "${text.substring(0, 50)}"`);
          // Send the admin's reply to the original user
          const originalJid = pending.userId.includes("@") ? pending.userId : `${pending.userId}@s.whatsapp.net`;
          const teachDelay = 3000 + Math.random() * 5000;
          setTimeout(async () => {
            try {
              await safeSendMessage(originalJid, text, { type: "dm" });
              await sock.sendMessage(remoteJid, { text: `✅ Jawaban terkirim & bot udah belajar!` });
            } catch (err) {
              console.error("❌ SelfLearn teach reply error:", err.message);
              // Restore pending entry so admin can retry
              selflearn.restorePendingLearn(quotedId, pending);
            }
          }, teachDelay);
          return;
        }
      }
    }


    // Admin commands
    if (text.startsWith("/")) {
      console.log("🔧 Admin command detected");
      console.log(`📍 Command: "${text}"`);
      console.log(`📍 From: ${userId}`);
      console.log(`📍 Group: ${remoteJid}`);
      console.log(`📍 isTargetGroup2: ${isTargetGroup2}`);

      // Di grup testing semua member dipercaya, tidak perlu cek admin
      const isAdmin = isTargetGroup2 || await isUserAdmin(remoteJid, userId);

      if (!isAdmin) {
        console.log(`⛔ Non-admin tried command: ${userId}`);
        await sock.sendMessage(remoteJid, {
          text: "⛔ Perintah ini hanya untuk admin.",
        });
        return;
      }

      const cmd = text.toLowerCase().trim();
      console.log(`📍 Processed command: "${cmd}"`);

      // /test-hof
      if (cmd === "/test-hof") {
        try {
          const { google } = require("googleapis");

          const auth = new google.auth.GoogleAuth({
            keyFile: path.join(__dirname, "credentials.json"),
            scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
          });

          const client = await auth.getClient();
          const sheets = google.sheets({ version: "v4", auth: client });

          const SPREADSHEET_ID = "1pThkIFIaR920okUQnlDkYT0nvWNxa80UlCJx9pIztR0";

          const msg = await generateHallOfFameFromEngagement(sheets, SPREADSHEET_ID);

          await sock.sendMessage(GROUP_ID_TESTING, { text: msg });

          await sock.sendMessage(remoteJid, { text: "✅ Hall of Fame test dikirim" });
        } catch (err) {
          await sock.sendMessage(remoteJid, { text: "❌ " + err.message });
        }
        return;
      }


      // /iuran-lunas [nama] [nominal] [bulan]
      if (cmd.startsWith("/iuran-lunas ")) {
        const rawArgs = text.replace(/^\/iuran-lunas\s+/i, "").trim();
        if (!rawArgs) {
          await sock.sendMessage(remoteJid, {
            text: "Format: /iuran-lunas [nama] [nominal_opsional] [bulan_opsional]\nContoh:\n- /iuran-lunas Budi\n- /iuran-lunas Budi 150000\n- /iuran-lunas Budi 150000 2026-3",
          });
          return;
        }

        try {
          // Parse arguments
          // format: Budi Ata 150000 2026-2
          // we extract from the end
          const args = rawArgs.split(/\s+/);
          let nama = rawArgs;
          let nominal = null;
          let bulan = null;

          if (args.length >= 2) {
            const lastArg = args[args.length - 1];
            const secondLastArg = args[args.length - 2];

            // Check if last is month (like 2026-2)
            if (/^\d{4}-\d{1,2}$/.test(lastArg)) {
              bulan = lastArg;
              // Check if second last is number
              if (/^\d+$/.test(secondLastArg)) {
                nominal = parseInt(secondLastArg, 10);
                nama = args.slice(0, -2).join(" ");
              } else {
                nama = args.slice(0, -1).join(" ");
              }
            }
            // Check if last is number
            else if (/^\d+$/.test(lastArg)) {
              nominal = parseInt(lastArg, 10);
              nama = args.slice(0, -1).join(" ");
            }
          }

          const { markIuranLunas } = require("./iuran");
          const result = await markIuranLunas(nama, nominal, bulan);

          await sock.sendMessage(remoteJid, {
            text:
              `✅ Iuran berhasil dicatat!\n\n` +
              `Nama: ${result.nama}\n` +
              `Bulan: ${result.bulan}\n` +
              `Nominal: Rp ${result.nominal.toLocaleString("id-ID")}\n` +
              `Cell: ${result.cell}`,
          });
        } catch (err) {
          await sock.sendMessage(remoteJid, {
            text: `❌ ${err.message}`,
          });
        }
        return;
      }

      // /ai-status
      if (cmd === "/ai-status") {
        try {
          const aiStats = await getAIQueueStats();
          const healthResult = await checkGroqHealth();
          const gConfig = await loadGroqConfig();

          const statusText = `🤖 *Groq AI Status*

📡 API: ${healthResult.healthy ? "✅ Connected" : "❌ " + healthResult.reason}
⚙️ Enabled: ${gConfig.enabled ? "✅ Ya" : "❌ Tidak"}
🧠 Model: ${gConfig.model || "N/A"}
🔑 API Key: ${gConfig.apiKey ? "✅ Set" : "❌ Belum diset"}

📊 *AI Queue (${aiStats.date})*
├ Pending: ${aiStats.pending}
├ Sent: ${aiStats.sentToday}
├ Failed: ${aiStats.failedToday}
├ Total today: ${aiStats.totalToday}/${aiStats.maxPerDay}
└ Per user max: ${aiStats.maxPerUser}/hari

⏱️ Last processed: ${aiStats.lastProcessedAt ? new Date(aiStats.lastProcessedAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) : "Belum ada"}`;

          await sock.sendMessage(remoteJid, { text: statusText });
        } catch (err) {
          await sock.sendMessage(remoteJid, { text: "❌ " + err.message });
        }
        return;
      }

      // /ai-toggle
      if (cmd === "/ai-toggle") {
        try {
          const gConfig = await loadGroqConfig();
          gConfig.enabled = !gConfig.enabled;
          await saveGroqConfig(gConfig);
          await sock.sendMessage(remoteJid, {
            text: `🤖 Groq AI ${gConfig.enabled ? "✅ *Diaktifkan*" : "❌ *Dinonaktifkan*"}`,
          });
        } catch (err) {
          await sock.sendMessage(remoteJid, { text: "❌ " + err.message });
        }
        return;
      }

      // /autorespond — status & stats
      if (cmd === "/autorespond") {
        try {
          const arStats = getAutorespondStats();
          const topList = arStats.topMatches.length > 0
            ? arStats.topMatches.map((m, i) => `  ${i + 1}. ${m.id} (${m.count}x)`).join("\n")
            : "  Belum ada data";

          const statusText = `📋 *Autorespond Status*

⚙️ Enabled: ${arStats.enabled ? "✅ Ya" : "❌ Tidak"}
🤖 AI Fallback: ${arStats.fallbackToAI ? "✅ Ya" : "❌ Tidak"}
📦 Total patterns: ${arStats.totalEntries}

📊 *Stats*
├ Hits: ${arStats.totalHits}
├ Misses: ${arStats.totalMisses}
└ Hit rate: ${arStats.hitRate}

🏆 *Top matched:*
${topList}

💡 Commands:
• /autorespond-toggle — on/off
• /autorespond-ai — toggle AI fallback
• /autorespond-reload — reload config
• /autorespond-reset — reset stats`;

          await sock.sendMessage(remoteJid, { text: statusText });
        } catch (err) {
          await sock.sendMessage(remoteJid, { text: "❌ " + err.message });
        }
        return;
      }

      // /autorespond-toggle
      if (cmd === "/autorespond-toggle") {
        try {
          const arStats = getAutorespondStats();
          const newState = !arStats.enabled;
          setAutorespondEnabled(newState);
          await sock.sendMessage(remoteJid, {
            text: `📋 Autorespond ${newState ? "✅ *Diaktifkan*" : "❌ *Dinonaktifkan*"}`,
          });
        } catch (err) {
          await sock.sendMessage(remoteJid, { text: "❌ " + err.message });
        }
        return;
      }

      // /autorespond-ai — toggle AI fallback
      if (cmd === "/autorespond-ai") {
        try {
          const arStats = getAutorespondStats();
          const newState = !arStats.fallbackToAI;
          setAutorespondFallback(newState);
          await sock.sendMessage(remoteJid, {
            text: `🤖 AI Fallback ${newState ? "✅ *Diaktifkan*" : "❌ *Dinonaktifkan*"}\n\n${!newState ? "⚠️ Bot hanya akan respond dari autorespond list. Pesan yang tidak match akan diabaikan." : "Bot akan fallback ke AI jika tidak ada match di autorespond list."}`,
          });
        } catch (err) {
          await sock.sendMessage(remoteJid, { text: "❌ " + err.message });
        }
        return;
      }

      // /autorespond-reload — reload config dari file
      if (cmd === "/autorespond-reload") {
        try {
          reloadAutorespondConfig();
          const arStats = getAutorespondStats();
          await sock.sendMessage(remoteJid, {
            text: `📋 Autorespond config reloaded!\n📦 ${arStats.totalEntries} patterns loaded.`,
          });
        } catch (err) {
          await sock.sendMessage(remoteJid, { text: "❌ " + err.message });
        }
        return;
      }

      // /autorespond-reset — reset stats
      if (cmd === "/autorespond-reset") {
        resetAutorespondStats();
        await sock.sendMessage(remoteJid, { text: "📋 Autorespond stats di-reset." });
        return;
      }

      // /antiban — check antiban status
      if (cmd === "/antiban") {
        await sock.sendMessage(remoteJid, { text: antiban.getStatusText() });
        return;
      }

      // /antiban-reset — reset warm-up after unban
      if (cmd === "/antiban-reset") {
        antiban.resetWarmUp();
        await sock.sendMessage(remoteJid, { text: "🛡️ AntiBan warm-up di-reset!\n7 hari ramp-up dimulai dari hari ini.\n\n" + antiban.getStatusText() });
        return;
      }

      // /antiban-resume — resume if auto-paused
      if (cmd === "/antiban-resume") {
        antiban.resume();
        await sock.sendMessage(remoteJid, { text: "🛡️ AntiBan resumed.\n\n" + antiban.getStatusText() });
        return;
      }

      // /probe — manual shadow ban probe
      if (cmd === "/probe") {
        try {
          const { probeId, text } = antiban.startProbe();
          const botJid = sock.user?.id;
          if (!botJid) {
            await sock.sendMessage(remoteJid, { text: "❌ Bot JID belum tersedia" });
            return;
          }
          const probeResult = await sock.sendMessage(botJid, { text });
          // If sendMessage resolves with a key, delivery is confirmed
          if (probeResult?.key?.id) {
            antiban.confirmProbe(text);
            await sock.sendMessage(remoteJid, { text: `🛡️ Probe result:\n✅ Probe OK — pesan terkirim & diterima.\nRisk: ${antiban.state.riskScore}/100` });
          } else {
            // Fallback: wait for echo (may not work on multi-device)
            await sock.sendMessage(remoteJid, { text: `🛡️ Shadow probe dikirim (${probeId})\nMenunggu konfirmasi 30 detik...` });
            setTimeout(async () => {
              const timedOut = antiban.checkProbeTimeout(30000);
              const status = timedOut
                ? `❌ Probe GAGAL — pesan tidak sampai!\n⚠️ Kemungkinan shadow ban.\nRisk: ${antiban.state.riskScore}/100`
                : `✅ Probe OK — pesan terkirim & diterima.\nRisk: ${antiban.state.riskScore}/100`;
              await sock.sendMessage(remoteJid, { text: `🛡️ Probe result:\n${status}` }).catch(() => {});
            }, 32000);
          }
        } catch (err) {
          await sock.sendMessage(remoteJid, { text: `❌ Probe error: ${err.message}` });
        }
        return;
      }

      // /dm-pause
      if (cmd === "/dm-pause") {
        if (dmManualPause) {
          await sock.sendMessage(remoteJid, { text: "ℹ️ DM sudah di-pause. Ketik /dm-resume untuk resume." });
          return;
        }
        dmManualPause = true;
        dmPaused = true;
        dmPausedAt = Date.now();
        saveDMPauseState(true);
        await sock.sendMessage(remoteJid, {
          text: "🛑 *DM di-PAUSE secara manual*\n\nSemua DM otomatis (tagihan, AI, thank you) dihentikan.\nPause ini persistent — survive restart bot.\n\nKetik `/dm-resume` untuk resume kembali.",
        });
        return;
      }

      // /dm-status
      if (cmd === "/dm-status") {
        const paused = isDMPaused();
        const pauseType = dmManualPause ? "MANUAL PAUSE" : "AUTO (restriction detected)";
        const outboundUsed = getOutboundTodayCount();
        const statusText = `📊 *DM Status*

${paused ? `🛑 *PAUSED* — ${pauseType}` : "✅ *ACTIVE* — DM berjalan normal"}
📤 Outbound init hari ini: ${outboundUsed}/${DM_CONFIG.MAX_OUTBOUND_PERSONS_PER_DAY}
📈 Consecutive failures: ${consecutiveDMFailures}/${DM_FAIL_THRESHOLD}
${dmPausedAt ? `⏱️ Paused at: ${new Date(dmPausedAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })}` : ""}
${dmManualPause ? "⚠️ Manual pause — harus /dm-resume untuk resume" : dmPausedAt ? `⏳ Auto-resume: ${new Date(dmPausedAt + DM_PAUSE_AUTO_RESUME).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })}` : ""}`;

        await sock.sendMessage(remoteJid, { text: statusText });
        return;
      }

      // /dm-resume
      if (cmd === "/dm-resume") {
        if (!dmPaused && !dmManualPause) {
          await sock.sendMessage(remoteJid, { text: "ℹ️ DM tidak sedang di-pause, semua normal." });
          return;
        }
        dmManualPause = false;
        dmPaused = false;
        dmPausedAt = null;
        consecutiveDMFailures = 0;
        dmRestrictionNotified = false;
        saveDMPauseState(false);
        await sock.sendMessage(remoteJid, { text: "✅ DM *resumed* secara manual. Queue akan jalan kembali di cycle berikutnya." });
        return;
      }

      // /sapa-dormant — kirim sapaan ke member dormant 3+ bulan ga bayar (persistent queue)
      if (cmd === "/sapa-dormant") {
        try {
          // Cek apakah ada queue yang masih jalan
          if (dormantGreeting.hasQueuePending()) {
            const qs = dormantGreeting.getQueueStats();
            await sock.sendMessage(remoteJid, {
              text: `⏳ Queue sapa dormant masih jalan!\n\n📊 Sisa: ${qs.pending} orang\n📬 Terkirim: ${qs.sent}\n❌ Gagal: ${qs.failed}\n\nBot akan lanjut otomatis.`,
            });
            return;
          }

          const { getDormantMembers } = require("./iuran");
          const dormantList = await getDormantMembers(3);
          if (!dormantList || dormantList.length === 0) {
            await sock.sendMessage(remoteJid, { text: "ℹ️ Ga ada member yang 3+ bulan berturut ga bayar." });
            return;
          }
          await sock.sendMessage(remoteJid, { text: `📊 Ditemukan ${dormantList.length} member dormant (3+ bulan ga bayar berturut)` });
          const toGreet = dormantGreeting.getDormantToGreet(dormantList);
          if (toGreet.length === 0) {
            const stats = dormantGreeting.getStats();
            await sock.sendMessage(remoteJid, {
              text: `ℹ️ Semua dormant member udah disapa bulan ini (${stats.currentMonth}).\n\n📊 Total member: ${stats.totalMembers}\n📬 Disapa bulan ini: ${stats.greetedThisMonth}\n✅ Total bales: ${stats.totalReplied}\n😶 Total ga bales: ${stats.totalNoReply}\n📈 Reply rate: ${stats.replyRate}%\n🏷️ Siap ditagih: ${stats.shouldTagih}`,
            });
            return;
          }

          // Buat persistent queue
          const queue = dormantGreeting.createQueue(toGreet);
          await sock.sendMessage(remoteJid, {
            text: `🚀 Queue sapa ${queue.stats.total} dormant member bulan ${dormantGreeting.getCurrentMonth()} dibuat!\n\nBot kirim otomatis dengan delay 5-10 menit per orang.\nQueue tahan restart — kalau bot mati, lanjut otomatis.`,
          });

          // Mulai proses queue
          processDormantQueue();
        } catch (err) {
          console.error("❌ /sapa-dormant error:", err.message);
          await sock.sendMessage(remoteJid, { text: `❌ Error: ${err.message}` });
        }
        return;
      }

      // /sapa-stats — lihat stats sapaan dormant
      if (cmd === "/sapa-stats") {
        const stats = dormantGreeting.getStats();
        let msg = `👋 *Dormant Greeting Stats (${stats.currentMonth})*\n\n📊 Total member: ${stats.totalMembers}\n📬 Total sapaan dikirim: ${stats.totalGreetings}\n✅ Total bales: ${stats.totalReplied}\n😶 Total ga bales: ${stats.totalNoReply}\n📈 Reply rate: ${stats.replyRate}%\n🏷️ Siap ditagih bulan depan: ${stats.shouldTagih}\n📅 Disapa bulan ini: ${stats.greetedThisMonth}`;

        if (stats.details.length > 0) {
          msg += `\n\n📋 *Detail:*`;
          for (const d of stats.details.slice(0, 25)) {
            const status = d.shouldTagih ? "🏷️" : d.lastReplied ? "✅" : "😶";
            const info = d.shouldTagih
              ? "siap ditagih"
              : d.lastReplied
              ? `bales ${new Date(d.lastRepliedAt).toLocaleDateString("id-ID")}`
              : `belum bales (${d.totalSapaan}x disapa)`;
            msg += `\n${status} ${d.nama} — ${info}`;
          }
          if (stats.details.length > 25) {
            msg += `\n... dan ${stats.details.length - 25} lainnya`;
          }
        }
        await sock.sendMessage(remoteJid, { text: msg });
        return;
      }

      // /sapa-limit [angka] — ubah limit no-reply dormant
      if (cmd === "/sapa-limit") {
        const newLimit = parseInt(args);
        if (!args) {
          const current = dormantGreeting.getNoReplyLimit();
          await sock.sendMessage(remoteJid, {
            text: `📊 *Dormant No-Reply Limit*\n\nSaat ini: ${current}x\nArtinya: member yang ${current}x berturut ga bales sapaan akan di-skip.\n\nUntuk ubah: /sapa-limit <angka>\nContoh: /sapa-limit 4`,
          });
        } else if (isNaN(newLimit) || newLimit < 1) {
          await sock.sendMessage(remoteJid, { text: "❌ Angka harus minimal 1" });
        } else {
          dormantGreeting.setNoReplyLimit(newLimit);
          await sock.sendMessage(remoteJid, {
            text: `✅ Limit no-reply diubah ke ${newLimit}x\n\nMember yang sebelumnya ter-skip akan otomatis aktif lagi kalau streak-nya < ${newLimit}.`,
          });
        }
        return;
      }

      // /ping
      if (cmd === "/ping") {
        console.log("🏓 /ping received");
        await sock.sendMessage(remoteJid, {
          text: "🏓 Pong! Message handler is working!",
        });
        console.log("✅ /ping sent");
        return;
      }

      // /status
      if (cmd === "/status") {
        console.log("📊 /status command processing...");
        try {
          const mem = process.memoryUsage();
          const msgStats = await getMessageStats();
          const queueStats = await getQueueStats();
          const outboundUsed = getOutboundTodayCount();

          console.log("📊 Stats loaded successfully");

          const statusMsg = `
🤖 *Bot Status*

📊 *Messages Today*
├ Total: ${msgStats.total}/${MESSAGE_CONFIG.MAX_MESSAGES_PER_DAY}
├ DM: ${msgStats.dm}/${MESSAGE_CONFIG.MAX_DM_PER_DAY}
├ Group: ${msgStats.group}/${MESSAGE_CONFIG.MAX_GROUP_MSG_PER_DAY}
└ Outbound init: ${outboundUsed}/${DM_CONFIG.MAX_OUTBOUND_PERSONS_PER_DAY}

💾 *Memory*
├ RSS: ${toMB(mem.rss)} MB
├ Heap: ${toMB(mem.heapUsed)}/${toMB(mem.heapTotal)} MB
└ External: ${toMB(mem.external)} MB

⏱️ *Uptime*
${formatUptime(process.uptime())}

📋 *DM Queue*
${queueStats
              ? `├ Pending: ${queueStats.pending}
├ Sukses: ${queueStats.sukses}
├ Gagal: ${queueStats.gagal}
└ Total: ${queueStats.total}`
              : "└ No queue"
            }

🔌 *Connection*
CONNECTED (Baileys)
        `.trim();

          console.log("📊 Sending status message...");
          await sock.sendMessage(remoteJid, { text: statusMsg });
          console.log("✅ /status executed successfully");
        } catch (err) {
          console.error("❌ /status error:", err);
          await sock.sendMessage(remoteJid, {
            text: `❌ Error: ${err.message}`,
          });
        }
        return;
      }

      // /queue
      if (cmd === "/queue") {
        try {
          const queue = await loadQueue();

          if (!queue.items || queue.items.length === 0) {
            await sock.sendMessage(remoteJid, { text: "📋 Queue kosong" });
            return;
          }

          const stats = {
            total: queue.items.length,
            pending: queue.items.filter((i) => i.status === "pending").length,
            sukses: queue.items.filter((i) => i.status === "sukses").length,
            gagal: queue.items.filter((i) => i.status === "gagal").length,
          };

          let response = `📋 DM Queue Status\n\n`;
          response += `Bulan: ${queue.meta?.bulan || "N/A"}\n`;
          response += `Fase: ${queue.meta?.phase || "N/A"}\n`;
          response += `Created: ${queue.createdAt || "N/A"}\n\n`;
          response += `Total: ${stats.total}\n`;
          response += `✅ Sukses: ${stats.sukses}\n`;
          response += `⏳ Pending: ${stats.pending}\n`;
          response += `❌ Gagal: ${stats.gagal}\n\n`;

          if (stats.pending > 0) {
            const pending = queue.items.filter((i) => i.status === "pending");
            response += `Pending list (max 10):\n`;
            pending.slice(0, 10).forEach((item, idx) => {
              response += `${idx + 1}. ${item.nama} (${item.nomorWa})\n`;
            });

            if (pending.length > 10) {
              response += `... dan ${pending.length - 10} lainnya`;
            }
          }

          await sock.sendMessage(remoteJid, { text: response });
          console.log("✅ /queue executed");
        } catch (err) {
          console.error("❌ /queue error:", err.message);
          await sock.sendMessage(remoteJid, {
            text: `❌ Error: ${err.message}`,
          });
        }
        return;
      }

      // /mark-done
      if (cmd.startsWith("/mark-done ")) {
        try {
          const nomorWa = text.replace("/mark-done", "").trim();

          if (!nomorWa) {
            await sock.sendMessage(remoteJid, {
              text: "Format: /mark-done [nomor]\nContoh: /mark-done 6285866365089",
            });
            return;
          }

          const queue = await loadQueue();
          const item = queue.items.find((i) => i.nomorWa === nomorWa);

          if (!item) {
            await sock.sendMessage(remoteJid, {
              text: `❌ Nomor ${nomorWa} tidak ditemukan dalam queue`,
            });
            return;
          }

          if (item.status === "sukses") {
            await sock.sendMessage(remoteJid, {
              text: `ℹ️ ${item.nama} sudah sukses sebelumnya`,
            });
            return;
          }

          item.status = "sukses";
          item.processedAt = new Date().toISOString();
          item.sentAt = new Date().toISOString();

          await saveQueue(queue);
          await sock.sendMessage(remoteJid, {
            text: `✅ ${item.nama} (${nomorWa}) ditandai sebagai sukses`,
          });
          console.log(`✅ /mark-done executed for ${item.nama}`);
        } catch (err) {
          console.error("❌ /mark-done error:", err.message);
          await sock.sendMessage(remoteJid, {
            text: `❌ Error: ${err.message}`,
          });
        }
        return;
      }

      // /refresh-queue - manual refresh queue
      if (cmd === "/refresh-queue") {
        try {
          await sock.sendMessage(remoteJid, { text: "🔄 Refreshing DM queue..." });
          await refreshDMQueue();
          const stats = await getQueueStats();

          if (!stats) {
            await sock.sendMessage(remoteJid, { text: "✅ Queue refreshed - semua sudah bayar!" });
          } else {
            await sock.sendMessage(remoteJid, {
              text: `✅ Queue refreshed!\n\nBulan: ${stats.meta?.bulan || "N/A"}\nPending: ${stats.pending}\nSukses: ${stats.sukses}\nTotal: ${stats.total}`,
            });
          }
          console.log("✅ /refresh-queue executed");
        } catch (err) {
          console.error("❌ /refresh-queue error:", err.message);
          await sock.sendMessage(remoteJid, { text: `❌ Error: ${err.message}` });
        }
        return;
      }

      // /send-dm - manual trigger DM processing
      if (cmd === "/send-dm") {
        try {
          await sock.sendMessage(remoteJid, { text: "🚀 Starting DM queue processing..." });
          await processDMQueue();
          await sock.sendMessage(remoteJid, { text: "✅ DM processing completed for this batch" });
          console.log("✅ /send-dm executed");
        } catch (err) {
          console.error("❌ /send-dm error:", err.message);
          await sock.sendMessage(remoteJid, { text: `❌ Error: ${err.message}` });
        }
        return;
      }

      // /thank-queue - view thank you queue status
      if (cmd === "/thank-queue") {
        try {
          const queue = await loadThankQueue();

          if (!queue.items || queue.items.length === 0) {
            await sock.sendMessage(remoteJid, { text: "🙏 Thank you queue kosong" });
            return;
          }

          const pending = queue.items.filter((i) => i.status === "pending").length;
          const sent = queue.items.filter((i) => i.status === "sent").length;
          const failed = queue.items.filter((i) => i.status === "failed").length;

          let response = `🙏 *Thank You Queue*\n\n`;
          response += `Bulan: ${queue.month}\n\n`;
          response += `⏳ Pending: ${pending}\n`;
          response += `✅ Sent: ${sent}\n`;
          response += `❌ Failed: ${failed}\n`;
          response += `Total: ${queue.items.length}\n`;

          if (pending > 0) {
            const pendingItems = queue.items.filter((i) => i.status === "pending");
            response += `\n*Pending (max 10):*\n`;
            pendingItems.slice(0, 10).forEach((item, idx) => {
              response += `${idx + 1}. ${item.nama} — ${item.scheduledDate}\n`;
            });
            if (pendingItems.length > 10) {
              response += `... dan ${pendingItems.length - 10} lainnya`;
            }
          }

          await sock.sendMessage(remoteJid, { text: response });
          console.log("✅ /thank-queue executed");
        } catch (err) {
          console.error("❌ /thank-queue error:", err.message);
          await sock.sendMessage(remoteJid, { text: `❌ Error: ${err.message}` });
        }
        return;
      }

    }

    // Check relevance
    const isRelevantMessage =
      !isGroup ||
      isTargetGroup ||
      isTargetGroup2 ||
      text.startsWith("!") ||
      text.startsWith("/");

    if (!isRelevantMessage) {
      console.log("⏭️ Message skipped: not relevant");
      return;
    }

    // Ban check
    if (isBanned(userId)) {
      console.log(`⛔ User banned: ${userId}`);
      return;
    }

    // Spam detection
    const isCommand = text.startsWith("!") || text.startsWith("/");
    const isDMToBot = !isGroup;

    // ===============================
    // DORMANT GREETING: Track replies
    // ===============================
    if (isDMToBot && dormantGreeting.isPendingReply(userId)) {
      dormantGreeting.markReplied(userId);
      console.log(`👋 Dormant member replied: ${userId}`);
    }

    if (isCommand || isDMToBot) {
      const abuse = registerMessage(userId, msg.pushName);

      if (abuse.warned) {
        // silent — no warning message, bot just stops responding
      }

      if (abuse.banned) {
        console.log(`🚫 User auto-banned: ${userId}`);
        return;
      }
    }

    if (isDMToBot && !isCommand) {
      await recordIncomingAutoMessage(remoteJid).catch((err) => {
        console.error("⚠️ Failed to record incoming DM text:", err.message);
        return null;
      });
    }

    // Daily quota check
    const canReply = await canSendMessage("general");
    if (!canReply) {
      if (!isGroup && (await canNotifyLimit(userId))) {
        await sock.sendMessage(remoteJid, { text: getLimitMessage() });
      }
      return;
    }

    // !ping
    if (text.trim().toLowerCase() === "!ping") {
      console.log("🏓 !ping received");
      await sock.sendMessage(remoteJid, {
        text: "🏓 Pong! Bot is listening and working!",
      });
      console.log("✅ !ping responded");
      return;
    }

    // !version
    if (text.trim().toLowerCase() === "!version") {
      console.log("📦 !version received");
      const latest = updateLogger.getLatestUpdate();
      let versionMsg = `*${getVersionString()}*\n`;
      versionMsg += `Build: ${VERSION.build}\n`;
      versionMsg += `Released: ${VERSION.releaseDate}\n\n`;

      if (latest) {
        versionMsg += `*Last Update:*\n`;
        versionMsg += `${latest.date} - ${latest.description}\n`;
        if (latest.changes.length > 0) {
          versionMsg += `\n*Perubahan:*\n`;
          latest.changes.slice(0, 3).forEach(c => {
            versionMsg += `• ${c}\n`;
          });
          if (latest.changes.length > 3) {
            versionMsg += `_...dan ${latest.changes.length - 3} lainnya_\n`;
          }
        }
      }

      await sock.sendMessage(remoteJid, { text: versionMsg });
      console.log("✅ !version responded");
      return;
    }

    // !report
    if (text.trim().toLowerCase() === "!report") {
      console.log("📊 !report command detected");
      try {
        const report = await generateReport(await getConfig());

        if (isGroup && participant) {
          await sock.sendMessage(remoteJid, {
            text: "ℹ️ Laporan dikirim via DM",
          });
          await safeSendMessage(participant, report.text, {
            type: "dm",
            mode: "command",
          });
        } else {
          await safeSendMessage(remoteJid, report.text, {
            type: "dm",
            mode: "command",
          });
        }

        console.log("✅ !report executed");
      } catch (err) {
        console.error("❌ !report error:", err);
        await sock.sendMessage(remoteJid, {
          text: `❌ Error: ${err.message}`,
        });
      }
      return;
    }

    // !iuran
    if (text.toLowerCase().startsWith("!iuran")) {
      console.log("🔍 Processing !iuran command");
      console.log(`📝 Command: "${text}"`);
      console.log(`👤 From: ${userId}`);

      if (isGroup && isTargetGroup) {
        await sock.sendMessage(remoteJid, {
          text: "ℹ️ Command !iuran hanya via chat pribadi",
        });
        return;
      }

      const keyword = text.replace(/^!iuran/i, "").replace(/[\[\]]/g, "").trim();
      if (!keyword) {
        await sock.sendMessage(remoteJid, {
          text: "Format: !iuran [nama]",
        });
        return;
      }

      // Skip rate limit untuk admin grup bot testing
      const isTestingGroup = remoteJid === GROUP_ID_TESTING;
      if (!isTestingGroup) {
        const limit = checkRateLimit({
          userId: userId,
          isGroup: isGroup,
          isAdmin: await isUserAdmin(remoteJid, userId),
        });

        if (limit.blocked) {
          await sock.sendMessage(remoteJid, {
            text:
              limit.reason === "cooldown"
                ? `⏳ Coba lagi ${limit.wait}s`
                : "📅 Quota habis, coba besok",
          });
          return;
        }
      }

      try {
        const result = await getIuranByNama(keyword);
        const targetId = isGroup ? participant : remoteJid;

        if (!targetId || targetId.endsWith("@g.us")) {
          await sock.sendMessage(remoteJid, {
            text: "❌ Chat pribadi saja",
          });
          return;
        }

        await safeSendMessage(targetId, result.dmMessage, {
          type: "dm",
          mode: "command",
        });

        if (isGroup) {
          await sock.sendMessage(remoteJid, {
            text: result.groupMessage,
          });
        }

        console.log("✅ !iuran executed successfully");
      } catch (err) {
        if (err.message.includes("tidak ditemukan")) {
          console.log(`ℹ️ !iuran: ${err.message}`);
        } else {
          console.error("❌ !iuran error:", err);
        }
        await sock.sendMessage(remoteJid, {
          text: `❌ ${err.message}`,
        });
      }
      return;
    }

    // !cekiuran (alias for !iuran)
    if (text.toLowerCase().startsWith("!cekiuran")) {
      const keyword = text.replace(/^!cekiuran/i, "").replace(/[\[\]]/g, "").trim();
      if (!keyword) {
        await sock.sendMessage(remoteJid, { text: "Format: !cekiuran [nama]" });
        return;
      }
      try {
        const result = await getIuranByNama(keyword);
        const targetId = isGroup ? participant : remoteJid;
        if (!targetId || targetId.endsWith("@g.us")) {
          await sock.sendMessage(remoteJid, { text: "❌ Chat pribadi saja" });
          return;
        }
        await safeSendMessage(targetId, result.dmMessage, { type: "dm", mode: "command" });
        if (isGroup) await sock.sendMessage(remoteJid, { text: result.groupMessage });
      } catch (err) {
        await sock.sendMessage(remoteJid, { text: `❌ ${err.message}` });
      }
      return;
    }

    // !laporan (alias for !report)
    if (text.trim().toLowerCase() === "!laporan") {
      try {
        const report = await generateReport(await getConfig());
        if (isGroup && participant) {
          await sock.sendMessage(remoteJid, { text: "ℹ️ Laporan dikirim via DM" });
          await safeSendMessage(participant, report.text, { type: "dm", mode: "command" });
        } else {
          await safeSendMessage(remoteJid, report.text, { type: "dm", mode: "command" });
        }
      } catch (err) {
        await sock.sendMessage(remoteJid, { text: `❌ Error: ${err.message}` });
      }
      return;
    }

    // !summary / !rekap
    if (text.trim().toLowerCase() === "!summary" || text.trim().toLowerCase() === "!rekap") {
      if (!isGroup) {
        await sock.sendMessage(remoteJid, { text: "ℹ️ Command ini hanya bisa dipakai di grup." });
        return;
      }
      const isAdmin = remoteJid === GROUP_ID_TESTING || await isUserAdmin(remoteJid, userId);
      if (!isAdmin) {
        await sock.sendMessage(remoteJid, { text: "⛔ Hanya admin yang bisa pakai command ini." });
        return;
      }
      try {
        const summary = await getIuranSummary();
        if (!summary) {
          await sock.sendMessage(remoteJid, { text: "❌ Data iuran belum tersedia." });
          return;
        }
        const msg = `📊 *Rekap Iuran Bulan Ini*\n\n✅ Sudah bayar: ${summary.sudah} orang\n❌ Belum bayar: ${summary.belum} orang\n📈 Progress: ${summary.progress}%\n💰 Total terkumpul: Rp ${(summary.totalTerkumpul || 0).toLocaleString("id-ID")}`;
        await sock.sendMessage(remoteJid, { text: msg });
      } catch (err) {
        await sock.sendMessage(remoteJid, { text: `❌ Error: ${err.message}` });
      }
      return;
    }

    // !ban [nama/nomor]
    if (text.toLowerCase().startsWith("!ban ")) {
      if (!isGroup) {
        await sock.sendMessage(remoteJid, { text: "ℹ️ Command ini hanya bisa dipakai di grup." });
        return;
      }
      const isAdmin = remoteJid === GROUP_ID_TESTING || await isUserAdmin(remoteJid, userId);
      if (!isAdmin) {
        await sock.sendMessage(remoteJid, { text: "⛔ Hanya admin yang bisa ban user." });
        return;
      }
      const target = text.replace(/^!ban\s+/i, "").trim();
      if (!target) {
        await sock.sendMessage(remoteJid, { text: "Format: !ban [nama/nomor]" });
        return;
      }
      try {
        // Search by name in iuran data to get nomor WA
        const { searchIuranByNama } = require("./iuran");
        const result = await searchIuranByNama(target);
        let banJid;
        if (result.nomorWa) {
          banJid = `${result.nomorWa}@s.whatsapp.net`;
        } else if (/^\d{10,15}$/.test(target.replace(/\D/g, ""))) {
          banJid = `${target.replace(/\D/g, "")}@s.whatsapp.net`;
        } else {
          await sock.sendMessage(remoteJid, { text: `❌ Nomor WA tidak ditemukan untuk "${target}"` });
          return;
        }
        banUser(banJid);
        await sock.sendMessage(remoteJid, { text: `🚫 *${result.nama || target}* telah di-ban dari bot.` });
        console.log(`🚫 Banned: ${banJid} by ${userId}`);
      } catch (err) {
        // If search fails, try direct number
        const cleanNum = target.replace(/\D/g, "");
        if (/^\d{10,15}$/.test(cleanNum)) {
          const banJid = `${cleanNum}@s.whatsapp.net`;
          banUser(banJid);
          await sock.sendMessage(remoteJid, { text: `🚫 *${cleanNum}* telah di-ban dari bot.` });
        } else {
          await sock.sendMessage(remoteJid, { text: `❌ ${err.message}` });
        }
      }
      return;
    }

    // !unban [nama/nomor]
    if (text.toLowerCase().startsWith("!unban ")) {
      if (!isGroup) {
        await sock.sendMessage(remoteJid, { text: "ℹ️ Command ini hanya bisa dipakai di grup." });
        return;
      }
      const isAdmin = remoteJid === GROUP_ID_TESTING || await isUserAdmin(remoteJid, userId);
      if (!isAdmin) {
        await sock.sendMessage(remoteJid, { text: "⛔ Hanya admin yang bisa unban user." });
        return;
      }
      const target = text.replace(/^!unban\s+/i, "").trim();
      if (!target) {
        await sock.sendMessage(remoteJid, { text: "Format: !unban [nama/nomor]" });
        return;
      }
      try {
        const { searchIuranByNama } = require("./iuran");
        const result = await searchIuranByNama(target);
        let unbanJid;
        if (result.nomorWa) {
          unbanJid = `${result.nomorWa}@s.whatsapp.net`;
        } else if (/^\d{10,15}$/.test(target.replace(/\D/g, ""))) {
          unbanJid = `${target.replace(/\D/g, "")}@s.whatsapp.net`;
        } else {
          await sock.sendMessage(remoteJid, { text: `❌ Nomor WA tidak ditemukan untuk "${target}"` });
          return;
        }
        const success = unbanUser(unbanJid);
        if (success) {
          await sock.sendMessage(remoteJid, { text: `✅ *${result.nama || target}* telah di-unban.` });
          console.log(`✅ Unbanned: ${unbanJid} by ${userId}`);
        } else {
          await sock.sendMessage(remoteJid, { text: `ℹ️ User tersebut tidak sedang di-ban.` });
        }
      } catch (err) {
        const cleanNum = target.replace(/\D/g, "");
        if (/^\d{10,15}$/.test(cleanNum)) {
          const unbanJid = `${cleanNum}@s.whatsapp.net`;
          const success = unbanUser(unbanJid);
          await sock.sendMessage(remoteJid, { text: success ? `✅ *${cleanNum}* telah di-unban.` : `ℹ️ User tersebut tidak sedang di-ban.` });
        } else {
          await sock.sendMessage(remoteJid, { text: `❌ ${err.message}` });
        }
      }
      return;
    }

    // !badge
    if (text.trim().toLowerCase() === "!badge") {
      if (!isGroup) {
        await sock.sendMessage(remoteJid, { text: "ℹ️ Command ini hanya bisa dipakai di grup." });
        return;
      }
      try {
        const phoneNumber = (participant || userId)?.replace("@s.whatsapp.net", "")?.replace("@lid", "");
        const display = await getBadgeDisplay(phoneNumber);
        await sock.sendMessage(remoteJid, { text: `🏅 *Badge Kamu*\n\n${display}` });
      } catch (err) {
        await sock.sendMessage(remoteJid, { text: `❌ ${err.message}` });
      }
      return;
    }

    // !leaderboard / !lb
    if (text.trim().toLowerCase() === "!leaderboard" || text.trim().toLowerCase() === "!lb") {
      if (!isGroup) {
        await sock.sendMessage(remoteJid, { text: "ℹ️ Command ini hanya bisa dipakai di grup." });
        return;
      }
      try {
        const lb = await getMonthlyLeaderboard(10);
        if (!lb.length) {
          await sock.sendMessage(remoteJid, { text: "🏆 Belum ada data leaderboard bulan ini." });
          return;
        }
        const list = lb.map((u, i) => {
          const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}.`;
          return `${medal} ${u.nama} — ${u.monthlyPoints} poin (${u.badgeCount} badge)`;
        }).join("\n");
        await sock.sendMessage(remoteJid, { text: `🏆 *Leaderboard Bulan Ini*\n\n${list}` });
      } catch (err) {
        await sock.sendMessage(remoteJid, { text: `❌ ${err.message}` });
      }
      return;
    }

    // !bayar
    if (text.trim().toLowerCase() === "!bayar") {
      const msg = `💳 *Cara Bayar Iuran*\n\nTransfer ke rekening berikut:\n🏦 Bank/e-wallet sesuai info di grup\n💰 Nominal: Rp 25.000/bulan\n\nSetelah transfer, kirim bukti ke admin untuk dikonfirmasi.\n\nCek status iuran: ketik *!iuran [nama kamu]*`;
      await sock.sendMessage(remoteJid, { text: msg });
      return;
    }

    // !help / !bantuan
    if (text.trim().toLowerCase() === "!help" || text.trim().toLowerCase() === "!bantuan") {
      const helpMsg = `📋 *Daftar Command Bot*\n\n*Iuran:*\n• !iuran [nama] — Cek status iuran\n• !bayar — Info cara bayar\n\n*Laporan:*\n• !report — Laporan lengkap (via DM)\n• !summary — Rekap iuran (grup, admin)\n\n*Gamifikasi:*\n• !badge — Lihat badge kamu\n• !leaderboard — Papan peringkat\n\n*Moderasi (Admin):*\n• !ban [nama] — Ban user\n• !unban [nama] — Unban user\n\n*Utilitas:*\n• !ping — Cek bot aktif\n• !version — Info versi bot\n• !help — Daftar command ini`;
      await sock.sendMessage(remoteJid, { text: helpMsg });
      return;
    }

    // ===============================
    // OPENCLAW AI: Non-command DM routing
    // ===============================
    // users for whom AI should never reply, only commands are allowed
    const NO_AI_USERS = new Set([
      ""
    ]);

    function isUserBlockedForAI(id) {
      if (!id) return false;
      const clean = String(id).replace(/@.*$/, "");
      return NO_AI_USERS.has(clean) || NO_AI_USERS.has(id);
    }

    // skip early if sender is in block list and message is not a command
    if (!isGroup && !text.startsWith("!") && !text.startsWith("/") && isUserBlockedForAI(userId)) {
      console.log(`🤖 Message from ${userId} - AI responses disabled, skipping`);
      return;
    }

    if (
      !isGroup &&
      !text.startsWith("!") &&
      !text.startsWith("/") &&
      !isUserBlockedForAI(userId)
    ) {
      // ===============================
      // STEP 0: Cek kata kasar
      // ===============================
      if (selflearn.containsProfanity(text)) {
        const profReply = selflearn.getRandomProfanityResponse();
        console.log(`🤬 Profanity detected from ${userId}: "${text.substring(0, 40)}"`);
        if (_msgLogId) updateMessageReply(_msgLogId, "profanity", profReply).catch(() => {});
        await scheduleIncomingAutoReply({
          chatId: remoteJid,
          replyType: "profanity",
          replyText: profReply,
          minDelayMs: 3000,
          maxDelayMs: 10000,
        });
        return;
      }

      // ===============================
      // STEP 1: Cek autorespond list dulu (tanpa AI)
      // ===============================
      const autoMatch = findAutorespond(text);
      if (autoMatch) {
        console.log(`📋 Autorespond hit [${autoMatch.id}] for ${userId}`);
        console.log(`📋 Autorespond reply to ${userId}: "${autoMatch.reply.substring(0, 100)}"`);
        if (_msgLogId) updateMessageReply(_msgLogId, "autorespond", autoMatch.reply).catch(() => {});
        await scheduleIncomingAutoReply({
          chatId: remoteJid,
          replyType: "autorespond",
          replyText: autoMatch.reply,
          quotedMsg: msg,
          minDelayMs: 5000,
          maxDelayMs: 15000,
        });
        return;
      }

      // ===============================
      // STEP 1.5: Self-Learning fallback (fuzzy + learned)
      // ===============================
      const arConfig = getAutorespondConfig();
      const selflearnMatch = selflearn.findMatch(text, arConfig);
      if (selflearnMatch) {
        console.log(`🧠 SelfLearn hit [${selflearnMatch.id}] for ${userId} (${selflearnMatch.matchType})`);
        if (_msgLogId) updateMessageReply(_msgLogId, "selflearn", selflearnMatch.reply).catch(() => {});
        await scheduleIncomingAutoReply({
          chatId: remoteJid,
          replyType: "selflearn",
          replyText: selflearnMatch.reply,
          quotedMsg: msg,
          minDelayMs: 5000,
          maxDelayMs: 15000,
        });
        return;
      }

      // Track miss untuk stats
      trackAutorespondMiss();
      selflearn.recordMiss(text, userId, arConfig);

      // ===============================
      // STEP 2: Fallback ke AI (jika enabled)
      // ===============================
      const shouldUseAI = shouldFallbackToAI();
      const groqConfig = await loadGroqConfig();

      console.log(`🔍 [AI-DEBUG] ${userId}: shouldUseAI=${shouldUseAI}, groqEnabled=${groqConfig?.enabled}, groqConfig=${!!groqConfig}`);

      if (shouldUseAI && groqConfig.enabled) {
        const aiGuard = await reserveIncomingAutoReply(remoteJid, "ai");
        if (!aiGuard.allowed) {
          console.log(`⏭️ AI skipped for ${userId}: ${getIncomingReplySkipReason(aiGuard)}`);
          return;
        }

        // RESERVE AI slot ATOMICALLY before calling API
        // This prevents race condition where multiple requests slip through
        const reservation = await reserveAISlot(userId);
        console.log(`🔍 [AI-DEBUG] ${userId}: reservation=${JSON.stringify(reservation)}`);
        if (!reservation.reserved) {
          // AI limit reached - fallback to admin
          console.log(`🤖 AI slot reservation failed for ${userId}: ${reservation.reason}, forwarding to admin`);

          // Kirim pesan lucu pertama kali user kena limit
          if (reservation.showFunnyMsg) {
            const funnyMessages = [
              "Ah bodoamat lah, gua kasih tugas ke bot sengklek aja ya. Lo udah kebanyakan nanya hari ini 😂",
              "Woy udahan dulu napa, otak gua ngebul nih. Gua lempar ke bot dungu aja ya sisanya 🤪",
              "Bro, gua butuh istirahat. Lo chat mulu dari tadi. Gua serahin ke bot bodoh aja deh 💀",
              "Capek gua ladenin lo, sekarang giliran bot goblok yang jawab ya. Besok gua balik lagi 😴",
              "Lo kira gua ga capek? Udah 5 kali nih. Gua pensiunin diri dulu, bot tolol yang gantiin 🫠",
              "CUKUP. Gua mogok kerja. Tanya bot bego aja sono, besok gua baru on lagi 🪧",
              "Yailah masih nanya aja, gua udah limit bro. Bot kampret yang lanjutin ya 😮‍💨",
              "Lo doyan banget nanya ya, gua udah 5x nih. Sisanya bot sinting yang handle 🤡",
              "Gua off dulu ya bestie, udah mentok. Bot edan yang jawab selanjutnya ✌️",
              "Oke fix gua nyerah. Lo menang. Bot sarap yang bakal bales lo selanjutnya 🏳️",
            ];
            const funnyReply = funnyMessages[Math.floor(Math.random() * funnyMessages.length)];
            const funnyDelay = 3000 + Math.random() * 5000;
            setTimeout(async () => {
              try {
                await safeSendMessage(remoteJid, funnyReply, {
                  type: "dm",
                  mode: "automated",
                });
              } catch (err) {
                console.error("❌ Funny limit msg error:", err.message);
              }
            }, funnyDelay);
            console.log(`😂 Sent funny AI limit message to ${userId}`);
            if (_msgLogId) updateMessageReply(_msgLogId, "ai-limit-funny", funnyReply).catch(() => {});
          } else {
            await rollbackIncomingAutoReplyReservation(aiGuard).catch(() => {});
          }

          // Tetap forward ke admin sebagai fallback terakhir
          selflearn.forwardToAdmin(sock, text, userId, GROUP_ID_TESTING).catch(() => {});
          if (_msgLogId && !reservation.showFunnyMsg) updateMessageReply(_msgLogId, "admin-fallback", null).catch(() => {});
          return;
        }

        // Check global DM quota (separate from AI limit)
        const canSendDM = await canSendMessage("dm");
        console.log(`🔍 [AI-DEBUG] ${userId}: canSendDM=${canSendDM}`);
        if (!canSendDM) {
          // Global DM quota reached - cancel AI reservation and fallback to admin
          console.log(`🤖 Global DM quota reached for ${userId}, forwarding to admin`);
          await cancelAIReservation().catch(() => {});
          await rollbackIncomingAutoReplyReservation(aiGuard).catch(() => {});
          selflearn.forwardToAdmin(sock, text, userId, GROUP_ID_TESTING).catch(() => {});
          if (_msgLogId) updateMessageReply(_msgLogId, "admin-fallback", null).catch(() => {});
          return;
        }

        // AI slot is reserved and DM quota OK - proceed to call Groq API
        try {
          console.log(`🤖 Forwarding DM to Groq (slot reserved): "${text.substring(0, 50)}..."`);

          // Call Groq API
          const aiResult = await generateAIResponse(userId, text);

          if (aiResult.success) {
            // Queue the AI response (NOT sent directly!)
            const queueResult = await queueAIResponse({
              userId: remoteJid, // Full JID for sending
              userName: "",
              originalMessage: text,
              aiResponse: aiResult.response,
            });

            if (queueResult.queued) {
              console.log(`🤖 AI response queued untuk ${userId}`);
              console.log(`🤖 AI reply to ${userId}: "${aiResult.response.substring(0, 100)}"`);
              if (_msgLogId) updateMessageReply(_msgLogId, "ai", aiResult.response).catch(() => {});
              scheduleAIItem(queueResult.id, remoteJid, aiResult.response, null, msg);
              return; // SUCCESS - AI handled it
            } else {
              console.log(`🤖 AI response not queued: ${queueResult.reason}`);
              // Queue failed - cancel reservation and fallback to admin
              await cancelAIReservation().catch(() => {});
              await rollbackIncomingAutoReplyReservation(aiGuard).catch(() => {});
              console.log(`📌 AI queue failed for ${userId}, forwarding to admin`);
              selflearn.forwardToAdmin(sock, text, userId, GROUP_ID_TESTING).catch(() => {});
              if (_msgLogId) updateMessageReply(_msgLogId, "admin-fallback", null).catch(() => {});
              return;
            }
          } else {
            console.log(`🤖 Groq API failed: ${aiResult.error}`);
            // Groq API error - cancel reservation and fallback to admin
            await cancelAIReservation().catch(() => {});
            await rollbackIncomingAutoReplyReservation(aiGuard).catch(() => {});
            console.log(`📌 Groq error for ${userId}, forwarding to admin`);
            selflearn.forwardToAdmin(sock, text, userId, GROUP_ID_TESTING).catch(() => {});
            if (_msgLogId) updateMessageReply(_msgLogId, "admin-fallback", null).catch(() => {});
            return;
          }
        } catch (err) {
          console.error("❌ Groq handler error:", err);
          // Error occurred - cancel reservation and fallback to admin
          await cancelAIReservation().catch(() => {});
          await rollbackIncomingAutoReplyReservation(aiGuard).catch(() => {});
          console.log(`📌 Groq exception for ${userId}, forwarding to admin`);
          selflearn.forwardToAdmin(sock, text, userId, GROUP_ID_TESTING).catch(() => {});
          if (_msgLogId) updateMessageReply(_msgLogId, "admin-fallback", null).catch(() => {});
          return;
        }
      } else {
        // AI fallback disabled or groq not enabled - fallback to admin
        if (!shouldUseAI) {
          console.log(`📋 AI fallback disabled for ${userId}, forwarding to admin`);
        } else {
          console.log(`🤖 Groq not enabled for ${userId}, forwarding to admin`);
        }
        selflearn.forwardToAdmin(sock, text, userId, GROUP_ID_TESTING).catch(() => {});
        if (_msgLogId) updateMessageReply(_msgLogId, "admin-fallback", null).catch(() => {});
        return;
      }
    }
  } catch (err) {
    console.error("❌ Message handler error:", err);
  }
}

// ===============================
// SOCIAL EVALUATOR
// ===============================
function isSocialHours() {
  const hour = nowWIB().getHours();
  return hour >= 8 && hour < 21;
}

setInterval(async () => {
  let isSummaryMessage = false;

  try {
    if (!clientReady) return;

    const state = getRawStateForLogic();
    const last = state?.lastMessageAt;

    console.log(
      "Last group message:",
      last
        ? new Date(last).toLocaleString("id-ID", {
          timeZone: "Asia/Jakarta",
          hour12: false,
        })
        : "N/A"
    );

    if (!isSocialHours()) {
      console.log("🕰️ Diluar jam sosial (08 – 21), bot diam");
      return;
    }

    if (!canBotSpeak()) {
      console.log("🤫 Bot belum boleh bicara (cooldown sosial)");
      return;
    }

    const now = nowWIB();
    const day = now.getDate();

    const monthKey = `${now.getFullYear()}-${now.getMonth() + 1}`;
    const lastSummaryMonth = state?.lastSummaryMonth;
    if (day === 1 || day === 8 || day === 22) {
      console.log("📅 Tanggal diblokir (1 / 8 / 22)");
      return;
    }

    const phase = day <= 7 ? "awal" : day <= 21 ? "tengah" : "akhir";
    const summary = await getIuranSummary();

    if (!summary) {
      console.log("📊 Summary iuran tidak tersedia");
      return;
    }

    const signature = "\n\n— Dari Bot";
    let text = null;

    // Determine if this should be an insight or sepi ringan
    const shouldBeInsight =
      summary.progress < 60 &&
      phase !== "akhir" &&
      lastSummaryMonth !== monthKey;

    // --- Static pool (hemat token AI) ---
    if (shouldBeInsight) {
      const insights = pool.getInsightIuran();
      if (insights && insights.length > 0) {
        const fn = insights[Math.floor(Math.random() * insights.length)];
        text = fn(summary) + signature;
        isSummaryMessage = true;
      }
    }

    if (text) {
      await safeSendMessage(GROUP_ID, text, {
        type: "group",
        mode: "scheduled",
      });

      if (isSummaryMessage) {
        // saveState is now async
        saveState({
          ...state,
          lastSummaryMonth: monthKey,
        }).catch(err => {
          console.error("Failed to save summary month:", err);
        });
      }

      markBotMessage();
      console.log(
        isSummaryMessage
          ? "📊 Summary terkirim (locked bulanan)"
          : "💬 Sepi ringan terkirim"
      );
    }
  } catch (err) {
    console.error("❌ Error social evaluator:", err);
  }
}, 60 * 60 * 1000);

// ===============================
// CONNECTION LOGIC
// ===============================
/**
 * Jadwalkan satu reconnect. Semua path reconnect wajib lewat sini supaya
 * tidak pernah ada dua rantai reconnect jalan bersamaan.
 */
function scheduleReconnect(delayMs, reason) {
  if (reconnectTimer) {
    console.log(`🔄 Reconnect sudah terjadwal — skip (${reason})`);
    return;
  }
  const mins = (delayMs / 60000).toFixed(1);
  const human = delayMs >= 60000 ? `${mins} menit` : `${Math.round(delayMs / 1000)} detik`;
  console.log(`🔄 Reconnecting in ${human} (${reason})`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectToWhatsApp().catch((err) => {
      // connectToWhatsApp bisa throw sebelum socket ada (mis. fetchLatestBaileysVersion gagal).
      // Tanpa catch ini, rantai reconnect putus dan bot mati diam.
      console.error("❌ connectToWhatsApp gagal:", err?.message || err);
      reconnectAttempts++;
      scheduleReconnect(nextBackoff(reconnectAttempts, false), "connect error");
    });
  }, delayMs);
}

/**
 * Exponential backoff + jitter. 401/403 pakai tangga terpisah yang jauh lebih
 * panjang: itu penolakan dari server WA, retry cepat justru memperkuat flag.
 */
function nextBackoff(attempt, isForbidden) {
  const base = isForbidden ? RECONNECT_CONFIG.FORBIDDEN_BASE : RECONNECT_CONFIG.BASE_DELAY;
  const cap = isForbidden ? RECONNECT_CONFIG.FORBIDDEN_MAX : RECONNECT_CONFIG.MAX_DELAY;
  const raw = Math.min(cap, base * Math.pow(2, Math.max(0, attempt - 1)));
  const jitter = raw * 0.2 * (Math.random() * 2 - 1); // ±20%
  return Math.round(Math.max(1000, raw + jitter));
}

function clearConnectWatchdog() {
  if (connectWatchdog) {
    clearTimeout(connectWatchdog);
    connectWatchdog = null;
  }
}

async function connectToWhatsApp() {
  clearConnectWatchdog();

  // Close old socket before creating new one to avoid conflict (status 440)
  if (sock) {
    try {
      sock.ev.removeAllListeners();
      sock.end(undefined);
    } catch (_) {}
    sock = undefined;
  }

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER);
  const { version, isLatest } = await fetchLatestBaileysVersion();

  console.log(`🔌 Using WA v${version.join(".")}, isLatest: ${isLatest}`);

  sock = makeWASocket({
    version,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    auth: state,
    browser: ["Bot Angkatan", "Chrome", "1.0.0"],
    defaultQueryTimeoutMs: undefined,
    syncFullHistory: false,
    keepAliveIntervalMs: 30_000,
    retryRequestDelayMs: 2000,
    getMessage: async (key) => {
      return { conversation: "" };
    },
  });

  console.log("🔧 Socket created, registering event listeners...");

  // Watchdog: kalau socket nyangkut di "connecting" dan tidak pernah emit
  // close/open, rantai reconnect ikut mati. Paksa tutup lalu coba lagi.
  const watchedSock = sock;
  connectWatchdog = setTimeout(() => {
    connectWatchdog = null;
    if (connectionState === "open") return;
    console.log(
      `⏱️ Connect timeout ${RECONNECT_CONFIG.CONNECT_TIMEOUT / 1000}s — socket nyangkut, paksa reconnect`
    );
    try {
      watchedSock.ev.removeAllListeners();
      watchedSock.end(undefined);
    } catch (_) {}
    if (sock === watchedSock) sock = undefined;
    clientReady = false;
    reconnectAttempts++;
    scheduleReconnect(nextBackoff(reconnectAttempts, false), "connect timeout");
  }, RECONNECT_CONFIG.CONNECT_TIMEOUT);

  const registeredEvents = new Set();

  // Handle credentials update
  sock.ev.on("creds.update", saveCreds);
  registeredEvents.add("creds.update");

  // Handle connection updates
  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (connection) {
      connectionState = connection;
    }

    if (qr) {
      console.log("📱 QR Code:");
      const qrcode = require("qrcode-terminal");
      qrcode.generate(qr, { small: true });
    }

    if (connection === "close") {
      clearConnectWatchdog();

      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const errorMessage = lastDisconnect?.error?.message || "Unknown";
      const isBadMac = errorMessage?.toLowerCase().includes("bad mac");
      const isForbidden = statusCode === 401 || statusCode === 403;

      // AntiBan: track disconnect for risk scoring.
      // handshakeFailure = ditolak sebelum autentikasi selesai — bukan indikasi
      // pesan kita bermasalah, jadi bobot risknya beda (lihat antiban.js).
      antiban.onDisconnect(statusCode, { handshakeFailure: !clientReady && isForbidden });

      console.log(`⚠️ Connection closed:`);
      console.log(`   Status code: ${statusCode}`);
      console.log(`   Error: ${errorMessage}`);
      if (!isBadMac) console.log(`   Full error:`, lastDisconnect?.error);

      let shouldReconnect = true;
      let reconnectDelay = null; // null = pakai backoff default
      let reconnectReason = `status ${statusCode}`;

      try {
        const isConflict = errorMessage?.toLowerCase().includes("conflict");
        const isLoggedOut =
          lastDisconnect?.error instanceof Boom &&
          statusCode === DisconnectReason.loggedOut &&
          !isConflict;
        shouldReconnect = !isLoggedOut;
        if (isConflict) {
          reconnectDelay = 20000;
          reconnectReason = "conflict";
        }
      } catch (err) {
        console.error("⚠️ Error checking disconnect reason:", err.message);
        shouldReconnect = true;
      }

      if (isForbidden && reconnectDelay === null) {
        forbiddenAttempts++;
        reconnectDelay = nextBackoff(forbiddenAttempts, true);
        reconnectReason = `HTTP ${statusCode} ditolak server (percobaan ke-${forbiddenAttempts})`;
        console.log(
          `🚫 Server WA menolak koneksi (${statusCode}). Backoff panjang — retry cepat justru memperkuat flag.`
        );
        if (forbiddenAttempts === 3) {
          console.log(
            "🚫 3x ditolak berturut-turut. Kemungkinan sesi/device sudah tidak valid — siapkan scan QR ulang."
          );
        }
      }

      // Bad MAC = corrupted session keys — clear them and reconnect
      if (isBadMac) {
        console.log("🔑 Bad MAC detected — clearing session keys (keeping creds)...");
        try {
          const authFiles = await fs.readdir(AUTH_FOLDER);
          const sessionFiles = authFiles.filter(
            (f) => f !== "creds.json" && (f.startsWith("pre-key-") || f.startsWith("sender-key-") || f.startsWith("session-") || f.startsWith("app-state-sync-key-"))
          );
          for (const file of sessionFiles) {
            await fs.unlink(path.join(AUTH_FOLDER, file));
          }
          console.log(`🔑 Cleared ${sessionFiles.length} session files`);
          reconnectDelay = 3000;
          reconnectReason = "bad MAC — session keys dibersihkan";
          shouldReconnect = true;
        } catch (err) {
          console.error("🔑 Failed to clear session keys:", err.message);
        }
      }

      clientReady = false;
      markOffline();

      if (shouldReconnect) {
        if (reconnectDelay === null) {
          reconnectAttempts++;
          reconnectDelay = nextBackoff(reconnectAttempts, false);
        }
        scheduleReconnect(reconnectDelay, reconnectReason);
      } else {
        console.log("🛑 Logged out — tidak reconnect. Perlu scan QR ulang.");
      }
    } else if (connection === "open") {
      console.log("✅ Connection opened successfully!");
      clearConnectWatchdog();
      reconnectAttempts = 0;
      forbiddenAttempts = 0;
      clientReady = true;

      // AntiBan: track reconnect
      antiban.onReconnect();

      clearIntentionalRestart();

      // Jadwalkan ulang pending AI items yang hilang timernya saat restart
      catchUpAIQueue().catch((err) => console.error("❌ AI catch-up error:", err));

      // Resume dormant greeting queue kalau ada yang pending
      if (dormantGreeting.hasQueuePending()) {
        const qs = dormantGreeting.getQueueStats();
        console.log(`👋 Dormant queue: resume ${qs.pending} pending dari sebelum restart`);
        setTimeout(() => processDormantQueue(), 30_000); // delay 30s biar bot stabil dulu
      }

      if (shouldAnnounceOnline()) {
        markAnnounced();
        const msg = "🤖 Bot kembali online";
        try {
          await safeSendMessage(GROUP_ID, msg, {
            type: "group",
            mode: "system",
          });
          console.log("✅ Online announcement sent");
        } catch (err) {
          console.error("❌ Failed to send online announcement:", err);
        }
      }

      console.log("🔄 Starting scheduled tasks...");

      // Resume any queued messages after reconnect
      processMessageQueue();
    }
  });
  registeredEvents.add("connection.update");

  // Handle messages
  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    console.log(`📥 messages.upsert event: type=${type}, count=${messages?.length || 0}`);

    if (type !== "notify") {
      console.log(`⏭️ Skipping non-notify type: ${type}`);
      return;
    }

    for (const msg of messages) {
      console.log(`📨 Processing message from: ${msg.key?.remoteJid}, fromMe: ${msg.key?.fromMe}`);
      if (msg.key.fromMe) {
        // Check if this is a shadow ban probe confirmation
        const txt = msg.message?.conversation || msg.message?.extendedTextMessage?.text || "";
        if (txt.includes("__PROBE_") && antiban.confirmProbe(txt)) {
          console.log("🛡️ Probe delivery confirmed via messages.upsert");
        }
        continue;
      }
      await handleMessage(msg);
    }
  });
  registeredEvents.add("messages.upsert");

  console.log("✅ All event listeners registered");

  // Check what events are registered
  console.log("📋 Registered events:", Array.from(registeredEvents).join(", "));

  // IMPORTANT: Verify messages.upsert is registered
  if (!registeredEvents.has("messages.upsert")) {
    console.error("⚠️ WARNING: messages.upsert listener NOT registered!");
  } else {
    console.log("✅ messages.upsert listener confirmed");
  }

  // Debug: Log all events (AFTER all listeners are registered)
  const originalEmit = sock.ev.emit.bind(sock.ev);
  sock.ev.emit = (event, ...args) => {
    if (event !== "connection.update" && !event.includes("presence")) {
      console.log(`🔔 Event received: ${event}`);
      if (event === "messages.upsert") {
        console.log(`🔍 DEBUG: messages.upsert data:`, JSON.stringify(args[0], null, 2));
      }
    }
    return originalEmit(event, ...args);
  };

  return sock;
}

// ===============================
// NETWORK WATCHDOG
// ===============================
let wasOnline = true;
setInterval(() => {
  dns.lookup("google.com", (err) => {
    if (err && wasOnline) {
      markOffline();
      wasOnline = false;
    }
    if (!err && !wasOnline) {
      wasOnline = true;
    }
  });
}, 30_000);

// ===============================
// HEARTBEAT
// ===============================
setInterval(() => {
  console.log(
    "💓",
    new Date().toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      hour12: false,
    })
  );
}, 5 * 60_000);

// ===============================
// SIGNAL HANDLERS
// ===============================
process.on("SIGINT", () => {
  console.log("\n🛑 SIGINT received, shutting down gracefully...");
  markIntentionalRestart();
  process.exit(0);
});

process.on("SIGTERM", () => {
  console.log("\n🛑 SIGTERM received, shutting down gracefully...");
  markIntentionalRestart();
  process.exit(0);
});

// ===============================
// PROCESS LOCK (prevent multiple instances)
// ===============================
const LOCK_FILE = path.join(__dirname, "bot.lock");
const fsSync = require("fs");

function acquireLock() {
  try {
    // Check if lock file exists and process is still alive
    if (fsSync.existsSync(LOCK_FILE)) {
      const oldPid = parseInt(fsSync.readFileSync(LOCK_FILE, "utf8").trim(), 10);
      try {
        process.kill(oldPid, 0); // Check if process is alive
        console.error(`❌ Bot sudah berjalan dengan PID ${oldPid}. Hentikan dulu sebelum menjalankan ulang.`);
        process.exit(1);
      } catch (_) {
        // Old process is dead, remove stale lock
        console.log(`⚠️ Lock lama (PID ${oldPid}) sudah mati, menghapus lock...`);
        fsSync.unlinkSync(LOCK_FILE);
      }
    }
    fsSync.writeFileSync(LOCK_FILE, String(process.pid));
  } catch (err) {
    console.error("⚠️ Gagal membuat lock file:", err.message);
  }
}

function releaseLock() {
  try {
    if (fsSync.existsSync(LOCK_FILE)) {
      const pid = parseInt(fsSync.readFileSync(LOCK_FILE, "utf8").trim(), 10);
      if (pid === process.pid) fsSync.unlinkSync(LOCK_FILE);
    }
  } catch (_) {}
}

acquireLock();
process.on("exit", releaseLock);

// ===============================
// START BOT
// ===============================
console.log("🚀 Bot starting with Baileys (stable & reliable)...");

// Load AntiBan state first, then connect
antiban.load().then(() => {
  console.log("🛡️ AntiBan status:\n" + antiban.getStatusText());

  // Alert admin on risk level changes
  antiban.onRiskChange(({ newLevel, score, reason, recommendation }) => {
    if (clientReady && sock) {
      const adminJid = ADMIN_NUMBERS[0] + "@s.whatsapp.net";
      const alert = `🚨 *AntiBan Alert*\n\nRisk: *${newLevel.toUpperCase()}* (${score}/100)\nReason: ${reason}\n💡 ${recommendation}`;
      sock.sendMessage(adminJid, { text: alert }).catch(() => {});
    }
  });

  // Shadow ban probe — every 2 hours when connected
  const PROBE_INTERVAL = 2 * 60 * 60 * 1000; // 2 hours
  const PROBE_TIMEOUT = 30000; // 30 seconds

  // Probe helper: sendMessage success = delivery confirmed (no need to wait for echo)
  async function runProbe() {
    if (!clientReady || !sock) return;
    const { probeId, text } = antiban.startProbe();
    const botJid = sock.user?.id;
    if (!botJid) {
      antiban.state.probeStatus = "idle";
      return;
    }

    try {
      const result = await sock.sendMessage(botJid, { text });
      // If sendMessage resolves without error, the message was accepted by WA servers.
      // This is sufficient proof that the connection is healthy — confirm immediately.
      if (result?.key?.id) {
        antiban.confirmProbe(text);
        console.log(`🛡️ Probe ${probeId} confirmed via sendMessage success`);
      } else {
        // Fallback: wait for messages.upsert echo
        console.log(`🛡️ Probe ${probeId} sent, waiting for echo confirmation...`);
        setTimeout(() => antiban.checkProbeTimeout(PROBE_TIMEOUT), PROBE_TIMEOUT + 2000);
      }
    } catch (err) {
      console.error("🛡️ Probe send failed:", err.message);
      antiban.state.probeStatus = "failed";
      antiban.state.probeFailCount++;
      antiban._addRisk(15, "Probe send error: " + err.message);
    }
  }

  setInterval(async () => {
    if (!clientReady || !sock || antiban.isPaused()) return;
    if (antiban.state.messagesToday < 1) return;
    await runProbe();
  }, PROBE_INTERVAL);

  // Also run first probe 5 minutes after startup
  setTimeout(() => runProbe(), 5 * 60 * 1000);

  return connectToWhatsApp();
}).catch((err) => {
  console.error("❌ Failed to start:", err);
  process.exit(1);
});
