const fs = require("fs").promises;
const path = require("path");
const { getNickname } = require("./nicknames");

// ===============================
// FILE STORAGE
// ===============================
const BADGE_FILE = path.join(__dirname, "badges.json");
const INTERACTION_FILE = path.join(__dirname, "user_interactions.json");

// ===============================
// BADGE TYPES
// ===============================
const BADGE_TYPES = {
  CONSISTENT_PAYER: {
    id: "consistent_payer",
    name: "🎯 Konsisten Terus",
    description: "Bayar iuran 3 bulan berturut-turut. Respect 🙏",
    points: 30,
  },
  RESPONSIVE_MEMBER: {
    id: "responsive_member",
    name: "⚡ Gercep Banget Luwh",
    description: "Aktif komunikasi dan cepat merespon bot.",
    points: 20,
  },
  HELPFUL_CONTRIBUTOR: {
    id: "helpful_contributor",
    name: "🤝 Paling Supportif",
    description: "Sering bantu teman pakai fitur !iuran.",
    points: 15,
  },
  TOP_CONTRIBUTOR: {
    id: "top_contributor",
    name: "👑 Kelaz king!",
    description: "Masuk Top 5 kontributor bulan ini.",
    points: 25,
  },
  PERFECT_YEAR: {
    id: "perfect_year",
    name: "🏆 All Year Champion",
    description: "Bayar lengkap 12 bulan. Konsistensi level dewa.",
    points: 100,
  },
};

// ===============================
// UTILITIES
// ===============================
function getCurrentMonth() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const result = `${year}-${month}`;
  console.log(`📅 Current month format: ${result}`);
  return result;
}

function getPreviousMonths(count) {
  const months = [];
  const now = new Date();
  
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  
  return months;
}

function getYearMonths() {
  const now = new Date();
  const year = now.getFullYear();
  return Array.from({ length: 12 }, (_, i) => 
    `${year}-${String(i + 1).padStart(2, "0")}`
  );
}

// ===============================
// FILE OPERATIONS
// ===============================
async function loadBadges() {
  try {
    const data = await fs.readFile(BADGE_FILE, "utf8");
    return JSON.parse(data);
  } catch {
    return { users: {}, monthly: {} };
  }
}

async function saveBadges(data) {
  try {
    await fs.writeFile(BADGE_FILE, JSON.stringify(data, null, 2));
  } catch (err) {
    console.error("Error saving badges:", err);
  }
}

async function loadInteractions() {
  try {
    const data = await fs.readFile(INTERACTION_FILE, "utf8");
    return JSON.parse(data);
  } catch {
    return {};
  }
}

async function saveInteractions(data) {
  try {
    await fs.writeFile(INTERACTION_FILE, JSON.stringify(data, null, 2));
  } catch (err) {
    console.error("Error saving interactions:", err);
  }
}

// ===============================
// USER INITIALIZATION (FIXED)
// ===============================
async function ensureUser(nomorWa, nama = null) {
  const data = await loadBadges();
  let needsSave = false;

  if (!data.users[nomorWa]) {
    data.users[nomorWa] = {
      nama: nama || nomorWa,
      badges: [],
      totalPoints: 0,
      paymentHistory: [],
      lastReset: new Date().toISOString(),
    };
    needsSave = true;
  } else if (nama && nama !== nomorWa && data.users[nomorWa].nama === nomorWa) {
    // Update nama hanya jika nama lama masih nomor WA
    data.users[nomorWa].nama = nama;
    needsSave = true;
  }

  if (needsSave) {
    await saveBadges(data);
  }

  return data.users[nomorWa];
}

// ===============================
// PAYMENT TRACKING (FIXED - Support specific month)
// ===============================
async function recordPayment(nomorWa, nama, specificMonth = null) {
  await ensureUser(nomorWa, nama);

  const data = await loadBadges();
  const month = specificMonth || getCurrentMonth();
  const user = data.users[nomorWa];

  if (!user) {
    throw new Error("User gagal diinisialisasi");
  }

  // Cegah duplikasi pembayaran
  if (!user.paymentHistory.includes(month)) {
    user.paymentHistory.push(month);
    user.paymentHistory.sort();
    await saveBadges(data);
    console.log(`💰 Payment recorded: ${nama} - ${month}`);
  } else {
    console.log(`ℹ️ Payment already exists: ${nama} - ${month}`);
  }

  // Check badges hanya untuk bulan saat ini
  const currentMonth = getCurrentMonth();
  if (month === currentMonth) {
    await checkAndAwardStreakBadge(nomorWa, nama);
    await checkAndAwardPerfectYear(nomorWa, nama);
  }

  return { success: true, message: `✅ Pembayaran ${nama} tercatat untuk ${month}` };
}

