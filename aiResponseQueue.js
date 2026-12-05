const fs = require("fs").promises;
const path = require("path");

// ===============================
// CONFIG
// ===============================
const AI_QUEUE_FILE = path.join(__dirname, "ai_queue.json");

const AI_QUEUE_CONFIG = {
  MAX_AI_RESPONSES_PER_DAY: 45,      // Quota AI response per hari
  MAX_PER_USER_PER_DAY: 5,            // Prevent one user eating all quota
  USER_LIMIT_WARNING_AT: 5,           // Kirim pesan lucu pas user udah capai limit
  MIN_DELAY_AI_RESPONSE: 15_000,      // 15 detik delay sebelum kirim
  MAX_DELAY_AI_RESPONSE: 45_000,      // 45 detik max delay
  MAX_QUEUE_SIZE: 50,                 // Don't let queue grow unbounded
  RESPONSE_MAX_AGE: 24 * 60 * 60_000, // Expire responses older than 24 hours
};

// ===============================
// MUTEX - cegah race condition baca-tulis bersamaan
// ===============================
let _queueLock = Promise.resolve();

function withQueueLock(fn) {
  const next = _queueLock.then(fn);
  // Reset lock chain agar tidak memory leak jika error
  _queueLock = next.catch(() => {});
  return next;
}

// ===============================
// HELPERS
// ===============================
function getTodayDateStr() {
  const now = new Date();
  // Use WIB timezone (UTC+7)
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = wib.getUTCMonth() + 1;
  const d = wib.getUTCDate();
  return `${y}-${m}-${d}`;
}

// ===============================
// LOAD / SAVE
// ===============================
async function loadAIQueue() {
  try {
    const data = await fs.readFile(AI_QUEUE_FILE, "utf8");
    return JSON.parse(data);
  } catch {
    return {
      date: getTodayDateStr(),
      items: [],
      stats: {
        totalToday: 0,
        sentToday: 0,
        failedToday: 0,
        lastProcessedAt: null,
      },
    };
  }
}

async function saveAIQueue(queue) {
  await fs.writeFile(AI_QUEUE_FILE, JSON.stringify(queue, null, 2));
}

// ===============================
// QUEUE OPERATIONS
// ===============================

/**
 * Queue an AI response for sending later.
 * Checks per-user and global daily limits before queuing.
 *
 * @param {{ userId: string, userName: string, originalMessage: string, aiResponse: string }}
 * @returns {{ queued: boolean, reason: string|null }}
 */
async function queueAIResponse({ userId, userName, originalMessage, aiResponse }) {
  // disallow queuing for specific users
  const NO_AI_USERS = new Set([
    "",
  ]);
  function isUserBlockedForAI(id) {
    if (!id) return false;
    const clean = String(id).replace(/@.*$/, "");
    return NO_AI_USERS.has(clean) || NO_AI_USERS.has(id);
  }

  if (isUserBlockedForAI(userId)) {
    return { queued: false, reason: "blocked_user" };
  }

  return withQueueLock(async () => {
    const queue = await loadAIQueue();

    // Reset if new day
    const today = getTodayDateStr();
    if (queue.date !== today) {
      queue.date = today;
      queue.items = queue.items.filter((i) => i.status === "pending");
      queue.stats = { totalToday: 0, sentToday: 0, failedToday: 0, lastProcessedAt: null };
    }

    // Check global daily cap
    if (queue.stats.totalToday >= AI_QUEUE_CONFIG.MAX_AI_RESPONSES_PER_DAY) {
      return { queued: false, reason: "daily_ai_limit_reached" };
    }

    // Check per-user daily cap
    const userTodayCount = queue.items.filter(
      (i) => i.userId === userId && i.status !== "expired"
    ).length;
    if (userTodayCount >= AI_QUEUE_CONFIG.MAX_PER_USER_PER_DAY) {
      return { queued: false, reason: "user_daily_limit_reached" };
    }

    // Check queue size
    const pendingCount = queue.items.filter((i) => i.status === "pending").length;
    if (pendingCount >= AI_QUEUE_CONFIG.MAX_QUEUE_SIZE) {
      return { queued: false, reason: "queue_full" };
    }

    // Drop pending lama milik user yang sama — ganti dengan pesan terbaru
    const dropped = queue.items.filter((i) => i.userId === userId && i.status === "pending").length;
    if (dropped > 0) {
      queue.items = queue.items.filter((i) => !(i.userId === userId && i.status === "pending"));
      queue.stats.totalToday = Math.max(0, queue.stats.totalToday - dropped);
    }

    // Add to queue
    const id = `ai_${Date.now()}_${String(userId).replace(/@.*$/, "").replace(/\D/g, "")}`;
    queue.items.push({
      id,
      userId,
      userName: userName || "",
      originalMessage: originalMessage.substring(0, 200),
      aiResponse,
      status: "pending",
      createdAt: new Date().toISOString(),
      processedAt: null,
      error: null,
      attempts: 0,
    });

    queue.stats.totalToday++;
    await saveAIQueue(queue);

    return { queued: true, reason: null, id };
  });
}

