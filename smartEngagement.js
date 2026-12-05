// ===============================
// SMART ENGAGEMENT FEATURES
// Anti-spam, event-driven, high-impact
// ===============================

const fs = require("fs").promises;
const path = require("path");
const { getNickname } = require("./nicknames");

// ===============================
// CONFIG
// ===============================
const ENGAGEMENT_STATE_FILE = path.join(__dirname, "engagement_state.json");
const THANK_QUEUE_FILE = path.join(__dirname, "thank_queue.json");

const MILESTONES = [25, 50, 75, 90];

// ===============================
// STATE MANAGEMENT
// ===============================
async function loadEngagementState() {
  try {
    const data = await fs.readFile(ENGAGEMENT_STATE_FILE, "utf8");
    return JSON.parse(data);
  } catch {
    return {
      lastProgressSent: 0,
      earlyBirdSent: false,
      lastResetMonth: null,
      thankedUsers: [],
    };
  }
}

async function saveEngagementState(state) {
  await fs.writeFile(ENGAGEMENT_STATE_FILE, JSON.stringify(state, null, 2));
}

function getCurrentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() + 1}`;
}

async function resetMonthlyState() {
  const state = await loadEngagementState();
  const currentMonth = getCurrentMonth();
  
  if (state.lastResetMonth !== currentMonth) {
    state.lastProgressSent = 0;
    state.earlyBirdSent = false;
    state.thankedUsers = [];
    state.lastResetMonth = currentMonth;
    await saveEngagementState(state);
    console.log(`✅ Monthly engagement state reset for ${currentMonth}`);
  }
}

// ===============================
// 1. SMART PROGRESS BAR
// ===============================
async function checkAndSendProgressBar(summary, safeSendMessage, GROUP_ID) {
  await resetMonthlyState();
  
  const state = await loadEngagementState();
  const day = new Date().getDate();
  const progress = Math.round(
    (summary.sudah / (summary.sudah + summary.belum)) * 100
  );
  
  console.log(`📊 Current progress: ${progress}% (last sent at ${state.lastProgressSent}%)`);
  
  // Condition 1: Milestone reached
  const milestoneReached = MILESTONES.find(
    (m) => progress >= m && state.lastProgressSent < m
  );
  
  // Condition 2: Deadline approaching + low progress
  const isDeadlineWeek = day >= 20 && day <= 26;
  const isLowProgress = progress < 70;
  const needsUrgentPush = isDeadlineWeek && isLowProgress && state.lastProgressSent < 60;
  
  if (milestoneReached) {
    console.log(`🎯 Milestone reached: ${milestoneReached}%`);
    await sendProgressMilestone(progress, summary, safeSendMessage, GROUP_ID);
    state.lastProgressSent = milestoneReached;
    await saveEngagementState(state);
    return true;
  } else if (needsUrgentPush) {
    console.log(`🚨 Urgent push needed (day ${day}, progress ${progress}%)`);
    await sendUrgentReminder(day, progress, summary, safeSendMessage, GROUP_ID);
    state.lastProgressSent = 60; // Mark as sent
    await saveEngagementState(state);
    return true;
  }
  
  console.log("⏭️ No progress message needed");
  return false;
}

async function sendProgressMilestone(progress, summary, safeSendMessage, GROUP_ID) {
  // --- Static message (hemat token AI) ---
  let text = null;
  {
    const filled = Math.floor(progress / 5);
    const empty = 20 - filled;
    const bar = "█".repeat(filled) + "░".repeat(empty);

    let emoji = "";
    let title = "";
    let encouragement = "";

    if (progress >= 90) {
      emoji = "🔥";
      title = "Hampir Selesai!";
      encouragement = "Sedikit lagi beres. Yuk dituntaskan bareng 🙌";
    } else if (progress >= 75) {
      emoji = "🎯";
      title = "Udah Deket Nih";
      encouragement = "Tinggal dorong dikit lagi biar kelar 💪";
    } else if (progress >= 50) {
      emoji = "💪";
      title = "Progres Bagus";
      encouragement = "Udah setengah jalan. Lanjut pelan-pelan aja 🚀";
    } else {
      emoji = "📊";
      title = "Masih Jalan Terus";
      encouragement = "Masih proses, pelan tapi pasti ya 🙏";
    }

    text = `
${emoji} *${title}*