// ===============================
// BADGE CHECKING (FIXED)
// ===============================
async function checkAndAwardStreakBadge(nomorWa, nama) {
  const data = await loadBadges();
  const user = data.users[nomorWa];
  
  if (!user) return null;
  
  const last3Months = getPreviousMonths(3);
  const hasStreak = last3Months.every(m => user.paymentHistory.includes(m));
  
  if (!hasStreak) return null;
  
  const month = getCurrentMonth();
  const alreadyHas = user.badges.some(
    b => b.badgeId === BADGE_TYPES.CONSISTENT_PAYER.id && b.month === month
  );
  
  if (!alreadyHas) {
    return await awardBadge(nomorWa, nama, BADGE_TYPES.CONSISTENT_PAYER.id);
  }
  
  return null;
}

async function checkAndAwardPerfectYear(nomorWa, nama) {
  const data = await loadBadges();
  const user = data.users[nomorWa];
  
  if (!user) return null;
  
  const yearMonths = getYearMonths();
  const currentMonth = getCurrentMonth();
  const [year, monthNum] = currentMonth.split('-').map(Number);
  
  // Cek semua bulan yang sudah lewat di tahun ini
  const passedMonths = yearMonths.slice(0, monthNum);
  const hasPerfectYear = passedMonths.length === 12 && 
                         passedMonths.every(m => user.paymentHistory.includes(m));
  
  if (!hasPerfectYear) return null;
  
  // Beri badge di akhir tahun atau ketika sudah 12 bulan penuh
  const alreadyHas = user.badges.some(
    b => b.badgeId === BADGE_TYPES.PERFECT_YEAR.id && 
         b.month.startsWith(String(year))
  );
  
  if (!alreadyHas) {
    return await awardBadge(nomorWa, nama, BADGE_TYPES.PERFECT_YEAR.id);
  }
  
  return null;
}

// ===============================
// INTERACTION TRACKING (FIXED)
// ===============================
async function recordDMReply(nomorWa, nama) {
  await ensureUser(nomorWa, nama);
  
  const interactions = await loadInteractions();
  
  if (!interactions[nomorWa]) {
    interactions[nomorWa] = {
      nama,
      dmReplies: 0,
      iuranQueries: 0,
      lastActive: new Date().toISOString(),
    };
  }
  
  interactions[nomorWa].dmReplies++;
  interactions[nomorWa].lastActive = new Date().toISOString();
  
  await saveInteractions(interactions);
  
  // Award badge jika sudah 3x balas
  if (interactions[nomorWa].dmReplies >= 3) {
    await checkAndAwardResponsiveBadge(nomorWa, nama);
  }
}

async function recordIuranQuery(nomorWa, nama) {
  await ensureUser(nomorWa, nama);
  
  const interactions = await loadInteractions();
  
  if (!interactions[nomorWa]) {
    interactions[nomorWa] = {
      nama,
      dmReplies: 0,
      iuranQueries: 0,
      lastActive: new Date().toISOString(),
    };
  }
  
  interactions[nomorWa].iuranQueries++;
  interactions[nomorWa].lastActive = new Date().toISOString();
  
  await saveInteractions(interactions);
  
  // Award badge jika sudah 2x query
  if (interactions[nomorWa].iuranQueries >= 2) {
    await checkAndAwardHelpfulBadge(nomorWa, nama);
  }
}

async function checkAndAwardResponsiveBadge(nomorWa, nama) {
  const month = getCurrentMonth();
  const data = await loadBadges(); // FIXED: Reload data
  const user = data.users[nomorWa];
  
  if (!user) return null;
  
  const alreadyHas = user.badges.some(
    b => b.badgeId === BADGE_TYPES.RESPONSIVE_MEMBER.id && b.month === month
  );
  
  if (!alreadyHas) {
    return await awardBadge(nomorWa, nama, BADGE_TYPES.RESPONSIVE_MEMBER.id);
  }
  
  return null;
}