/**
 * Get pending items that are not expired.
 * Sorted by createdAt (FIFO).
 */
async function getAIPending(limit = 3) {
  const queue = await loadAIQueue();
  const now = Date.now();

  return queue.items
    .filter((i) => {
      if (i.status !== "pending") return false;
      // Check age expiry
      const age = now - new Date(i.createdAt).getTime();
      if (age > AI_QUEUE_CONFIG.RESPONSE_MAX_AGE) return false;
      return true;
    })
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    .slice(0, limit);
}

/**
 * Mark an item as processed (success or failure).
 */
async function markAIProcessed(id, success, error = null) {
  return withQueueLock(async () => {
    const queue = await loadAIQueue();
    const item = queue.items.find((i) => i.id === id);

    if (item) {
      item.status = success ? "sent" : "failed";
      item.processedAt = new Date().toISOString();
      if (error) item.error = error;
      item.attempts = (item.attempts || 0) + 1;

      if (success) {
        queue.stats.sentToday++;
      } else {
        queue.stats.failedToday++;
      }
      queue.stats.lastProcessedAt = new Date().toISOString();

      await saveAIQueue(queue);
    }
  });
}

/**
 * Set scheduledSendAt on a pending item so dashboard can show accurate countdown.
 */
async function setScheduledSendAt(id, scheduledSendAt) {
  return withQueueLock(async () => {
    const queue = await loadAIQueue();
    const item = queue.items.find((i) => i.id === id);
    if (item && item.status === "pending") {
      item.scheduledSendAt = scheduledSendAt;
      await saveAIQueue(queue);
    }
  });
}

/**
 * Check if a user can still receive AI responses today.
 */
async function canUserReceiveAI(userId) {
  const NO_AI_USERS = new Set([
    "6285691964185",
  ]);
  function isUserBlockedForAI(id) {
    if (!id) return false;
    const clean = String(id).replace(/@.*$/, "");
    return NO_AI_USERS.has(clean) || NO_AI_USERS.has(id);
  }

  // block certain users outright
  if (isUserBlockedForAI(userId)) {
    return { allowed: false, remaining: 0, reason: "blocked_user" };
  }

  const queue = await loadAIQueue();
  const today = getTodayDateStr();

  // Reset check
  if (queue.date !== today) {
    return { allowed: true, remaining: AI_QUEUE_CONFIG.MAX_PER_USER_PER_DAY, reason: null };
  }

  // Check global cap
  if (queue.stats.totalToday >= AI_QUEUE_CONFIG.MAX_AI_RESPONSES_PER_DAY) {
    return { allowed: false, remaining: 0, reason: "global_ai_limit" };
  }

  // Check per-user cap
  const userCount = queue.items.filter(
    (i) => i.userId === userId && i.status !== "expired"
  ).length;
  const remaining = AI_QUEUE_CONFIG.MAX_PER_USER_PER_DAY - userCount;

  if (remaining <= 0) {
    return { allowed: false, remaining: 0, reason: "user_limit" };
  }

  return { allowed: true, remaining, reason: null };
}

/**
 * RESERVE AI slot ATOMICALLY before calling generateAIResponse
 * This prevents race condition where limit check passes
 * but API is called multiple times before queueing
 * 
 * Returns: { reserved: boolean, reason: string|null }
 */
async function reserveAISlot(userId) {
  const NO_AI_USERS = new Set([
    "6285691964185",
  ]);
  function isUserBlockedForAI(id) {
    if (!id) return false;
    const clean = String(id).replace(/@.*$/, "");
    return NO_AI_USERS.has(clean) || NO_AI_USERS.has(id);
  }

  if (isUserBlockedForAI(userId)) {
    return { reserved: false, reason: "blocked_user" };
  }

  return withQueueLock(async () => {
    const queue = await loadAIQueue();
    const today = getTodayDateStr();

    // Reset if new day
    if (queue.date !== today) {
      queue.date = today;
      queue.items = queue.items.filter((i) => i.status === "pending");
      queue.stats = { totalToday: 0, sentToday: 0, failedToday: 0, lastProcessedAt: null };
    }

    // Check global cap
    if (queue.stats.totalToday >= AI_QUEUE_CONFIG.MAX_AI_RESPONSES_PER_DAY) {
      return { reserved: false, reason: "global_ai_limit" };
    }

    // Check per-user cap (using placeholder item to reserve slot)
    const userCount = queue.items.filter(
      (i) => i.userId === userId && i.status !== "expired"
    ).length;
    if (userCount >= AI_QUEUE_CONFIG.MAX_PER_USER_PER_DAY) {
      return { reserved: false, reason: "user_limit", showFunnyMsg: userCount === AI_QUEUE_CONFIG.MAX_PER_USER_PER_DAY };
    }

    // RESERVE: increment counter BEFORE API call
    queue.stats.totalToday++;
    await saveAIQueue(queue);

    return { reserved: true, reason: null };
  });
}

