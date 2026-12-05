// ===============================
// DORMANT MEMBER GREETING SYSTEM
// Sapa tiap bulan, kalau bales → tagih bulan depan
// Kalau ga bales → sapa lagi bulan depan
// Sapaan masuk queue (pakai delay)
// ===============================

const fs = require("fs");
const path = require("path");
const { getNickname } = require("./nicknames");

const GREETING_STATE_PATH = path.join(__dirname, "dormant_greetings.json");
const GREETING_QUEUE_PATH = path.join(__dirname, "dormant_queue.json");

function getCurrentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() + 1}`;
}

// 100+ sapaan casual, ga ada hubungannya sama iuran
const GREETINGS = [
  "woi {nama} masih idup ga lu 😂",
  "ui {nama}, ngapain aja sekarang bro",
  "eh {nama} kemana aja lu? ilang banget",
  "bro {nama} kabar apa nih?",
  "{nama}! lu masih di kota yang sama ga sih?",
  "halo {nama}, lama ga denger kabar lu nih",
  "weh {nama} sehat kan bro?",
  "{nama} bro, kangen gua sama lu 🥲",
  "oi {nama}! hidup lu gimana sekarang?",
  "{nama} kapan kumpul lagi dah kita",
  "bro {nama}, masih kerja di tempat yang sama ga?",
  "{nama} woiii bales dong sekali kali 😂",
  "ui {nama}, gua mau tanya lu masih aktif wa kan?",
  "{nama} bro sehat? lama bgt ga ngobrol",
  "woi {nama} jangan ilang ilang dong bro",
  "{nama}! lu sibuk apa sih sekarang",
  "eh {nama} masih inget gua ga 😂",
  "bro {nama} gimana kabar keluarga?",
  "{nama} halo bro, muncul dong sekali kali",
  "weh {nama} kemana aja sih lu?",
  "{nama} bro lu ga ganti nomor kan?",
  "oi {nama}! ada kabar apa nih",
  "{nama} sehat sehat aja kan bro?",
  "ui {nama}, tumben adem banget lu",
  "bro {nama} masih di indonesia kan lu? 😂",
  "{nama} woi bales dong jangan di read doang 😭",
  "eh {nama} lu sibuk ya? santai aja bro",
  "{nama} gimana bro, enjoy ga kerja sekarang?",
  "woi {nama} jangan jadi hantu dong bro",
  "{nama} bro muncul bentar dong, sapa kek",
  "ui {nama} gua kangen ngobrol sama lu",
  "bro {nama} masih sehat walafiat kan?",
  "{nama} halo! lu ga lupa sama kita kan 😂",
  "weh {nama} gimana kabar? lama ga chat",
  "{nama} oi bro, ada cerita baru ga?",
  "eh {nama} lu masih pake nomor ini kan?",
  "bro {nama} kapan main bareng lagi",
  "{nama} woi sehat kan? semoga baik baik aja",
  "ui {nama} angkatan kangen lu bro",
  "{nama} bro jangan ilang gitu aja dong 😭",
  "woi {nama}! lu udah nikah belum sih 😂",
  "{nama} eh bro, weekend ngapain biasanya?",
  "bro {nama} masih suka begadang ga lu?",
  "{nama} ui kapan kita reuni dah",
  "weh {nama} lu sekarang dimana sih tinggalnya?",
  "{nama} bro gua penasaran lu ngapain aja",
  "oi {nama} jangan cuma jadi silent reader dong 😂",
  "{nama} halo bro, semoga lu baik baik aja",
  "woi {nama} chat balik dong sekali aja 🙏",
  "{nama} bro gimana kerja? lancar?",
  "eh {nama} lu punya ig ga sih? biar nyambung",
  "bro {nama} masih di grup kan lu?",
  "{nama} ui jangan ghosting dong bro 😂",
  "woi {nama} kabar baik kan?",
  "{nama} bro lu tau ga kita kangen lu 🥲",
  "eh {nama} lama ga denger suara lu di grup",
  "bro {nama} muncul dong walau cuma 'haha'",
  "{nama} oi sehat kan bro? semoga lancar semua",
  "woi {nama} jangan lupa sama temen lama bro",
  "{nama} ui gimana? ada update kehidupan ga?",
  "bro {nama} hidup lu gimana sih sekarang cerita dong",
  "{nama} eh bro lu masih di kota mana sekarang?",
  "woi {nama} aktif dong bro jangan tenggelam 😂",
  "{nama} bro jawab dong biar gua tenang 😭",
  "ui {nama} kita sesama angkatan masa ga nyapa",
  "{nama} woi lu kemana aja sih beneran",
  "bro {nama} gua harap lu sehat sehat aja",
  "{nama} eh kapan lu terakhir buka wa sih 😂",
  "woi {nama} ayo dong aktif lagi",
  "{nama} bro jangan cuma baca doang napa",
  "ui {nama} gua tau lu sibuk tapi bales dong",
  "{nama} oi bro satu kata aja biar tau lu hidup 😂",
  "weh {nama} lu baik baik aja kan? khawatir nih",
  "{nama} bro halo dari angkatan, jangan lupa kita ya",
  "woi {nama} masih kerja di tempat lama?",
  "{nama} ui lu ga pindah nomor kan bro?",
  "bro {nama} ayo cerita dikit kehidupan lu",
  "{nama} eh bro kita kangen nongkrong bareng lu",
  "woi {nama} lu masih di grup wa angkatan kan?",
  "{nama} bro semoga rezeki lu lancar terus ya",
  "ui {nama} jangan ilang kayak ditelan bumi dong 😂",
  "{nama} oi bro sehat? keluarga sehat?",
  "weh {nama} gua cuma mau tau kabar lu aja bro",
  "{nama} bro bales dong walau cuma emoji juga gpp 😂",
  "woi {nama} kita satu angkatan masa ga saling sapa",
  "{nama} ui gimana bro masih betah kerja?",
  "bro {nama} lu harus cerita kehidupan lu sekarang",
  "{nama} eh kapan terakhir kita ngobrol ya? lama bgt",
  "woi {nama} muncul bentar dong bro 🙏",
  "{nama} bro gua pengen tau lu baik baik aja",
  "ui {nama} ayo dong bro aktif dikit",
  "{nama} oi jangan jadi mystery man dong 😂",
  "weh {nama} lu masih di planet bumi kan 😂",
  "{nama} bro halo, cuma mau sapa aja",
  "woi {nama} semoga lu dan keluarga sehat selalu",
  "{nama} ui bro, lu udah makan belum hari ini?",
  "bro {nama} asik ga sih kerja sekarang?",
  "{nama} eh bro, ada rencana liburan ga?",
  "woi {nama} kapan terakhir lu chat di grup?",
  "{nama} bro share dong cerita lu sekarang",
  "ui {nama} gua doain lu sehat & sukses selalu bro 🙏",
  "{nama} oi jangan sungkan bro, kita temen",
  "weh {nama} gimana weekend lu biasanya?",
  "{nama} bro masih hobi yang sama ga?",
  "woi {nama} kita rindu lu di grup bro 😭",
  "{nama} ui bro ada kabar gembira ga?",
  "bro {nama} lu pasti sibuk ya, semangat bro!",
  "{nama} eh semoga hari lu menyenangkan bro",
  "woi {nama} sapa balik dong ga usah panjang 😂",
];

// ===============================
// STATE MANAGEMENT
// ===============================

function loadState() {
  try {
    if (fs.existsSync(GREETING_STATE_PATH)) {
      return JSON.parse(fs.readFileSync(GREETING_STATE_PATH, "utf-8"));
    }
  } catch (err) {
    console.error("❌ DormantGreeting load error:", err.message);
  }
  return { members: {} };
  // members: {
  //   "6281234567890": {
  //     nama: "Budi",
  //     history: [
  //       { month: "2026-3", greeting: "woi Budi...", sentAt: "...", replied: true, repliedAt: "..." },
  //       { month: "2026-4", greeting: "eh Budi...", sentAt: "...", replied: false, repliedAt: null },
  //     ],
  //     lastAction: "greeted" | "replied",  // status terakhir
  //     shouldTagih: false,  // true kalau bales sapaan → bulan depan masuk tagihan
  //   }
  // }
}

function saveState(state) {
  try {
    fs.writeFileSync(GREETING_STATE_PATH, JSON.stringify(state, null, 2));
  } catch (err) {
    console.error("❌ DormantGreeting save error:", err.message);
  }
}

// ===============================
// CORE FUNCTIONS
// ===============================

let maxConsecutiveNoReply = 2; // Stop sapa setelah 2x berturut ga bales

/**
 * Ubah limit no-reply dari luar (command/dashboard).
 * Naikkan = dormant yang ter-skip langsung aktif lagi tanpa reset.
 */
function setNoReplyLimit(limit) {
  maxConsecutiveNoReply = limit;
  console.log(`🔧 Dormant no-reply limit diubah ke ${limit}`);
}

function getNoReplyLimit() {
  return maxConsecutiveNoReply;
}

/**
 * Cek apakah member sudah disapa berturut-turut tanpa bales.
 * Kalau sudah >= maxConsecutiveNoReply, jangan DM lagi.
 */
function hasExceededNoReplyLimit(nomorWa) {
  const state = loadState();
  const member = state.members[nomorWa];
  if (!member?.history?.length) return false;

  let streak = 0;
  for (let i = member.history.length - 1; i >= 0; i--) {
    if (!member.history[i].replied) {
      streak++;
    } else {
      break;
    }
  }

  return streak >= maxConsecutiveNoReply;
}

/**
 * Cek apakah member sudah disapa BULAN INI
 */
function alreadyGreetedThisMonth(nomorWa) {
  const state = loadState();
  const member = state.members[nomorWa];
  if (!member || !member.history || member.history.length === 0) return false;
  const currentMonth = getCurrentMonth();
  return member.history.some((h) => h.month === currentMonth);
}

/**
 * Generate sapaan random untuk member, hindari duplikat dari bulan lalu
 */
function generateGreeting(nama, nomorWa) {
  const state = loadState();
  const member = state.members[nomorWa];
  const usedGreetings = member?.history?.map((h) => h.greeting) || [];

  const nick = getNickname(nama);
  let attempts = 0;
  let greeting;

  do {
    const idx = Math.floor(Math.random() * GREETINGS.length);
    greeting = GREETINGS[idx].replace(/{nama}/g, nick);
    attempts++;
  } while (usedGreetings.includes(greeting) && attempts < 20);

  return greeting;
}

/**
 * Tandai member disapa bulan ini
 */
function markGreeted(nomorWa, nama, greeting) {
  const state = loadState();
  if (!state.members[nomorWa]) {
    state.members[nomorWa] = {
      nama,
      history: [],
      lastAction: "greeted",
      shouldTagih: false,
    };
  }

  const member = state.members[nomorWa];
  member.nama = nama;
  member.lastAction = "greeted";
  member.history.push({
    month: getCurrentMonth(),
    greeting,
    sentAt: new Date().toISOString(),
    replied: false,
    repliedAt: null,
  });

  saveState(state);
  console.log(`👋 DormantGreeting: Sapa ${nama} (${nomorWa}) — cycle #${member.history.length}`);
}