async function checkAndAwardHelpfulBadge(nomorWa, nama) {
  const month = getCurrentMonth();
  const data = await loadBadges(); // FIXED: Reload data
  const user = data.users[nomorWa];
  
  if (!user) return null;
  
  const alreadyHas = user.badges.some(
    b => b.badgeId === BADGE_TYPES.HELPFUL_CONTRIBUTOR.id && b.month === month
  );
  
  if (!alreadyHas) {
    return await awardBadge(nomorWa, nama, BADGE_TYPES.HELPFUL_CONTRIBUTOR.id);
  }
  
  return null;
}

// ===============================
// BADGE OPERATIONS (FIXED)
// ===============================
async function awardBadge(nomorWa, nama, badgeId) {
  await ensureUser(nomorWa, nama);
  
  const data = await loadBadges();
  const month = getCurrentMonth();
  const badge = Object.values(BADGE_TYPES).find(b => b.id === badgeId);

  if (!badge) {
    throw new Error(`Invalid badge ID: ${badgeId}`);
  }

  const user = data.users[nomorWa];

  // Check duplikasi badge
  const alreadyHas = user.badges.some(
    b => b.badgeId === badgeId && b.month === month
  );

  if (alreadyHas) {
    return {
      success: false,
      message: `${nama} sudah punya badge ${badge.name} bulan ini`,
    };
  }

  // Award badge
  const newBadge = {
    badgeId,
    earnedAt: new Date().toISOString(),
    month,
    points: badge.points,
  };

  user.badges.push(newBadge);
  user.totalPoints += badge.points;

  await saveBadges(data);

  return {
    success: true,
    message: `✅ ${nama} dapat badge ${badge.name} (+${badge.points} poin)`,
    badge: newBadge,
  };
}

async function calculateAndAwardTop5() {
  const data = await loadBadges();
  const interactions = await loadInteractions();
  const month = getCurrentMonth();
  
  // Scoring algorithm
  const scores = Object.entries(data.users).map(([nomorWa, user]) => {
    let score = 0;
    
    // 1. Bayar bulan ini = +50
    if (user.paymentHistory.includes(month)) {
      score += 50;
    }
    
    // 2. Responsif = +30
    const userInteraction = interactions[nomorWa];
    if (userInteraction && userInteraction.dmReplies >= 3) {
      score += 30;
    }
    
    // 3. Helpful = +20
    if (userInteraction && userInteraction.iuranQueries >= 2) {
      score += 20;
    }
    
    // 4. Streak bonus = +10
    const last3Months = getPreviousMonths(3);
    if (last3Months.every(m => user.paymentHistory.includes(m))) {
      score += 10;
    }
    
    return {
      nomorWa,
      nama: user.nama,
      score,
    };
  });
  
  // Get top 5
  const top5 = scores
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  
  if (!top5.length) {
    return { success: false, message: "Tidak ada kandidat Top 5" };
  }
  
  // Save top 5 to monthly record
  if (!data.monthly[month]) {
    data.monthly[month] = {};
  }
  
  data.monthly[month].top5 = top5.map(u => u.nomorWa);
  data.monthly[month].generatedAt = new Date().toISOString();
  await saveBadges(data);
  
  // Award badges
  const results = [];
  for (const user of top5) {
    const result = await awardBadge(
      user.nomorWa,
      user.nama,
      BADGE_TYPES.TOP_CONTRIBUTOR.id
    );
    results.push(result);
  }
  
  return {
    success: true,
    top5,
    message: `✅ ${results.filter(r => r.success).length}/${top5.length} badge diberikan`,
    results,
  };
}

// ===============================
// QUERY FUNCTIONS
// ===============================
async function getUserBadges(nomorWa) {
  const data = await loadBadges();
  const user = data.users[nomorWa];

  if (!user) {
    return {
      nama: "Unknown",
      badges: [],
      totalPoints: 0,
      monthlyBadges: [],
      monthlyPoints: 0,
      paymentHistory: [],
    };
  }

  const month = getCurrentMonth();
  const monthlyBadges = user.badges.filter(b => b.month === month);

  return {
    nama: user.nama,
    badges: user.badges,
    totalPoints: user.totalPoints,
    monthlyBadges,
    monthlyPoints: monthlyBadges.reduce((sum, b) => sum + b.points, 0),
    paymentHistory: user.paymentHistory,
  };
}

async function getLeaderboard(limit = 10) {
  const data = await loadBadges();

  const leaderboard = Object.entries(data.users)
    .map(([nomorWa, user]) => ({
      nomorWa,
      nama: user.nama,
      totalPoints: user.totalPoints,
      badgeCount: user.badges.length,
    }))
    .sort((a, b) => b.totalPoints - a.totalPoints)
    .slice(0, limit);

  return leaderboard;
}