📌 Progres ini menunjukkan persentase anggota yang sudah bayar iuran bulan ini.

${bar} ${progress}%

✅ ${summary.sudah} sudah bayar
⏳ ${summary.belum} masih menunggu

${encouragement}


    `.trim();
  }

  await safeSendMessage(GROUP_ID, text, {
    type: "group",
    mode: "scheduled",
  });

  console.log(`✅ Progress milestone sent: ${progress}%`);
}


async function sendUrgentReminder(day, progress, summary, safeSendMessage, GROUP_ID) {
  const daysLeft = 27 - day;
  const now = new Date();
  const bulanName = now.toLocaleString("id-ID", { month: "long", timeZone: "Asia/Jakarta" });

  // --- Static message (hemat token AI) ---
  const text = `
⏰ *REMINDER*

Progress iuran bulan ini: ${progress}%

⏳ Sisa waktu: ${daysLeft} hari
❌ Yang belum: ${summary.belum} orang

Buat yang belum sempat, yuk segera diselesaikan sebelum tanggal 27 🙏

Nominal: Rp 25.000
Rekening: SEABANK 901905306899 a.n. Mufid

Terima kasih! 💚


    `.trim();

  await safeSendMessage(GROUP_ID, text, {
    type: "group",
    mode: "scheduled",
  });

  console.log(`✅ Urgent reminder sent (day ${day})`);
}

// ===============================
// 2. SMART EARLY BIRD BADGE
// ===============================
async function checkAndSendEarlyBird(summary, safeSendMessage, GROUP_ID) {
  await resetMonthlyState();
  
  const state = await loadEngagementState();
  const day = new Date().getDate();
  
  // Only within first week and not sent yet
  if (day > 7 || state.earlyBirdSent) {
    return false;
  }
  
  // Only send if at least 5 people paid
  if (summary.sudah < 5) {
    console.log(`⏭️ Early bird: Only ${summary.sudah} paid, waiting for 5+`);
    return false;
  }
  
  console.log(`🎖️ Sending early bird badge for ${summary.sudah} people`);

  const namaList = summary.sudahList.slice(0, 10).map((s) => s.nama).join(", ");
  const now = new Date();
  const bulanName = now.toLocaleString("id-ID", { month: "long", timeZone: "Asia/Jakarta" });

  // --- Static message (hemat token AI) ---
  const message = `
🎖️ *Early Bird Minggu Pertama*

Apresiasi buat ${summary.sudah} orang yang sudah beres bayar di awal bulan 🙌

${summary.sudahList.slice(0, 10).map((s) => `✨ ${s.nama}`).join("\n")}
${summary.sudah > 10 ? `... dan ${summary.sudah - 10} lainnya` : ""}

Kebiasaan bayar lebih awal biasanya bikin iuran lebih konsisten tiap bulan. Mantap 👍

Buat yang belum, santai aja. Masih ada waktu sebelum tanggal 27 🙂


    `.trim();

  await safeSendMessage(GROUP_ID, message, {
    type: "group",
    mode: "scheduled",
  });
  
  state.earlyBirdSent = true;
  await saveEngagementState(state);
  
  console.log("✅ Early bird badge sent");
  return true;
}


// ===============================
// 3. PERSONAL PAYMENT LINK
// ===============================
function generatePaymentLink(nama, nomorWa, bulan) {
  // Option 1: Direct bank transfer link (if supported)
  const amount = 25000;
  const accountNumber = "901905306899";
  const note = encodeURIComponent(`Iuran-${bulan}-${nama}`);
  
  // SeaBank deep link (check if this works)
  // Format may vary, this is an example
  const seabankLink = `seabank://transfer?to=${accountNumber}&amount=${amount}&note=${note}`;
  
  // Option 2: Universal payment link (works for most banking apps)
  //const universalLink = `https://link.dana.id/qr/pay?amount=${amount}&note=${note}`;
  
  // Option 3: Custom payment page
  //const customLink = `https://iuran-kalpati.vercel.app/pay?user=${encodeURIComponent(nama)}&phone=${nomorWa}&month=${bulan}`;
  
  return {
    seabank: seabankLink,
    //universal: universalLink,
    //custom: customLink,
    // For now, return a formatted message with manual instructions
    manual: `
💰 *CARA BAYAR IURAN*

Nominal: Rp 25.000
Bank: SEABANK
Rekening: 901905306899
Atas nama: Mufid

Catatan transfer: Iuran-${bulan}-${nama}

📱 Tips cepat:
1. Buka app banking kamu
2. Transfer ke nomor di atas
3. Masukkan nominal Rp 25.000
4. Jangan lupa isi catatan/berita
    `.trim(),
  };
}