/**
 * Tandai member bales sapaan
 * → Set shouldTagih = true, bulan depan masuk queue tagihan
 */
function markReplied(nomorWa) {
  const cleanNomor = nomorWa.replace(/@s\.whatsapp\.net$/, "");
  const state = loadState();
  const member = state.members[cleanNomor];
  if (!member) return false;

  // Mark latest greeting as replied
  const latest = member.history[member.history.length - 1];
  if (latest && !latest.replied) {
    latest.replied = true;
    latest.repliedAt = new Date().toISOString();
  }

  member.lastAction = "replied";
  member.shouldTagih = true; // bulan depan boleh ditagih
  saveState(state);
  console.log(`✅ DormantGreeting: ${member.nama} (${nomorWa}) bales! → shouldTagih = true`);
  return true;
}

/**
 * Cek apakah member punya sapaan pending (belum bales bulan ini)
 */
function isPendingReply(nomorWa) {
  const cleanNomor = nomorWa.replace(/@s\.whatsapp\.net$/, "");
  const state = loadState();
  const member = state.members[cleanNomor];
  if (!member || !member.history || member.history.length === 0) return false;
  const latest = member.history[member.history.length - 1];
  return latest && !latest.replied;
}

/**
 * Cek apakah member ini harusnya ditagih (bales sapaan bulan LALU)
 * Dipanggil pas refreshDMQueue untuk include ke tagihan
 * Kalau balesnya bulan ini, tunggu bulan depan baru ditagih
 */