async function getMonthlyLeaderboard(limit = 10) {
  const data = await loadBadges();
  const month = getCurrentMonth();

  const monthlyScores = Object.entries(data.users)
    .map(([nomorWa, user]) => {
      const monthlyBadges = user.badges.filter(b => b.month === month);
      const monthlyPoints = monthlyBadges.reduce((sum, b) => sum + b.points, 0);

      return {
        nomorWa,
        nama: user.nama,
        monthlyPoints,
        badgeCount: monthlyBadges.length,
      };
    })
    .filter(u => u.monthlyPoints > 0)
    .sort((a, b) => b.monthlyPoints - a.monthlyPoints)
    .slice(0, limit);

  return monthlyScores;
}

async function getBadgeDisplay(nomorWa) {
  const user = await getUserBadges(nomorWa);

  if (!user.monthlyBadges.length) {
    return `${user.nama}\n📊 Poin bulan ini: 0\n🏅 Belum ada badge`;
  }

  const badgeList = user.monthlyBadges
    .map(b => {
      const badge = Object.values(BADGE_TYPES).find(bt => bt.id === b.badgeId);
      return badge ? `  ${badge.name}` : "";
    })
    .filter(Boolean)
    .join("\n");

  return `${user.nama}
📊 Poin bulan ini: ${user.monthlyPoints}
🏆 Total poin: ${user.totalPoints}
🏅 Badge bulan ini:
${badgeList}`;
}

async function getMonthlyBadgeSummary() {
  const leaderboard = await getMonthlyLeaderboard(5);

  if (!leaderboard.length) {
    return "🏆 Belum ada badge bulan ini";
  }

  const list = leaderboard
    .map((u, i) => `${i + 1}. ${u.nama} - ${u.monthlyPoints} poin`)
    .join("\n");

  return `🏆 Top Kontributor Bulan Ini

${list}

Tetap semangat! 💪`;
}

function formatBadgesForUserMonth(user, month) {
  if (!user?.badges?.length) return "";

  const badgeIdsThisMonth = user.badges
    .filter(b => b.month === month)
    .map(b => b.badgeId);

  if (!badgeIdsThisMonth.length) return "";

  const badgeNames = badgeIdsThisMonth
    .map(id => Object.values(BADGE_TYPES).find(bt => bt.id === id)?.name)
    .filter(Boolean);

  if (!badgeNames.length) return "";

  return badgeNames.join(" ");
}

async function generateTop5Message() {
  const result = await calculateAndAwardTop5();

  if (!result.success || !result.top5.length) {
    return null;
  }

  const data = await loadBadges();
  const month = getCurrentMonth();

  const lines = result.top5.map((u, i) => {
    const userData = data.users?.[u.nomorWa];
    const badgesText = formatBadgesForUserMonth(userData, month);

    return `${i + 1}. ${u.nama}${badgesText ? `\n   🏅 ${badgesText}` : ""}`;
  });

  return `✨ Shoutout Bulan Ini

Beberapa teman yang bikin suasana grup makin solid bulan ini:

${lines.join("\n\n")}

📌 Cara cek badge kamu:
Chat bot (DM) lalu ketik:
!badges

Terima kasih sudah responsif dan bikin komunikasi lancar.`;
}

async function resetMonthlyInteractions() {
  const interactions = await loadInteractions();
  const month = getCurrentMonth();
  
  Object.keys(interactions).forEach(nomorWa => {
    interactions[nomorWa].dmReplies = 0;
    interactions[nomorWa].iuranQueries = 0;
  });
  
  await saveInteractions(interactions);
  
  return {
    success: true,
    message: `✅ Reset interactions untuk bulan ${month}`,
  };
}

// ===============================
// EXPORTS
// ===============================
module.exports = {
  BADGE_TYPES,
  
  // Payment tracking
  recordPayment,
  
  // Interaction tracking
  recordDMReply,
  recordIuranQuery,
  
  // Badge operations
  awardBadge,
  calculateAndAwardTop5,
  
  // Query functions
  getUserBadges,
  getLeaderboard,
  getMonthlyLeaderboard,
  getBadgeDisplay,
  getMonthlyBadgeSummary,
  generateTop5Message,
  
  // Reset
  resetMonthlyInteractions,
};