function getVariedMessageWithPaymentLink(nama, bulan, nomorWa, context = {}) {
  const nick = getNickname(nama);
  const REK = "901905306899";
  const BANK = "SeaBank";
  const AN = "Mufid";
  const NOMINAL = "Rp 25.000";

  // 40+ variasi template nagih — dipilih random
  const templates = [
    // --- Santai / Friendly ---
    `Oi ${nick}.\n\nIuran bulan ${bulan} belum masuk di catatan gua nih.\nTotalnya ${NOMINAL} ya.\n\n${BANK}: ${REK} (a.n ${AN})\n\nKalo udah, kabari ${AN} ya biar list di grup bisa segera di-update.\n\nMakasih ya.`,

    `Halo ${nick} 👋\n\nMau ngingetin aja, iuran ${bulan} lo belum tercatat nih.\n${NOMINAL} ke ${BANK} ${REK} a.n ${AN}.\n\nKalau udah tf, info ke ${AN} ya. Makasih bro!`,

    `Yo ${nick}!\n\nBelum nemu catatan iuran ${bulan} dari lo nih.\nYuk gas ${NOMINAL} ke ${BANK} ${REK} (${AN}).\n\nNanti kabarin aja kalo udah ya 🙏`,

    `${nick}, reminder nih 😄\n\nIuran bulan ${bulan} belum keliatan di data.\n${NOMINAL} → ${BANK} ${REK} (a.n ${AN})\n\nKalo udah bayar, tinggal info ${AN} aja ya!`,

    `Hai ${nick}!\n\nCuma mau ingetin, iuran ${bulan} belum masuk nih.\nNominal ${NOMINAL}, tf ke ${BANK} ${REK} a.n ${AN}.\n\nMakasih ya, semoga rezekinya lancar terus 🤲`,

    `Bro ${nick} 🤙\n\nIni reminder iuran bulan ${bulan} ya.\nBelum tercatat di data kita nih.\n\n${BANK}: ${REK} (${AN})\nNominal: ${NOMINAL}\n\nKabarin ${AN} kalo udah ya!`,

    `${nick}, apa kabar? 😊\n\nBtw iuran bulan ${bulan} belum masuk nih di catatan.\n${NOMINAL} aja ke ${BANK} ${REK} a.n ${AN}.\n\nSantai aja, kapan sempet gas ya!`,

    `Halo ${nick}!\n\nMaaf ganggu, cuma mau remind soal iuran ${bulan}.\nBelum tercatat nih, ${NOMINAL} ke ${BANK} ${REK} (${AN}).\n\nThanks ya bro! 🙏`,

    // --- Lucu / Bercanda ---
    `${nick} sayang 😂\n\nIuran ${bulan} nya mana nih?\n${NOMINAL} ke ${BANK} ${REK} (${AN}).\n\nJangan bikin ${AN} nangis ya, gas bayar 😄`,

    `Assalamualaikum ${nick}!\n\nIni bukan penipuan ya, ini beneran nagih iuran 😂\nBulan ${bulan}, ${NOMINAL}.\n\n${BANK}: ${REK} a.n ${AN}\n\nKabarin kalo udah ya!`,

    `${nick}! Gua tau lo sibuk, tapi ${NOMINAL} doang bro 😄\n\nIuran ${bulan} belum masuk nih.\n${BANK} ${REK} (${AN})\n\nDitunggu ya, makasih!`,

    `Oi ${nick}, jangan kabur 😂\n\nIuran ${bulan} belum nih.\n${NOMINAL} → ${BANK} ${REK} a.n ${AN}\n\nGas bro, biar data kita rapi!`,

    `${nick} bro!\n\nIni bukan tagihan listrik kok, cuma iuran angkatan 😄\n${bulan}: ${NOMINAL}\n${BANK} ${REK} (${AN})\n\nMakasih ya!`,

    `Woi ${nick}! 😂\n\n${NOMINAL} doang bro, kurang dari harga kopi.\nIuran ${bulan} belum masuk nih.\n\n${BANK}: ${REK} (${AN})\nKabarin ${AN} kalo udah ya!`,

    `${nick}, gua bukan debt collector ya 😂\nTapi iuran ${bulan} belum tercatat nih.\n\n${NOMINAL} ke ${BANK} ${REK} a.n ${AN}.\n\nSemangat bayarnya!`,

    // --- Formal / Sopan ---
    `Halo ${nick},\n\nMohon maaf mengganggu. Ini reminder untuk iuran bulan ${bulan} yang belum tercatat.\n\nNominal: ${NOMINAL}\n${BANK}: ${REK}\na.n ${AN}\n\nTerima kasih atas perhatiannya 🙏`,

    `Assalamualaikum ${nick},\n\nSemoga dalam keadaan sehat. Kami ingin mengingatkan bahwa iuran bulan ${bulan} belum tercatat.\n\n${NOMINAL} ke ${BANK} ${REK} (${AN})\n\nJazakallah khairan 🤲`,

    `Salam ${nick},\n\nReminder iuran angkatan bulan ${bulan}.\nBelum tercatat di data kami.\n\nRekening: ${BANK} ${REK} a.n ${AN}\nNominal: ${NOMINAL}\n\nTerima kasih 🙏`,

    // --- Motivasi ---
    `${nick}! 💪\n\nYuk bayar iuran ${bulan}, biar angkatan kita makin solid.\n${NOMINAL} ke ${BANK} ${REK} (${AN}).\n\nKontribusi lo berarti banget buat kita semua!`,

    `Halo ${nick},\n\nIuran ${bulan} belum masuk nih. ${NOMINAL} emang kecil, tapi kalau semua kompak bayar, dampaknya gede buat angkatan kita 🤝\n\n${BANK}: ${REK} (${AN})\n\nYuk gas!`,

    `${nick}, remember: small things matter 💪\n\nIuran ${bulan} ${NOMINAL} belum tercatat.\n${BANK} ${REK} a.n ${AN}\n\nBareng-bareng biar angkatan makin kuat!`,

    // --- Pendek / To the Point ---
    `${nick}, iuran ${bulan} belum nih.\n${NOMINAL} → ${BANK} ${REK} (${AN}) 🙏`,

    `Reminder ${nick}: iuran ${bulan} ${NOMINAL}.\n${BANK} ${REK} a.n ${AN}.\nInfo ${AN} kalo udah ya 👍`,

    `${nick}! Iuran ${bulan} ${NOMINAL} belum masuk.\nRek: ${BANK} ${REK} (${AN}).\nDitunggu ya!`,

    `Bro ${nick}, ${NOMINAL} iuran ${bulan} belum nih.\n${BANK} ${REK} (${AN}). Gas! 🔥`,

    // --- Variasi lain ---
    `${nick}, belum sempet bayar iuran ${bulan}? 😊\n\nGpp, kapan aja bro. Yang penting jangan lupa ya.\n${NOMINAL} ke ${BANK} ${REK} a.n ${AN}.\n\nKabarin ${AN} kalo udah!`,

    `Hai ${nick}! Cuma mau ngecek aja.\n\nIuran ${bulan} udah bayar belum? Di data belum tercatat nih.\n${NOMINAL} ke ${BANK} ${REK} (${AN}).\n\nKalo udah, sorry ya, mungkin belum ke-update 🙏`,

    `${nick}, ini reminder otomatis dari bot ya 🤖\n\nIuran ${bulan}: ${NOMINAL}\nRek: ${BANK} ${REK} (${AN})\n\nKalo udah bayar tapi belum ke-update, langsung hubungi ${AN} aja ya!`,

    `Oi ${nick}!\n\nGua cek data, iuran ${bulan} lo belum masuk nih.\nBayarnya gampang: ${NOMINAL} ke ${BANK} ${REK} a.n ${AN}.\n\nYuk biar list-nya clean ✨`,

    `${nick} bro, sorry ganggu 🙏\n\nIuran bulan ${bulan} belum kedetect di sistem.\n${NOMINAL} ke ${BANK} ${REK} (${AN}).\n\nKalo emang udah bayar, kabarin ${AN} ya biar di-update!`,

    `Halo ${nick}!\n\nSekadar mengingatkan aja, iuran ${bulan} belum ada di catatan.\nTransfer ${NOMINAL} ke ${BANK} ${REK} a.n ${AN}.\n\nMakasih banyak ya! 🤝`,

    `${nick}! Kabar baik: iurannya cuma ${NOMINAL} 😄\nKabar "kurang" baik: belum bayar bulan ${bulan} nih.\n\n${BANK} ${REK} (${AN})\nGas bro, biar tenang!`,

    `Yo ${nick}, mumpung inget nih 😄\n\nIuran ${bulan} belum masuk data.\n${NOMINAL} → ${BANK} ${REK} (${AN})\n\nBiar gak numpuk, gas sekarang ya!`,

    `${nick}, tau ga kenapa gua chat? 😂\n\nYak bener, iuran ${bulan}.\n${NOMINAL} ke ${BANK} ${REK} a.n ${AN}.\n\nJangan di-read doang ya bro 😄`,

    `Hei ${nick}!\n\nBulan ${bulan} udah jalan, tapi iuran lo belum jalan ke rekening 😅\n${NOMINAL} → ${BANK} ${REK} (${AN})\n\nAyo semangat!`,

    `${nick}, gua harap lo gak bosen diingetin ya 😂\n\nIuran ${bulan}: ${NOMINAL}\n${BANK}: ${REK} (${AN})\n\nMakasih udah jadi bagian angkatan kita! 💪`,

    `Salam ${nick}!\n\nReminder rutin nih: iuran ${bulan} belum masuk.\n${NOMINAL} ke ${BANK} ${REK} a.n ${AN}.\n\nKalo ada kendala, chat ${AN} langsung aja ya 🙏`,

    `Bro ${nick}!\n\nIuran ${bulan} masih outstanding nih di data.\nGas ${NOMINAL} ke ${BANK} ${REK} (${AN}).\n\nBareng-bareng bayar biar angkatan makin oke! 🔥`,

    `${nick}, selamat pagi/siang/sore! ☀️\n\nMau remind soal iuran ${bulan} aja.\nBelum tercatat, ${NOMINAL} ke ${BANK} ${REK} a.n ${AN}.\n\nSemoga harinya menyenangkan ya!`,

    `Hey ${nick}!\n\nJangan lupa ya, iuran ${bulan} belum nih.\nReceh kok ${NOMINAL}, tf ke ${BANK} ${REK} (${AN}).\n\nLo the best kalo bayar hari ini 😎`,

    `${nick}! Quick reminder 📋\n\nIuran ${bulan}: ❌ Belum tercatat\nNominal: ${NOMINAL}\nRek: ${BANK} ${REK} (${AN})\n\nKabarin ${AN} setelah tf ya!`,
  ];

  // Pick random template
  const idx = Math.floor(Math.random() * templates.length);
  return templates[idx];
}

