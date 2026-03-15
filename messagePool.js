// ===============================
// MESSAGE POOL DINAMIS (LIBUR, PUASA, HARI BESAR)
// Semua waktu WIB
// ===============================

// === WAKTU WIB ===
function nowWIB() {
  return new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" })
  );
}

function formatDate(date) {
  return date.toISOString().split("T")[0]; // YYYY-MM-DD
}

const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

/**
 * Format tanggal ke "Senin, 17 Agustus"
 */
function formatTanggal(date) {
  const d = new Date(date);
  return `${HARI[d.getDay()]}, ${d.getDate()} ${BULAN[d.getMonth()]}`;
}

/**
 * Hitung hari kerja yang perlu diambil cuti untuk perpanjang libur
 */
function hitungCuti(eventDate) {
  const d = new Date(eventDate);
  const day = d.getDay(); // 0=Minggu, 1=Senin, ..., 6=Sabtu

  // Strategi cuti berdasarkan hari jatuhnya libur
  const strategies = {
    0: null, // Minggu - tidak perlu cuti
    1: { // Senin - ambil Jumat sebelumnya
      cuti: 1,
      hari: "Jumat sebelumnya",
      total: 4,
      desc: "Libur Sabtu-Selasa (4 hari)"
    },
    2: { // Selasa - ambil Senin
      cuti: 1,
      hari: "Senin",
      total: 4,
      desc: "Libur Sabtu-Selasa (4 hari)"
    },
    3: { // Rabu - ambil Kamis-Jumat atau Senin-Selasa
      cuti: 2,
      hari: "Kamis-Jumat",
      total: 5,
      desc: "Libur Rabu-Minggu (5 hari)"
    },
    4: { // Kamis - ambil Jumat
      cuti: 1,
      hari: "Jumat",
      total: 4,
      desc: "Libur Kamis-Minggu (4 hari)"
    },
    5: { // Jumat - ambil Kamis atau Senin
      cuti: 1,
      hari: "Kamis sebelumnya",
      total: 4,
      desc: "Libur Kamis-Minggu (4 hari)"
    },
    6: null, // Sabtu - sudah weekend
  };

  return strategies[day];
}

// ===============================
// DATA EVENT 2026 (dengan info lengkap)
// ===============================
const EVENTS = {
  2026: [
    {
      date: "2026-01-01",
      title: "Tahun Baru 2026",
      type: "libur",
      emoji: "🎆",
    },
    {
      date: "2026-01-16",
      title: "Isra Miraj",
      type: "hari_besar",
      emoji: "🌙",
    },
    {
      date: "2026-02-17",
      title: "Imlek 2577",
      type: "libur",
      emoji: "🧧",
    },
    {
      date: "2026-02-19",
      title: "Awal Ramadan",
      type: "puasa",
      emoji: "🌙",
      note: "Jadwal bisa bergeser 1-2 hari",
    },
    {
      date: "2026-03-19",
      title: "Nyepi",
      type: "libur",
      emoji: "🕯️",
    },
    {
      date: "2026-03-21",
      title: "Idul Fitri 1447 H",
      type: "libur",
      emoji: "🕌",
      cutiMassalStart: "2026-03-18",
      cutiMassalEnd: "2026-03-24",
    },
    {
      date: "2026-04-03",
      title: "Wafat Isa Almasih",
      type: "libur",
      emoji: "✝️",
    },
    {
      date: "2026-05-01",
      title: "Hari Buruh",
      type: "libur",
      emoji: "👷",
    },
    {
      date: "2026-05-14",
      title: "Kenaikan Isa Almasih",
      type: "libur",
      emoji: "✝️",
    },
    {
      date: "2026-05-27",
      title: "Idul Adha 1447 H",
      type: "libur",
      emoji: "🐐",
    },
    {
      date: "2026-05-31",
      title: "Waisak 2570",
      type: "libur",
      emoji: "☸️",
    },
    {
      date: "2026-06-01",
      title: "Hari Lahir Pancasila",
      type: "libur",
      emoji: "🇮🇩",
    },
    {
      date: "2026-06-16",
      title: "Tahun Baru Islam 1448 H",
      type: "hari_besar",
      emoji: "🌙",
    },
    {
      date: "2026-08-17",
      title: "HUT RI ke-81",
      type: "libur",
      emoji: "🇮🇩",
    },
    {
      date: "2026-08-25",
      title: "Maulid Nabi",
      type: "hari_besar",
      emoji: "🌙",
    },
    {
      date: "2026-12-25",
      title: "Natal",
      type: "libur",
      emoji: "🎄",
    },
    {
      date: "2026-12-31",
      title: "Malam Tahun Baru 2027",
      type: "libur",
      emoji: "🎆",
    },
  ],
};

