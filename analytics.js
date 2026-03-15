// ===============================
// ANALYTICS MODULE - Data Archive & Tracking
// ===============================

const fs = require("fs").promises;
const path = require("path");

const ANALYTICS_FILE = path.join(__dirname, "analytics_data.json");
const MESSAGE_LOG_FILE = path.join(__dirname, "message_log.json");
const MAX_DAYS = 90;

// ─── Helper Functions ───────────────────────────────────────────────────────

function nowWIB() {
  return new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" })
  );
}

function getTodayDateString() {
  const now = nowWIB();
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

// ─── Load/Save Analytics Data ───────────────────────────────────────────────

async function loadAnalyticsData() {
  try {
    const data = await fs.readFile(ANALYTICS_FILE, "utf8");
    return JSON.parse(data);
  } catch (err) {
    // File doesn't exist or is invalid - return empty structure
    return {
      daily: [],
      hourly: {},
    };
  }
}

async function saveAnalyticsData(data) {
  try {
    await fs.writeFile(ANALYTICS_FILE, JSON.stringify(data, null, 2), "utf8");
  } catch (err) {
    console.error("Error saving analytics data:", err);
  }
}

// ─── Initialize Hourly Array ────────────────────────────────────────────────

function initializeHourlyArray() {
  return new Array(24).fill(0);
}

// ─── Record Hourly Hit ──────────────────────────────────────────────────────
// Increment the hour counter for the current hour (WIB)

async function recordHourlyHit() {
  const data = await loadAnalyticsData();
  const today = getTodayDateString();
  const currentHour = nowWIB().getHours();

  // Initialize hourly data for today if not exists
  if (!data.hourly[today]) {
    data.hourly[today] = initializeHourlyArray();
  }

  // Increment current hour
  data.hourly[today][currentHour]++;

  await saveAnalyticsData(data);
}

// ─── Archive Day ────────────────────────────────────────────────────────────
// Save today's summary to daily array and cleanup old data

async function archiveDay(dayStats) {
  const data = await loadAnalyticsData();

  // Check if already archived
  const exists = data.daily.find((d) => d.date === dayStats.date);
  if (exists) return;

  // Add to daily array
  data.daily.push({
    date: dayStats.date,
    total: dayStats.total,
    dm: dayStats.dm,
    group: dayStats.group,
    ai: dayStats.ai || 0,
    autorespond: dayStats.autorespond || 0,
    arMisses: dayStats.arMisses || 0,
  });

  // Sort by date (descending) to keep latest first
  data.daily.sort((a, b) => {
    const [yearA, monthA, dayA] = a.date.split("-").map(Number);
    const [yearB, monthB, dayB] = b.date.split("-").map(Number);
    const dateA = new Date(yearA, monthA - 1, dayA);
    const dateB = new Date(yearB, monthB - 1, dayB);
    return dateB - dateA;
  });

  // Keep only last 90 days
  data.daily = data.daily.slice(0, MAX_DAYS);

  // Cleanup old hourly data (keep only 30 days)
  const oldestDate = new Date();
  oldestDate.setDate(oldestDate.getDate() - 30);
  const oldestDateStr = `${oldestDate.getFullYear()}-${oldestDate.getMonth() + 1}-${oldestDate.getDate()}`;

  for (const dateKey in data.hourly) {
    const [year, month, day] = dateKey.split("-").map(Number);
    const dataDate = new Date(year, month - 1, day);
    if (dataDate < oldestDate) {
      delete data.hourly[dateKey];
    }
  }

  await saveAnalyticsData(data);
}

// ─── Get Analytics Data ──────────────────────────────────────────────────────

async function getAnalyticsData() {
  const data = await loadAnalyticsData();
  const today = getTodayDateString();

  // Get today's hourly distribution
  const todayHourly = data.hourly[today] || initializeHourlyArray();

  return {
    daily: data.daily,
    hourly: data.hourly,
    todayHourly,
  };
}

// ─── Get Today Hourly ────────────────────────────────────────────────────────

async function getTodayHourly() {
  const data = await loadAnalyticsData();
  const today = getTodayDateString();
  return data.hourly[today] || initializeHourlyArray();
}

// ─── Get Hourly Average ──────────────────────────────────────────────────────
// Calculate average messages per hour across all days

async function getHourlyAverage() {
  const data = await loadAnalyticsData();
  const hourlyTotals = new Array(24).fill(0);
  let dayCount = 0;

  for (const dateKey in data.hourly) {
    dayCount++;
    const hourly = data.hourly[dateKey];
    for (let i = 0; i < 24; i++) {
      hourlyTotals[i] += hourly[i] || 0;
    }
  }

  // Calculate average
  return dayCount > 0
    ? hourlyTotals.map((total) => Math.round(total / dayCount))
    : hourlyTotals;
}

// ─── Aggregate Statistics ────────────────────────────────────────────────────

async function getAggregateStats() {
  const data = await loadAnalyticsData();

  let totalMessages = 0;
  let totalDM = 0;
  let totalGroup = 0;
  let totalAI = 0;
  let totalAutorespond = 0;
  let totalArMisses = 0;

  for (const day of data.daily) {
    totalMessages += day.total;
    totalDM += day.dm;
    totalGroup += day.group;
    totalAI += day.ai || 0;
    totalAutorespond += day.autorespond || 0;
    totalArMisses += day.arMisses || 0;
  }

  return {
    totalMessages,
    totalDM,
    totalGroup,
    totalAI,
    totalAutorespond,
    totalArMisses,
  };
}

// ─── Exports ─────────────────────────────────────────────────────────────────

// ─── Message Log (persistent per-day detail) ───────────────────────────────

async function loadMessageLog() {
  try {
    const raw = await fs.readFile(MESSAGE_LOG_FILE, "utf8");
    return JSON.parse(raw);
  } catch {
    return { date: null, messages: [] };
  }
}

async function saveMessageLog(data) {
  try {
    await fs.writeFile(MESSAGE_LOG_FILE, JSON.stringify(data, null, 2), "utf8");
  } catch (err) {
    console.error("Error saving message log:", err);
  }
}

async function recordIncomingMessage({ from, text, isGroup, remoteJid }) {
  const today = getTodayDateString();
  const now = nowWIB();
  const hour = now.getHours();
  const time = `${String(hour).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

  let log = await loadMessageLog();

  // Reset if new day
  if (log.date !== today) {
    log = { date: today, messages: [] };
  }

  log.messages.push({
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    from,
    text,
    isGroup: !!isGroup,
    remoteJid: remoteJid || from,
    hour,
    time,
    timestamp: now.toISOString(),
    replyType: null,
    replyText: null,
  });

  await saveMessageLog(log);
  return log.messages[log.messages.length - 1].id;
}

async function updateMessageReply(msgId, replyType, replyText) {
  const log = await loadMessageLog();
  const msg = log.messages.find((m) => m.id === msgId);
  if (msg) {
    msg.replyType = replyType;
    msg.replyText = replyText || null;
    await saveMessageLog(log);
  }
}

async function getTodayMessages() {
  const today = getTodayDateString();
  const log = await loadMessageLog();
  if (log.date !== today) return [];
  return log.messages;
}

module.exports = {
  recordHourlyHit,
  archiveDay,
  getAnalyticsData,
  getTodayHourly,
  getHourlyAverage,
  getAggregateStats,
  recordIncomingMessage,
  updateMessageReply,
  getTodayMessages,
};