// ===============================
// 4. PERSONAL THANK YOU (with queue)
// ===============================

// --- Thank Queue I/O ---
async function loadThankQueue() {
  try {
    const data = await fs.readFile(THANK_QUEUE_FILE, "utf8");
    return JSON.parse(data);
  } catch {
    return { month: getCurrentMonth(), items: [] };
  }
}

async function saveThankQueue(queue) {
  await fs.writeFile(THANK_QUEUE_FILE, JSON.stringify(queue, null, 2));
}

// --- Detection ---
function detectNewPayers(allMembers) {
  // Return members who are "lunas" and have a nomorWa
  return allMembers.filter(
    (m) => m.status === "lunas" && m.nomorWa
  );
}

// --- Queue Builder ---
async function queueThankYouMessages(newPayers) {
  const state = await loadEngagementState();
  const queue = await loadThankQueue();
  const currentMonth = getCurrentMonth();

  // Reset queue if new month (keep pending items from cross-month edge case)
  if (queue.month !== currentMonth) {
    queue.items = queue.items.filter((item) => item.status === "pending");
    queue.month = currentMonth;
  }

  let queued = 0;

  for (const payer of newPayers) {
    const cleanNomor = payer.nomorWa.toString().replace(/[\s\-\+]/g, "");

    // Skip if already thanked this month
    if (state.thankedUsers.includes(cleanNomor)) continue;

    // Skip if already in queue
    if (queue.items.some((item) => item.nomorWa === cleanNomor)) continue;

    // Random H+1, H+2, or H+3
    const daysOffset = Math.floor(Math.random() * 3) + 1;
    const scheduledDate = new Date();
    scheduledDate.setDate(scheduledDate.getDate() + daysOffset);
    const scheduledStr = `${scheduledDate.getFullYear()}-${scheduledDate.getMonth() + 1}-${scheduledDate.getDate()}`;

    queue.items.push({
      nama: payer.nama,
      nomorWa: cleanNomor,
      detectedAt: new Date().toISOString(),
      scheduledDate: scheduledStr,
      status: "pending",
      sentAt: null,
      error: null,
    });

    // Mark as thanked to prevent re-queuing
    state.thankedUsers.push(cleanNomor);
    queued++;
  }

  await saveThankQueue(queue);
  await saveEngagementState(state);

  console.log(`✅ Thank you queue: ${queued} new items added, ${queue.items.length} total in queue`);
  return queued;
}