/**
 * CANCEL reservation if API fails or queue fails
 * Decrement the pre-incremented counter
 */
async function cancelAIReservation() {
  return withQueueLock(async () => {
    const queue = await loadAIQueue();
    
    if (queue.stats.totalToday > 0) {
      queue.stats.totalToday--;
      await saveAIQueue(queue);
    }
  });
}

/**
 * Get queue statistics for admin commands.
 */
async function getAIQueueStats() {
  const queue = await loadAIQueue();
  const pending = queue.items.filter((i) => i.status === "pending").length;
  const sent = queue.items.filter((i) => i.status === "sent").length;
  const failed = queue.items.filter((i) => i.status === "failed").length;

  return {
    date: queue.date,
    pending,
    sent,
    failed,
    totalToday: queue.stats.totalToday,
    sentToday: queue.stats.sentToday,
    failedToday: queue.stats.failedToday,
    lastProcessedAt: queue.stats.lastProcessedAt,
    maxPerDay: AI_QUEUE_CONFIG.MAX_AI_RESPONSES_PER_DAY,
    maxPerUser: AI_QUEUE_CONFIG.MAX_PER_USER_PER_DAY,
  };
}

/**
 * Daily reset - clear processed items, reset counters.
 * Called from midnight cron.
 */
async function resetAIQueueDaily() {
  const queue = await loadAIQueue();
  const today = getTodayDateStr();

  // Keep only pending items
  queue.items = queue.items.filter((i) => i.status === "pending");
  queue.date = today;
  queue.stats = {
    totalToday: 0,
    sentToday: 0,
    failedToday: 0,
    lastProcessedAt: null,
  };

  await saveAIQueue(queue);
  console.log("🤖 AI queue daily reset done");
}

/**
 * Clean up expired items (older than RESPONSE_MAX_AGE).
 */
async function cleanupExpiredItems() {
  const queue = await loadAIQueue();
  const now = Date.now();
  let cleaned = 0;

  for (const item of queue.items) {
    if (item.status !== "pending") continue;
    const age = now - new Date(item.createdAt).getTime();
    if (age > AI_QUEUE_CONFIG.RESPONSE_MAX_AGE) {
      item.status = "expired";
      item.processedAt = new Date().toISOString();
      item.error = "expired";
      cleaned++;
    }
  }

  if (cleaned > 0) {
    await saveAIQueue(queue);
    console.log(`🤖 Cleaned up ${cleaned} expired AI queue items`);
  }

  return cleaned;
}

// Error yang layak dicoba ulang (masalah koneksi, bukan logic error)
const RETRYABLE_ERRORS = [
  "client not ready",
  "not open",
  "connection",
  "econnrefused",
  "socket",
  "timeout",
  "disconnect",
  "stream",
];

function isRetryableError(errorMsg) {
  if (!errorMsg) return false;
  const lower = errorMsg.toLowerCase();
  return RETRYABLE_ERRORS.some((k) => lower.includes(k));
}

/**
 * Ambil item failed yang layak dicoba ulang:
 * - status === "failed"
 * - attempts < 2 (max 1x retry)
 * - error-nya tipe koneksi
 */
async function getAIRetryable(limit = 20) {
  const queue = await loadAIQueue();
  return queue.items
    .filter(
      (i) =>
        i.status === "failed" &&
        (i.attempts || 0) < 2 &&
        isRetryableError(i.error)
    )
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    .slice(0, limit);
}

/**
 * Reset item failed → pending untuk dicoba ulang.
 */
async function resetAIItemForRetry(id) {
  return withQueueLock(async () => {
    const queue = await loadAIQueue();
    const item = queue.items.find((i) => i.id === id);
    if (item && item.status === "failed") {
      item.status = "pending";
      item.error = null;
      item.processedAt = null;
      queue.stats.failedToday = Math.max(0, (queue.stats.failedToday || 0) - 1);
      await saveAIQueue(queue);
    }
  });
}

module.exports = {
  AI_QUEUE_CONFIG,
  loadAIQueue,
  queueAIResponse,
  getAIPending,
  markAIProcessed,
  canUserReceiveAI,
  reserveAISlot,
  cancelAIReservation,
  getAIQueueStats,
  resetAIQueueDaily,
  cleanupExpiredItems,
  getAIRetryable,
  resetAIItemForRetry,
  setScheduledSendAt,
};