function shouldBeTagihed(nomorWa) {
  const state = loadState();
  const member = state.members[nomorWa];
  if (!member?.shouldTagih) return false;

  // Cek kapan balesnya — kalau bulan ini, belum waktunya ditagih
  const latest = member.history?.[member.history.length - 1];
  if (latest?.replied && latest.repliedAt) {
    const repliedMonth = latest.repliedAt.substring(0, 7); // "2026-03"
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    if (repliedMonth === currentMonth) return false; // bales bulan ini, tagih bulan depan
  }

  return true;
}

/**
 * Reset shouldTagih setelah dimasukkan ke queue tagihan
 */
function clearTagihFlag(nomorWa) {
  const state = loadState();
  const member = state.members[nomorWa];
  if (member) {
    member.shouldTagih = false;
    saveState(state);
  }
}

/**
 * Get daftar dormant members yang perlu disapa bulan ini
 * Skip yang:
 * - Udah disapa bulan ini
 * - shouldTagih = true (lagi fase ditagih, bukan disapa)
 */
function getDormantToGreet(belumBayar) {
  const state = loadState();
  const currentMonth = getCurrentMonth();
  const toGreet = [];

  for (const member of belumBayar) {
    if (!member.nomorWa) continue;

    const existing = state.members[member.nomorWa];

    // Skip kalau udah disapa bulan ini
    if (existing?.history?.some((h) => h.month === currentMonth)) continue;

    // Skip kalau lagi fase shouldTagih (bales bulan lalu, harusnya ditagih dulu)
    if (existing?.shouldTagih) continue;

    toGreet.push(member);
  }

  return toGreet;
}

