const { google } = require("googleapis");
const path = require("path");
const { parseRupiah } = require("./utils/uang");
const T = require("./reportTemplate");
const { getNickname } = require("./nicknames");

// ===============================
// GOOGLE AUTH
// ===============================
const auth = new google.auth.GoogleAuth({
  keyFile: path.join(__dirname, "credentials.json"),
  scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
});

const SPREADSHEET_ID = "1pThkIFIaR920okUQnlDkYT0nvWNxa80UlCJx9pIztR0";

// ===============================
// UTIL WAKTU
// ===============================

/**
 * Get current time in WIB timezone
 */
function nowWIB() {
  return new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" })
  );
}

function getCurrentMonth() {
  const now = nowWIB();
  return `${now.getFullYear()}-${now.getMonth() + 1}`;
}

function getReportPhase() {
  const day = nowWIB().getDate();
  if (day <= 7) return "awal";
  if (day <= 21) return "tengah";
  return "akhir";
}

// ===============================
// TEKS LAPORAN
// ===============================
function getReportIntro(phase, bulan) {
  if (phase === "awal") {
    return `📊 LAPORAN AWAL BULAN
Periode: ${bulan}

Berikut laporan uang KALPATI dan ANGKATAN di awal bulan ini.
Data bersifat snapshot awal dan akan diperbarui pada laporan berikutnya.`;
  }

  if (phase === "tengah") {
    return `📊 LAPORAN PROGRES TENGAH BULAN
Periode: ${bulan}

Berikut update kondisi keuangan hingga pertengahan bulan.`;
  }

  return `📊 LAPORAN AKHIR BULAN
Periode: ${bulan}

Berikut laporan akhir kondisi keuangan bulan ini.
Data ini menjadi penutup akhir bulan.`;
}

function getReportClosing(phase, totalMasuk) {
  if (phase === "awal" && totalMasuk === 0) {
    return "Yuk mulai kontribusi bulan ini supaya kas angkatan bisa berjalan 🙏";
  }
  return "Terima kasih atas partisipasinya 🙏";
}

// ===============================
// DATA PENGELUARAN
// ===============================
async function getPengeluaran(sheets, bulan = null) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: "Pengeluaran!A:E",
  });

  const rows = res.data.values || [];
  let total = 0;
  let details = [];

  rows.slice(1).forEach(row => {
    if (bulan && row[0] !== bulan) return;

    const tanggal = row[1] || "-";
    const ket = row[2] || "-";
    const nominal = parseRupiah(row[3]);

    if (nominal > 0) {
      total += nominal;
      if (bulan) {
        details.push(
          `- ${tanggal} | ${ket}: Rp ${nominal.toLocaleString("id-ID")}`
        );
      }
    }
  });

  return { total, details };
}

// ===============================
// TOTAL AKUMULATIF (FIXED)
// ===============================
function getTotalIuranAll(rows, header, firstMonthIndex) {
  let total = 0;
  
  // Get all month columns (format: YYYY-M or YYYY-MM)
  const monthColumns = [];
  for (let i = firstMonthIndex; i < header.length; i++) {
    if (/^\d{4}-\d{1,2}$/.test(header[i])) {
      monthColumns.push(i);
    }
  }

  console.log(`📊 Calculating total from ${monthColumns.length} month columns`);
  
  // Sum only from month columns
  rows.slice(1).forEach(row => {
    monthColumns.forEach(colIndex => {
      const value = parseRupiah(row[colIndex]);
      if (value > 0) {
        total += value;
      }
    });
  });
  
  console.log(`💰 Total iuran calculated: Rp ${total.toLocaleString("id-ID")}`);
  return total;
}