// --- Due Today Filter ---
function getThankYouDueToday(queue) {
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;

  // Parse date string "YYYY-M-D" for comparison
  function parseSimpleDate(str) {
    const [y, m, d] = str.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  const today = parseSimpleDate(todayStr);

  return queue.items.filter((item) => {
    if (item.status !== "pending") return false;
    const scheduled = parseSimpleDate(item.scheduledDate);
    return scheduled <= today; // <= so overdue items are also picked up
  });
}

// --- Mark Sent ---
async function markThankYouSent(nomorWa, success, error = null) {
  const queue = await loadThankQueue();
  const item = queue.items.find((i) => i.nomorWa === nomorWa);

  if (item) {
    item.status = success ? "sent" : "failed";
    item.sentAt = success ? new Date().toISOString() : null;
    item.error = error;
    await saveThankQueue(queue);
  }
}

// --- Send Thank You (composable templates: 8 greetings x 6 bodies x 5 closings = 240) ---
async function sendThankYou(payer, safeSendMessage) {
  const nick = getNickname(payer.nama);
  const greetings = [
    `Halo ${nick} 👋`,
    `Hai ${nick} 😊`,
    `Assalamualaikum ${nick}`,
    `Salam ${nick}`,
    `Hei ${nick} 👋`,
    `Hai kak ${nick}`,
    `Apa kabar ${nick} 😊`,
    `Hi ${nick}!`,
  ];

  const bodies = [
    `Terima kasih sudah bayar iuran bulan ini. Kontribusi kamu sangat berarti buat komunitas kita 🙏`,
    `Makasih banyak udah lunasin iuran. Semoga jadi amal kebaikan ya 💚`,
    `Jazakallah khairan, iuran bulan ini udah tercatat lunas. Barakallah! 🤲`,
    `Apresiasi banget karena udah bayar iuran tepat waktu. Keep it up! 💪`,
    `Iuran kamu udah masuk. Terima kasih sudah ikut berkontribusi untuk KALPATI 🙌`,
    `Alhamdulillah iuran bulan ini sudah lunas. Makasih ya udah konsisten bayar 😊`,
  ];

  const closings = [
    `Semoga berkah selalu 🙏`,
    `Terima kasih!`,
    `Jazakallah khairan 💚`,
    `Sukses terus ya!`,
    `Semoga dimudahkan selalu 🤲`,
  ];

  const greeting = greetings[Math.floor(Math.random() * greetings.length)];
  const body = bodies[Math.floor(Math.random() * bodies.length)];
  const closing = closings[Math.floor(Math.random() * closings.length)];

  const msg = `${greeting}\n\n${body}\n\n${closing}`;

  try {
    await safeSendMessage(payer.nomorWa + "@s.whatsapp.net", msg, {
      type: "dm",
      mode: "automated",
      skipQuota: true,
      requiresInitiationSlot: true,
    });

    console.log(`✅ Thank you sent to ${payer.nama}`);
    return { success: true, limitReached: false, error: null };
  } catch (err) {
    if (err?.code === "DM_INITIATION_LIMIT") {
      console.log(`🛑 Thank you pending: outbound init limit reached for ${payer.nama}`);
      return { success: false, limitReached: true, error: err.message };
    }
    console.error(`❌ Failed to thank ${payer.nama}:`, err.message);
    return { success: false, limitReached: false, error: err.message };
  }
}

async function generateHallOfFame(sheets, SPREADSHEET_ID) {
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: "Iuran!A:Z",
    });

    const rows = res.data.values || [];
    if (!rows.length) return "📊 Data spreadsheet kosong";

    const header = (rows[0] || []).map((h) => String(h).trim());

    const monthColumns = header
      .filter((h) => /^\d{4}-\d{1,2}$/.test(h))
      .sort((a, b) => {
        const [ya, ma] = a.split("-").map(Number);
        const [yb, mb] = b.split("-").map(Number);
        return ya === yb ? ma - mb : ya - yb;
      });

    if (!monthColumns.length) return "📊 Tidak ada kolom bulan ditemukan";

    // ===== BULAN TERAKHIR YANG ADA PEMBAYARAN =====
    let lastActiveMonthIndex = -1;
    for (let m = monthColumns.length - 1; m >= 0; m--) {
      const colIdx = header.indexOf(monthColumns[m]);
      const anyPaid = rows.slice(1).some(
        (row) => row[colIdx] && String(row[colIdx]).trim() !== ""
      );
      if (anyPaid) {
        lastActiveMonthIndex = m;
        break;
      }
    }

    if (lastActiveMonthIndex === -1) return "📊 Belum ada pembayaran di data";

    const activeMonths = monthColumns.slice(0, lastActiveMonthIndex + 1);

    const scores = [];

    rows.slice(1).forEach((row) => {
      const nama = row[1];
      if (!nama) return;

      let currentStreak = 0;
      let longestStreak = 0;
      let tempStreak = 0;
      let totalPaid = 0;

      activeMonths.forEach((month) => {
        const idx = header.indexOf(month);
        const paid = row[idx] && String(row[idx]).trim() !== "";

        if (paid) {
          tempStreak++;
          totalPaid++;
          if (tempStreak > longestStreak) longestStreak = tempStreak;
        } else {
          tempStreak = 0;
        }
      });

      for (let i = activeMonths.length - 1; i >= 0; i--) {
        const idx = header.indexOf(activeMonths[i]);
        const paid = row[idx] && String(row[idx]).trim() !== "";
        if (paid) currentStreak++;
        else break;
      }

      if (totalPaid > 0) {
        scores.push({ nama, currentStreak, longestStreak, totalPaid });
      }
    });

    // ===== CATEGORY 1: ACTIVE STREAK =====
    const activeLeaders = scores
      .filter((s) => s.currentStreak > 0)
      .sort((a, b) => b.currentStreak - a.currentStreak)
      .slice(0, 5);

    // ===== CATEGORY 2: ALL-TIME LEGENDS =====
    const legendLeaders = scores
      .sort((a, b) => b.longestStreak - a.longestStreak)
      .filter((s) => !activeLeaders.find((a) => a.nama === s.nama))
      .slice(0, 5);

    if (!activeLeaders.length && !legendLeaders.length) {
      return "📊 Belum ada data pembayaran";
    }

    let message = `🏆 *MVP IURAN — SI PALING KONSISTEN*\n\n`;

    if (activeLeaders.length) {
      message += `🔥 *LAGI ON FIRE*\n`;
      activeLeaders.forEach((p, i) => {
        message += `${i + 1}. ${p.nama} — ${p.currentStreak} bulan nonstop 🫡\n`;
      });
      message += `\n`;
    }

    if (legendLeaders.length) {
      message += `🧱 *LEGEND SEPANJANG MASA*\n`;
      legendLeaders.forEach((p, i) => {
        message += `${i + 1}. ${p.nama} — Rekor ${p.longestStreak} bulan 💪\n`;
      });
      message += `\n`;
    }

    message += `Salut buat yang konsisten bayar tiap bulan! Kalian emang beda 👏`;

    return message.trim();
  } catch (err) {
    console.error("❌ Error generating Hall of Fame:", err);
    return "❌ Error generating Hall of Fame";
  }
}

module.exports = {
  checkAndSendProgressBar,
  checkAndSendEarlyBird,
  getVariedMessageWithPaymentLink,
  sendThankYou,
  generateHallOfFame,
  resetMonthlyState,
  loadEngagementState,
  loadThankQueue,
  saveThankQueue,
  detectNewPayers,
  queueThankYouMessages,
  getThankYouDueToday,
  markThankYouSent,
};