/**
 * Get members yang shouldTagih (buat ditambahkan ke DM queue)
 */
function getMembersToTagih() {
  const state = loadState();
  const result = [];
  for (const [nomorWa, member] of Object.entries(state.members)) {
    if (member.shouldTagih) {
      result.push({ nomorWa, nama: member.nama });
    }
  }
  return result;
}

/**
 * Prepare greeting untuk 1 member
 */
function prepareGreeting(nomorWa, nama) {
  if (alreadyGreetedThisMonth(nomorWa)) return null;
  if (hasExceededNoReplyLimit(nomorWa)) {
    console.log(`🛑 ${nama} sudah ${MAX_CONSECUTIVE_NO_REPLY}x disapa ga bales, stop DM`);
    return null;
  }

  const greeting = generateGreeting(nama, nomorWa);
  markGreeted(nomorWa, nama, greeting);

  return { nomorWa, nama, greeting };
}

/**
 * Get stats untuk dashboard & /sapa-stats
 */
function getStats() {
  const state = loadState();
  const members = Object.entries(state.members);
  const currentMonth = getCurrentMonth();

  let totalMembers = members.length;
  let totalGreetings = 0;
  let totalReplied = 0;
  let totalNoReply = 0;
  let shouldTagih = 0;
  let greetedThisMonth = 0;

  const details = [];

  for (const [nomorWa, member] of members) {
    const historyCount = member.history?.length || 0;
    totalGreetings += historyCount;

    const repliedCount = member.history?.filter((h) => h.replied).length || 0;
    const noReplyCount = historyCount - repliedCount;
    totalReplied += repliedCount;
    totalNoReply += noReplyCount;

    if (member.shouldTagih) shouldTagih++;

    const thisMonth = member.history?.find((h) => h.month === currentMonth);
    if (thisMonth) greetedThisMonth++;

    const latest = member.history?.[member.history.length - 1];

    details.push({
      nomorWa,
      nama: member.nama,
      totalSapaan: historyCount,
      totalBales: repliedCount,
      shouldTagih: member.shouldTagih,
      lastAction: member.lastAction,
      lastGreeting: latest?.greeting || "-",
      lastSentAt: latest?.sentAt || null,
      lastReplied: latest?.replied || false,
      lastRepliedAt: latest?.repliedAt || null,
    });
  }

  return {
    totalMembers,
    totalGreetings,
    totalReplied,
    totalNoReply,
    shouldTagih,
    greetedThisMonth,
    replyRate: totalGreetings > 0 ? Math.round((totalReplied / totalGreetings) * 100) : 0,
    currentMonth,
    details,
  };
}

/**
 * Reset member (kalau mau mulai ulang)
 */