/**
 * Generate message berdasarkan event dan sisa hari
 */
function generateEventMessage(event, daysLeft) {
  const eventDate = new Date(event.date);
  const tanggal = formatTanggal(event.date);
  const cutiInfo = hitungCuti(event.date);

  let msg = `${event.emoji} *${event.title}*\n`;
  msg += `📅 ${tanggal} (H-${daysLeft})\n`;

  // Tambah info cuti jika applicable
  if (event.type === "libur" && cutiInfo && daysLeft >= 3) {
    msg += `\n💡 *Tips Cuti:*\n`;
    msg += `Ambil cuti ${cutiInfo.cuti} hari (${cutiInfo.hari})\n`;
    msg += `→ ${cutiInfo.desc}`;
  }

  // Khusus Lebaran - info cuti bersama
  if (event.cutiMassalStart) {
    msg += `\n\n📢 *Cuti Bersama:*\n`;
    msg += `${formatTanggal(event.cutiMassalStart)} - ${formatTanggal(event.cutiMassalEnd)}`;
  }

  // Note tambahan jika ada
  if (event.note) {
    msg += `\n\n⚠️ ${event.note}`;
  }

  return msg;
}

/**
 * Get upcoming event dengan info lengkap
 * Returns object dengan message dan metadata
 */
function getUpcomingEvent() {
  const now = nowWIB();
  const today = new Date(formatDate(now));
  const year = now.getFullYear();

  const events = EVENTS[year];
  if (!events) {
    console.log(`⚠️ Events untuk tahun ${year} belum tersedia`);
    return null;
  }

  // Cari event dalam range H-7 sampai H-1
  for (const event of events) {
    const eventDate = new Date(event.date);
    const diffDays = Math.ceil((eventDate - today) / (1000 * 60 * 60 * 24));

    // H-7 sampai H-1
    if (diffDays >= 1 && diffDays <= 7) {
      return {
        message: generateEventMessage(event, diffDays),
        event: event,
        daysLeft: diffDays,
      };
    }
  }

  return null;
}

/**
 * Get event yang jatuh tepat H-3 (untuk pengiriman prioritas tanpa nunggu cooldown)
 */
function getH3Event() {
  const now = nowWIB();
  const today = new Date(formatDate(now));
  const year = now.getFullYear();

  const events = EVENTS[year];
  if (!events) return null;

  for (const event of events) {
    const eventDate = new Date(event.date);
    const diffDays = Math.ceil((eventDate - today) / (1000 * 60 * 60 * 24));

    if (diffDays === 3) {
      return {
        message: generateEventMessage(event, diffDays),
        event: event,
        key: event.date, // "YYYY-MM-DD" — dipakai sebagai dedup key
      };
    }
  }

  return null;
}

/**
 * Get next event (untuk info)
 */
function getNextEvent() {
  const now = nowWIB();
  const today = new Date(formatDate(now));
  const year = now.getFullYear();

  const events = EVENTS[year];
  if (!events) return null;

  for (const event of events) {
    const eventDate = new Date(event.date);
    const diffDays = Math.ceil((eventDate - today) / (1000 * 60 * 60 * 24));

    if (diffDays > 0) {
      return {
        event: event,
        daysLeft: diffDays,
        tanggal: formatTanggal(event.date),
      };
    }
  }

  return null;
}

// ===============================
// MESSAGE POOL SEPI RINGAN
// ===============================
function getSepiRingan() {
  const base = [
    "Imam mana imam", "Fun fact: iuran jarang langsung penuh di minggu pertama.", "P Futsal", "Sepi banget cok!", "-P Info Lemburan",
  ];

  const upcoming = getUpcomingEvent();
  if (upcoming) {
    // Prioritaskan event message
    return [upcoming.message];
  }

  return base;
}

// ===============================
// INSIGHT IURAN
// ===============================
function getInsightIuran() {
  return [
    (s) => `📊 *Update Iuran ${s.bulanFormatted}*\nProgres: ${s.progress}% (${s.sudah}/${s.totalAnggota} orang)`,
    (s) => {
      const sisa = s.totalAnggota - s.sudah;
      if (sisa <= 5) {
        return `🔥 Tinggal ${sisa} orang lagi yang belum iuran bulan ini!`;
      }
      return `📈 ${s.sudah} dari ${s.totalAnggota} alumni sudah iuran bulan ${s.bulanFormatted}.`;
    },
  ];
}

// ===============================
module.exports = {
  getSepiRingan,
  getInsightIuran,
  getUpcomingEvent,
  getNextEvent,
  getH3Event,
  formatTanggal,
  EVENTS,
};