// ===============================
// GENERATE REPORT (FIXED)
// ===============================
async function generateReport(config) {
  const client = await auth.getClient();
  const sheets = google.sheets({ version: "v4", auth: client });

  const bulan = getCurrentMonth();
  const phase = getReportPhase();
  const intro = getReportIntro(phase, bulan);

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: "Iuran!A:ZZ", // Extended range untuk support lebih dari 24 bulan
  });

  const rows = res.data.values || [];
  const header = rows[0].map(h => String(h).trim());
  const headerLower = rows[0].map(h => String(h).toLowerCase().trim());

  const bulanIndex = header.findIndex(h => h === bulan);
  const waIndex = headerLower.findIndex(h => h === "nomor_wa");
  const namaIndex = headerLower.findIndex(h => h === "nama");
  const firstMonthIndex = header.findIndex(h => /^\d{4}-\d{1,2}$/.test(h));

  if (bulanIndex === -1) {
    throw new Error(`Kolom bulan ${bulan} tidak ditemukan`);
  }
  if (waIndex === -1) {
    throw new Error("Kolom nomor_wa tidak ditemukan");
  }
  if (namaIndex === -1) {
    throw new Error("Kolom nama tidak ditemukan");
  }
  if (firstMonthIndex === -1) {
    throw new Error("Kolom bulan tidak ditemukan");
  }

  console.log(`📋 Processing report for ${bulan} (phase: ${phase})`);
  console.log(`📍 Column indices: namaIndex=${namaIndex}, waIndex=${waIndex}, bulanIndex=${bulanIndex}, firstMonthIndex=${firstMonthIndex}`);

  let sudah = [];
  let belum = [];
  let iuranBulanan = 0;

  rows.slice(1).forEach(row => {
    const nama = row[namaIndex] || "-";
    const nomorWa = row[waIndex];
    
    // FIX 1: Skip rows without phone number
    if (!nomorWa || nomorWa.trim() === "") {
      console.log(`⏭️ Skipping ${nama} (no phone number)`);
      return;
    }

    const nominal = parseRupiah(row[bulanIndex]);

    if (nominal > 0) {
      sudah.push({ nama, nomorWa });
      iuranBulanan += nominal;
    } else {
      belum.push({ nama, nomorWa });
    }
  });

  const pengeluaranBulanan = await getPengeluaran(sheets, bulan);
  const pengeluaranAll = await getPengeluaran(sheets);

  // FIX 2: Pass header to getTotalIuranAll
  const totalIuranAll = getTotalIuranAll(rows, header, firstMonthIndex);

  const saldoKas = totalIuranAll - pengeluaranAll.total;
  const sisaBulanan = iuranBulanan - pengeluaranBulanan.total;
  const totalAnggota = sudah.length + belum.length;

  console.log(`👥 Total members: ${totalAnggota} (paid: ${sudah.length}, unpaid: ${belum.length})`);
  console.log(`💵 Monthly income: Rp ${iuranBulanan.toLocaleString("id-ID")}`);
  console.log(`💸 Monthly expense: Rp ${pengeluaranBulanan.total.toLocaleString("id-ID")}`);
  console.log(`🏦 Total balance: Rp ${saldoKas.toLocaleString("id-ID")}`);

  // ===============================
  // STRATEGI TAMPILAN BELUM BAYAR
  // ===============================
  let belumSection = "";
  const formatNama = list => list.map(o => `- ${o.nama}`).join("\n");

  if (phase === "awal") {
    belumSection = `❌ Belum berkontribusi: ${belum.length} dari ${totalAnggota} alumni
(Masih awal bulan, data akan diperbarui di laporan berikutnya)`;
  } else if (phase === "tengah") {
    if (belum.length <= 10) {
      belumSection = `❌ Belum berkontribusi (${belum.length} orang):
${formatNama(belum)}`;
    } else {
      belumSection = `❌ Belum berkontribusi: ${belum.length} dari ${totalAnggota} alumni
(Detail akan ditampilkan di laporan akhir bulan)`;
    }
  } else {
    belumSection = belum.length
      ? `❌ Belum berkontribusi (${belum.length} orang):
${formatNama(belum)}`
      : "🎉 Seluruh alumni sudah berkontribusi bulan ini. Terima kasih 🙏";
  }

  const closingMessage = getReportClosing(phase, iuranBulanan);

  return {
    text: [
      intro,
      T.separator(),
      T.ringkasan({
        total: totalAnggota,
        sudah: sudah.length,
        belum: belum.length,
      }),
      T.separator(),
      T.belumSection({
        phase,
        belum,
        total: totalAnggota,
      }),
      T.separator(),
      T.kasBulanan({
        masuk: iuranBulanan,
        keluar: pengeluaranBulanan,
        sisa: sisaBulanan,
      }),
      T.separator(),
      T.kasTotal({
        totalIuran: totalIuranAll,
        totalKeluar: pengeluaranAll.total,
        saldo: saldoKas,
      }),
      T.separator(),
      T.footer({ closing: closingMessage }),
    ].join("\n\n"),
    
    sudah,
    belum,
    meta: { bulan, phase },
  };
}

// ===============================
function getReportMeta() {
  return {
    bulan: getCurrentMonth(),
    phase: getReportPhase(),
    day: new Date().getDate(),
  };
}

module.exports = {
  generateReport,
  getReportMeta,
};