function resetMember(nomorWa) {
  const state = loadState();
  if (state.members[nomorWa]) {
    delete state.members[nomorWa];
    saveState(state);
    return true;
  }
  return false;
}

/**
 * Reset semua member untuk cycle baru (optional, biasanya ga perlu)
 */
function resetAll() {
  saveState({ members: {} });
}

// ===============================
// PERSISTENT QUEUE (tahan restart)
// ===============================

function loadQueue() {
  try {
    if (fs.existsSync(GREETING_QUEUE_PATH)) {
      return JSON.parse(fs.readFileSync(GREETING_QUEUE_PATH, "utf-8"));
    }
  } catch (err) {
    console.error("❌ DormantQueue load error:", err.message);
  }
  return null;
}

function saveQueue(queue) {
  try {
    fs.writeFileSync(GREETING_QUEUE_PATH, JSON.stringify(queue, null, 2));
  } catch (err) {
    console.error("❌ DormantQueue save error:", err.message);
  }
}

function clearQueue() {
  try {
    if (fs.existsSync(GREETING_QUEUE_PATH)) fs.unlinkSync(GREETING_QUEUE_PATH);
  } catch {}
}

/**
 * Buat queue baru dari daftar member yang perlu disapa.
 * Setiap item: { nomorWa, nama, greeting, status: "pending"|"sent"|"failed" }
 */
function createQueue(members) {
  const items = members.map((m) => {
    // Generate greeting TANPA markGreeted — mark baru saat benar-benar terkirim
    if (alreadyGreetedThisMonth(m.nomorWa)) {
      return { nomorWa: m.nomorWa, nama: m.nama, greeting: null, status: "skipped" };
    }
    if (hasExceededNoReplyLimit(m.nomorWa)) {
      console.log(`🛑 ${m.nama} sudah ${MAX_CONSECUTIVE_NO_REPLY}x disapa ga bales, skip`);
      return { nomorWa: m.nomorWa, nama: m.nama, greeting: null, status: "skipped" };
    }
    const greeting = generateGreeting(m.nama, m.nomorWa);
    return {
      nomorWa: m.nomorWa,
      nama: m.nama,
      greeting,
      status: "pending",
    };
  });

  const queue = {
    month: getCurrentMonth(),
    createdAt: new Date().toISOString(),
    items,
    stats: { sent: 0, failed: 0, total: items.filter((i) => i.status === "pending").length },
  };
  saveQueue(queue);
  return queue;
}

/**
 * Ambil item pending berikutnya dari queue
 */
function getNextPending() {
  const queue = loadQueue();
  if (!queue) return null;
  return queue.items.find((i) => i.status === "pending") || null;
}

/**
 * Mark item sebagai sent/failed
 */
function markQueueItem(nomorWa, status) {
  const queue = loadQueue();
  if (!queue) return;
  const item = queue.items.find((i) => i.nomorWa === nomorWa && i.status === "pending");
  if (item) {
    item.status = status;
    item.processedAt = new Date().toISOString();
    if (status === "sent") {
      queue.stats.sent++;
      // Baru mark greeted di state SETELAH benar-benar terkirim
      markGreeted(nomorWa, item.nama, item.greeting);
    }
    if (status === "failed") queue.stats.failed++;
    saveQueue(queue);
  }
}

/**
 * Cek apakah queue masih ada pending
 */
function hasQueuePending() {
  const queue = loadQueue();
  if (!queue) return false;
  return queue.items.some((i) => i.status === "pending");
}

/**
 * Get queue stats
 */
function getQueueStats() {
  const queue = loadQueue();
  if (!queue) return null;
  const pending = queue.items.filter((i) => i.status === "pending").length;
  return { ...queue.stats, pending, month: queue.month };
}

module.exports = {
  alreadyGreetedThisMonth,
  hasExceededNoReplyLimit,
  setNoReplyLimit,
  getNoReplyLimit,
  generateGreeting,
  markGreeted,
  markReplied,
  isPendingReply,
  shouldBeTagihed,
  clearTagihFlag,
  getDormantToGreet,
  getMembersToTagih,
  prepareGreeting,
  getStats,
  resetMember,
  resetAll,
  getCurrentMonth,
  GREETINGS,
  // Queue functions
  loadQueue,
  createQueue,
  getNextPending,
  markQueueItem,
  hasQueuePending,
  getQueueStats,
  clearQueue,
};
