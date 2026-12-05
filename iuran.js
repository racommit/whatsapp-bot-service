const { google } = require("googleapis");
const path = require("path");
const { parseRupiah } = require("./utils/uang");
const { getNickname, getGender } = require("./nicknames");

// ===============================
// CONFIG
// ===============================
const SPREADSHEET_ID = "1pThkIFIaR920okUQnlDkYT0nvWNxa80UlCJx9pIztR0";
const IURAN_PER_BULAN = 25_000;
const CACHE_TTL = 5 * 60 * 1000; // 5 menit cache
const SHEET_NAME = "Iuran";

// ===============================
// CACHE
// ===============================
let spreadsheetCache = null;
let cacheTimestamp = 0;

// ===============================
// AUTH
// ===============================
const auth = new google.auth.GoogleAuth({
  keyFile: path.join(__dirname, "credentials.json"),
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});

// ===============================
// UTILITIES
// ===============================

/**
 * Get current time in WIB timezone
 */
function nowWIB() {
  return new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" })
  );
}

/**
 * Get current month in YYYY-M format (WIB timezone)
 */
function getCurrentMonth() {
  const now = nowWIB();
  return `${now.getFullYear()}-${now.getMonth() + 1}`;
}

/**
 * Normalisasi label bulan "YYYY-M" (buang leading zero pada bulan)
 * biar "2027-02" dan "2027-2" dianggap sama.
 */
function normalizeMonthLabel(raw) {
  const m = String(raw || "").trim().match(/^(\d{4})-(\d{1,2})$/);
  if (!m) return null;
  return `${m[1]}-${parseInt(m[2], 10)}`;
}

/**
 * Ambil kolom-kolom bulan dari header, satu kolom per bulan unik.
 * Melindungi dari header bulan duplikat/salah-label (mis. "2026-2" ketulis
 * dua kali) supaya pembayaran TIDAK terhitung ganda. Kalau ada duplikat,
 * kolom yang berisi nominal > 0 diprioritaskan, sisanya diabaikan + di-log.
 *
 * @param {string[]} header - baris header spreadsheet
 * @param {string[]} [row]  - baris anggota (opsional, untuk pilih kolom berisi nilai)
 * @returns {{index:number, month:string}[]} kolom bulan unik, terurut kronologis
 */
function resolveMonthColumns(header, row = null) {
  const byMonth = new Map(); // month -> [indices]
  header.forEach((h, i) => {
    const month = normalizeMonthLabel(h);
    if (!month) return;
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month).push(i);
  });

  const cols = [];
  for (const [month, indices] of byMonth) {
    let chosen = indices[0];
    if (indices.length > 1) {
      console.warn(
        `⚠️ Header bulan duplikat: "${month}" muncul di ${indices.length} kolom (index ${indices.join(", ")}). ` +
        `Hanya dihitung sekali untuk mencegah double-count. Perbaiki label kolom di spreadsheet.`
      );
      if (row) {
        const withVal = indices.find(idx => {
          try { return parseRupiah(row[idx] || "") > 0; } catch (_) { return false; }
        });
        if (withVal !== undefined) chosen = withVal;
      }
    }
    cols.push({ index: chosen, month });
  }

  cols.sort((a, b) => {
    const [ay, am] = a.month.split("-").map(Number);
    const [by, bm] = b.month.split("-").map(Number);
    return ay - by || am - bm;
  });
  return cols;
}

/**
 * Normalize string untuk comparison
 */
function normalizeString(str) {
  if (!str) return "";
  return String(str)
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " "); // ganti multiple spaces jadi single space
}

/**
 * Check apakah bulan header valid dan <= bulan sekarang
 */
function isMonthUpToNow(bulanHeader) {
  if (!bulanHeader || typeof bulanHeader !== "string") return false;

  const parts = bulanHeader.trim().split("-");
  if (parts.length !== 2) return false;

  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);

  // Validasi range
  if (isNaN(y) || isNaN(m) || m < 1 || m > 12) return false;
  if (y < 2020 || y > 2100) return false; // sanity check

  const now = new Date();
  const currentY = now.getFullYear();
  const currentM = now.getMonth() + 1;

  return y < currentY || (y === currentY && m <= currentM);
}

/**
 * Parse bulan untuk display
 */
function formatBulan(bulanHeader) {
  try {
    const [y, m] = bulanHeader.split("-").map(Number);
    const monthNames = [
      "Januari", "Februari", "Maret", "April", "Mei", "Juni",
      "Juli", "Agustus", "September", "Oktober", "November", "Desember"
    ];
    return `${monthNames[m - 1]} ${y}`;
  } catch {
    return bulanHeader;
  }
}

/**
 * Fetch spreadsheet dengan caching
 */
async function fetchSpreadsheet(forceRefresh = false) {
  const now = Date.now();

  // Return cache jika masih valid
  if (
    !forceRefresh &&
    spreadsheetCache &&
    (now - cacheTimestamp) < CACHE_TTL
  ) {
    return spreadsheetCache;
  }

  try {
    const client = await auth.getClient();
    const sheets = google.sheets({ version: "v4", auth: client });

    // Fetch dengan range yang lebih besar (sampai kolom ZZ)
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${SHEET_NAME}!A:ZZ`,
    });

    const rows = res.data.values || [];

    if (!rows.length || rows.length < 2) {
      throw new Error("Spreadsheet kosong atau tidak ada data");
    }

    // Update cache
    spreadsheetCache = rows;
    cacheTimestamp = now;

    console.log(`✅ Spreadsheet loaded: ${rows.length} rows, ${rows[0].length} columns`);

    return rows;

  } catch (err) {
    console.error("Error fetching spreadsheet:", err.message);

    // Jika ada cache lama, gunakan itu
    if (spreadsheetCache) {
      console.warn("Using stale cache due to fetch error");
      return spreadsheetCache;
    }

    throw new Error(`Gagal mengakses Google Sheets: ${err.message}`);
  }
}

/**
 * Clear cache (untuk testing)
 */
function clearCache() {
  spreadsheetCache = null;
  cacheTimestamp = 0;
  console.log("✅ Cache cleared");
}

// ===============================
// MAIN FUNCTIONS
// ===============================

/**
 * Get iuran by nama
 */
async function getIuranByNama(keyword, forceRefresh = false) {
  try {
    if (!keyword || typeof keyword !== "string") {
      throw new Error("Keyword harus berupa string yang valid");
    }

    const rows = await fetchSpreadsheet(forceRefresh);
    const header = rows[0].map(h => String(h).toLowerCase().trim());

    // Find indices
    const namaIndex = header.indexOf("nama");
    const waIndex = header.indexOf("nomor_wa");

    if (namaIndex === -1) {
      throw new Error("Kolom 'nama' tidak ditemukan di spreadsheet");
    }

    if (waIndex === -1) {
      throw new Error("Kolom 'nomor_wa' tidak ditemukan di spreadsheet");
    }

    // Normalize keyword
    const normalizedKeyword = normalizeString(keyword);

    // Find matching row
    const matchedRow = rows.slice(1).find(r => {
      if (!r[namaIndex]) return false;
      const nama = normalizeString(r[namaIndex]);
      return nama.includes(normalizedKeyword);
    });

    if (!matchedRow) {
      throw new Error(`Nama "${keyword}" tidak ditemukan di database`);
    }

    // Process data
    let totalBayar = 0;
    let detailLines = [];
    let belumLines = [];
    let totalBulan = 0;
    let bulanKosong = 0;

    // Iterate through month columns (deduped: header bulan duplikat tidak dihitung ganda)
    for (const { index: i, month: bulan } of resolveMonthColumns(header, matchedRow)) {
      // Skip bulan yang belum sampai (bayar di muka tidak dihitung sebagai tunggakan)
      if (!isMonthUpToNow(bulan)) continue;

      totalBulan++;

      try {
        const nominal = parseRupiah(matchedRow[i] || "");

        if (nominal > 0) {
          totalBayar += nominal;
          detailLines.push(
            `- ${formatBulan(bulan)}: Rp ${nominal.toLocaleString("id-ID")}`
          );
        } else {
          bulanKosong++;
          belumLines.push(`- ${formatBulan(bulan)}: ❌ BELUM LUNAS`);
        }
      } catch (err) {
        console.warn(`Warning parsing ${bulan}:`, err.message);
        bulanKosong++;
        belumLines.push(`- ${formatBulan(bulan)}: ❌ BELUM LUNAS`);
      }
    }

    // Calculate total
    const totalSeharusnya = totalBulan * IURAN_PER_BULAN;
    const kurang = Math.max(0, totalSeharusnya - totalBayar);

    // Generate motivational message
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
    const gender = getGender(matchedRow[namaIndex]);
    const isMale = gender === "M";
    const panggilan = isMale ? "bro" : "mba";
    const mas = isMale ? "mas" : "mba";
    const raja = isMale ? "Raja" : "Ratu";
    const bang = isMale ? "bang" : "kak";

    const motivasiLunas = [
      "🔥 Lengkap dan rapi. Terima kasih sudah konsisten.",
      `🔥 Keren banget ${panggilan}, iuran lu komplit semua!`,
      "💯 Mantap jiwa! Semua lunas, zero tunggakan.",
      "🏆 Top markotop! Iuran bersih tanpa cela.",
      `⭐ Salut ${panggilan}, lu contoh yang baik buat angkatan.`,
      "🎯 Sempurna! Ga ada yang bolong satu pun.",
      `👑 ${raja} disiplin! Iuran lu bersih semua.`,
      `🫡 Lu emang bisa diandalkan ${panggilan}, semua lunas!`,
      "✅ Nol tunggakan. Begini nih yang bikin kas sehat.",
      "🙌 Terima kasih udah jadi anggota yang solid!",
      "💪 Konsisten banget, iuran ga pernah bolong.",
      `🥇 Iuran lu perfect score ${panggilan}, lanjutkan!`,
      `🤝 Makasih ya ${mas} udah selalu tepat waktu bayarnya.`,
    ];

    const motivasiSedikit = [
      "👍 Mantap. Tinggal sedikit lagi, ayo jangan lupa.",
      `👍 Hampir komplit nih ${panggilan}, tinggal dikit lagi!`,
      "💪 Udah bagus, tinggal beresin sisanya ya.",
      "📌 Dikit lagi lunas semua tuh, semangat!",
      "🙏 Tinggal nyicil sisanya aja, pasti bisa.",
      `👊 So close ${panggilan}! Yuk selesaiin biar lega.`,
      "😎 Udah oke nih, tinggal tambahin yang kurang aja.",
      "🎯 Hampir sempurna, jangan kendor ya!",
      "✨ Tinggal sentuhan akhir, bentar lagi bersih!",
      `🫡 Udah disiplin sih ${mas}, tinggal rapihin sisanya.`,
      "📝 Catatan lu udah bagus, tinggal tutup yang bolong.",
      "🤙 Santai aja, tinggal 1-2 bulan lagi kok.",
      `💡 Sisa dikit ${panggilan}, mending langsung beresin sekarang.`,
    ];

    const motivasiSedang = [
      "😬 Kurang disiplin nih. Yuk dibenahi bareng-bareng.",
      `😬 3-4 bulan bolong tuh ${panggilan}, yuk dikejar.`,
      "⚠️ Lumayan numpuk nih, ayo dicicil pelan-pelan.",
      `📉 Mulai keteter nih ${mas}, jangan ditunda lagi ya.`,
      "🙏 Yuk dong bayar, biar ga makin numpuk.",
      "😅 Tunggakan mulai nambah, ayo dibenahi.",
      `📢 Jangan lupa iurannya ya ${bang}, udah beberapa bulan nih.`,
      "💭 Mungkin lupa? Cek lagi ya, ada yang belum lunas.",
      "🤔 Hmm beberapa bulan kosong nih, ayo diisi.",
      `⏰ Waktunya catch up ${panggilan}, jangan sampe makin banyak.`,
      "📊 Udah mulai numpuk nih, yuk pelan-pelan dicicil.",
      `😶 3-4 bulan belum bayar lho ${mas}, ayo dong.`,
      "🔔 Reminder: tunggakan lu udah beberapa bulan ya.",
    ];

    const motivasiBanyak = [
      `😅 Ayo dong ${mas} kooperatif. Nanti sampeyan ninggal ga dibantu.`,
      `😅 Udah lama banget nih ga bayar ${panggilan}, ayo dong.`,
      "🚨 Tunggakan udah banyak banget, tolong diperhatiin ya.",
      `😰 Ini udah kelewatan lho ${mas}, ayo segera dicicil.`,
      `📛 Banyak banget yang bolong ${panggilan}, yuk kita beresin bareng.`,
      "🙏 Tolong bayar iurannya ya, udah numpuk banget.",
      "⚠️ Jangan diabaikan terus, iuran ini buat kepentingan bersama.",
      `😤 Ayo dong ${mas}, masa angkatan sendiri ga mau kontribusi.`,
      `💸 Kas kita butuh kontribusi lu juga ${panggilan}, jangan lupa.`,
      `📣 Iuran lu udah nunggak lama ${bang}, ayo segera ya.`,
      "😥 Udah berbulan-bulan nih, ayo jangan ditunda lagi.",
      `🆘 Tolong banget ya ${mas}, iuran udah banyak yang kosong.`,
      `🫣 Jujur udah banyak banget yang belum lunas ${panggilan}, ayo dong.`,
      "⏳ Udah lama banget, kapan mau mulai nyicil?",
      `😓 Makin lama makin numpuk lho ${mas}, mending mulai sekarang.`,
    ];

    let pesanMotivasi = "";
    if (bulanKosong > 4) {
      pesanMotivasi = pick(motivasiBanyak);
    } else if (bulanKosong === 3 || bulanKosong === 4) {
      pesanMotivasi = pick(motivasiSedang);
    } else if (bulanKosong === 1 || bulanKosong === 2) {
      pesanMotivasi = pick(motivasiSedikit);
    } else if (bulanKosong === 0) {
      pesanMotivasi = pick(motivasiLunas);
    }

    // DM Message (detailed)
    const nick = getNickname(matchedRow[namaIndex]);
    const dmMessage = `
📌 Rekap Iuran: ${nick}

📅 Rincian per Bulan:
${detailLines.length || belumLines.length
        ? [...detailLines, ...belumLines].join("\n")
        : "Belum ada iuran tercatat."
      }

💰 Total dibayar: Rp ${totalBayar.toLocaleString("id-ID")}
📊 Total seharusnya: Rp ${totalSeharusnya.toLocaleString("id-ID")}
📉 Kekurangan: Rp ${kurang.toLocaleString("id-ID")}

${pesanMotivasi}

🏦 Informasi Pembayaran:
SEABANK - Rp 25.000 / bulan
No. Rekening: 901905306899
a.n. Mufid
`.trim();

    // Group Message (safe & neutral)
    const groupMessage =
      bulanKosong > 0
        ? `
ℹ️ Informasi Iuran

Nama: ${matchedRow[namaIndex]}
Total dibayar: Rp ${totalBayar.toLocaleString("id-ID")}
Kekurangan: Rp ${kurang.toLocaleString("id-ID")}
Periode belum tercatat: ${bulanKosong} bulan

Detail lengkap telah dikirim melalui pesan pribadi.
`.trim()
        : `
ℹ️ Informasi Iuran

Nama: ${matchedRow[namaIndex]}
Total dibayar: Rp ${totalBayar.toLocaleString("id-ID")}
Status: ✅ Lunas
Seluruh periode iuran telah tercatat.

Terima kasih atas partisipasinya.
`.trim();

    return {
      nama: matchedRow[namaIndex],
      nomorWa: matchedRow[waIndex] || null,
      totalBayar,
      totalSeharusnya,
      kurang,
      totalBulan,
      bulanKosong,
      dmMessage,
      groupMessage,
    };

  } catch (err) {
    // Re-throw dengan error message yang jelas
    if (err.message.includes("tidak ditemukan")) {
      throw err; // error yang sudah jelas
    }
    throw new Error(`Gagal mengambil data iuran: ${err.message}`);
  }
}

/**
 * Search iuran by nama — return semua match (untuk web)
 * Kalau match 1: return detail lengkap
 * Kalau match > 1: return daftar nama biar user pilih
 */
async function searchIuranByNama(keyword, forceRefresh = false, exactMatch = false) {
  if (!keyword || typeof keyword !== "string") {
    throw new Error("Keyword harus berupa string yang valid");
  }

  const normalizedKeyword = normalizeString(keyword);

  const rows = await fetchSpreadsheet(forceRefresh);
  const header = rows[0].map((h) => String(h).toLowerCase().trim());
  const namaIndex = header.indexOf("nama");

  if (namaIndex === -1) {
    throw new Error("Kolom 'nama' tidak ditemukan di spreadsheet");
  }

  // Cari semua row yang match
  const matchedNames = [];
  rows.slice(1).forEach((r) => {
    if (!r[namaIndex]) return;
    const nama = normalizeString(r[namaIndex]);
    const isMatch = exactMatch
      ? (nama === normalizedKeyword)
      : nama.includes(normalizedKeyword);
    if (isMatch) {
      matchedNames.push(r[namaIndex]);
    }
  });

  if (matchedNames.length === 0) {
    throw new Error(`Nama "${keyword}" tidak ditemukan di database`);
  }

  // Kalau cuma 1 match, langsung return detail (pakai exact name)
  if (matchedNames.length === 1) {
    const detail = await getIuranByNama(matchedNames[0], forceRefresh);
    return { type: "detail", data: detail };
  }

  // Kalau > 1 match, return daftar nama
  return { type: "multiple", matches: matchedNames };
}

/**
 * Get summary untuk bulan tertentu (default: bulan ini)
 */
async function getIuranSummary(targetMonth = null, forceRefresh = false) {
  try {
    const rows = await fetchSpreadsheet(forceRefresh);
    const header = rows[0].map(h => String(h).trim());

    // Determine target month
    const bulan = targetMonth || getCurrentMonth();

    // Find month column
    const bulanIndex = header.findIndex(h => h === bulan);

    if (bulanIndex === -1) {
      console.warn(`Kolom bulan "${bulan}" tidak ditemukan`);
      return null;
    }

    // Find nama column
    const headerLower = rows[0].map(h => String(h).toLowerCase().trim());
    const namaIndex = headerLower.indexOf("nama");

    let total = 0;
    let sudah = 0;
    let belum = 0;
    let totalNominal = 0;
    const sudahList = [];
    const belumList = [];

    // Process each row
    rows.slice(1).forEach((row, idx) => {
      try {
        // Skip empty rows
        if (!row || !row[0]) return;

        const nominal = parseRupiah(row[bulanIndex] || "");
        const nama = (namaIndex !== -1 && row[namaIndex]) ? row[namaIndex] : null;

        if (nominal > 0) {
          sudah++;
          totalNominal += nominal;
          if (nama) sudahList.push({ nama, nominal });
        } else {
          belum++;
          if (nama) belumList.push({ nama });
        }

        total++;
      } catch (err) {
        console.warn(`Warning parsing row ${idx + 2}:`, err.message);
        belum++;
        total++;
      }
    });

    // Calculate progress
    const progress = total > 0
      ? Math.round((sudah / total) * 100)
      : 0;

    return {
      bulan,
      bulanFormatted: formatBulan(bulan),
      totalAnggota: total,
      sudah,
      belum,
      progress,
      total: totalNominal,
      rataRata: total > 0 ? Math.round(totalNominal / total) : 0,
      sudahList,
      belumList,
    };

  } catch (err) {
    console.error("Error in getIuranSummary:", err.message);
    return null;
  }
}

/**
 * Get iuran trend per bulan: berapa anggota yang bayar tiap bulan
 */
async function getIuranTrend(forceRefresh = false) {
  const rows = await fetchSpreadsheet(forceRefresh);
  const header = rows[0].map(h => String(h).toLowerCase().trim());

  // Ambil semua kolom bulan yang valid (format YYYY-M, termasuk future)
  const monthCols = [];
  for (let i = 0; i < header.length; i++) {
    if (/^\d{4}-\d{1,2}$/.test(header[i])) {
      monthCols.push({ index: i, bulan: header[i] });
    }
  }

  // Sort ascending (lama ke baru)
  monthCols.sort((a, b) => {
    const [ya, ma] = a.bulan.split("-").map(Number);
    const [yb, mb] = b.bulan.split("-").map(Number);
    return (ya * 12 + ma) - (yb * 12 + mb);
  });

  const labels = [];
  const paid = [];

  for (const { index, bulan } of monthCols) {
    let count = 0;
    for (const row of rows.slice(1)) {
      if (!row[0]) continue; // skip baris kosong
      try {
        const nominal = parseRupiah(row[index] || "");
        if (nominal > 0) count++;
      } catch (_) {}
    }
    labels.push(formatBulan(bulan));
    paid.push(count);
  }

  return { labels, paid };
}

/**
 * Get list semua anggota dengan status iuran bulan ini
 */
async function getAllMembersStatus(forceRefresh = false) {
  try {
    const rows = await fetchSpreadsheet(forceRefresh);
    const header = rows[0].map(h => String(h).toLowerCase().trim());

    const namaIndex = header.indexOf("nama");
    const waIndex = header.indexOf("nomor_wa");
    const bulan = getCurrentMonth();
    const bulanIndex = header.findIndex(h => h === bulan);

    if (namaIndex === -1 || waIndex === -1 || bulanIndex === -1) {
      throw new Error("Kolom tidak lengkap di spreadsheet");
    }

    const members = [];

    rows.slice(1).forEach((row, idx) => {
      try {
        if (!row[namaIndex]) return;

        const nominal = parseRupiah(row[bulanIndex] || "");

        members.push({
          nama: row[namaIndex],
          nomorWa: row[waIndex] || null,
          status: nominal > 0 ? "lunas" : "belum",
          nominal: nominal,
        });
      } catch (err) {
        console.warn(`Warning parsing row ${idx + 2}:`, err.message);
      }
    });

    return members;

  } catch (err) {
    console.error("Error in getAllMembersStatus:", err.message);
    throw err;
  }
}

/**
 * Mark iuran lunas untuk nama tertentu di bulan ini (atau bulan & nominal spesifik)
 * Return: { nama, bulan, cell } on success
 * Throw error kalau nama gak ketemu, multiple match, atau sudah lunas
 */
async function markIuranLunas(keyword, customNominal = null, targetMonth = null) {
  if (!keyword || typeof keyword !== "string") {
    throw new Error("Nama harus berupa string yang valid");
  }

  // Set nominal default
  const inputNominal = customNominal ? customNominal : IURAN_PER_BULAN;

  // Force refresh biar data terbaru
  const rows = await fetchSpreadsheet(true);
  const header = rows[0].map((h) => String(h).toLowerCase().trim());
  const headerRaw = rows[0].map((h) => String(h).trim());

  const namaIndex = header.indexOf("nama");
  if (namaIndex === -1) {
    throw new Error("Kolom 'nama' tidak ditemukan di spreadsheet");
  }

  // Cari bulan target di header (bisa bulan spesifik atau bulan ini)
  const currentMonth = targetMonth ? targetMonth : getCurrentMonth();
  const bulanIndex = headerRaw.findIndex((h) => h === currentMonth);
  if (bulanIndex === -1) {
    throw new Error(
      `Kolom bulan "${currentMonth}" belum ada di spreadsheet. Tambahin dulu ya.`
    );
  }

  // Cari semua match
  const normalizedKeyword = normalizeString(keyword);
  const matches = [];
  rows.slice(1).forEach((r, idx) => {
    if (!r[namaIndex]) return;
    const nama = normalizeString(r[namaIndex]);
    if (nama.includes(normalizedKeyword)) {
      matches.push({ nama: r[namaIndex], rowIndex: idx + 1 }); // +1 karena skip header
    }
  });

  if (matches.length === 0) {
    throw new Error(`Nama "${keyword}" tidak ditemukan di database`);
  }

  if (matches.length > 1) {
    // Cek apakah ada match yang persis sama persis (exact match)
    const exactMatchIndex = matches.findIndex(m => normalizeString(m.nama) === normalizedKeyword);

    if (exactMatchIndex !== -1) {
      // Jika ada yang sama persis, gunakan yang itu
      matches.splice(0, matches.length, matches[exactMatchIndex]);
    } else {
      const namaList = matches.map((m) => m.nama).join("\n- ");
      throw new Error(
        `Ada ${matches.length} orang yang cocok, pilih yang lebih spesifik:\n- ${namaList}`
      );
    }
  }

  const match = matches[0];
  const rowData = rows[match.rowIndex];

  // Cek apakah sudah lunas
  const currentValue = rowData[bulanIndex]
    ? String(rowData[bulanIndex]).trim()
    : "";
  if (currentValue && parseRupiah(currentValue) > 0) {
    throw new Error(
      `${match.nama} sudah lunas bulan ${formatBulan(currentMonth)} (Rp ${parseRupiah(currentValue).toLocaleString("id-ID")})`
    );
  }

  // Tulis ke spreadsheet
  const client = await auth.getClient();
  const sheets = google.sheets({ version: "v4", auth: client });

  // Convert column index ke letter (A, B, C, ... Z, AA, AB, ...)
  function colToLetter(idx) {
    let letter = "";
    let temp = idx + 1;
    while (temp > 0) {
      temp--;
      letter = String.fromCharCode(65 + (temp % 26)) + letter;
      temp = Math.floor(temp / 26);
    }
    return letter;
  }

  const colLetter = colToLetter(bulanIndex);
  const rowNumber = match.rowIndex + 1; // spreadsheet 1-indexed
  const cellAddress = `${SHEET_NAME}!${colLetter}${rowNumber}`;

  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: cellAddress,
    valueInputOption: "USER_ENTERED",
    resource: {
      values: [[inputNominal]], // Pakai nominal kustom atau default
    },
  });

  // Clear cache biar data terbaru
  clearCache();

  return {
    nama: match.nama,
    bulan: formatBulan(currentMonth),
    nominal: inputNominal,
    cell: cellAddress,
  };
}

/**
 * Get leaderboard: per-member total across ALL months
 * Returns sorted array of { nama, totalBayar, bulanBayar, bulanTotal }
 */
async function getIuranLeaderboard(forceRefresh = false) {
  const rows = await fetchSpreadsheet(forceRefresh);
  const header = rows[0].map(h => String(h).trim());
  const headerLower = header.map(h => h.toLowerCase());

  const namaIndex = headerLower.indexOf("nama");
  const waIndex = headerLower.indexOf("nomor_wa");
  if (namaIndex === -1) throw new Error("Kolom 'nama' tidak ditemukan");

  // Find all month columns (including future - members may pay ahead),
  // deduped per bulan unik supaya header duplikat tidak double-count.
  const monthCols = resolveMonthColumns(header);
  const totalBulan = monthCols.length;
  const members = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || !row[namaIndex]) continue;

    let totalBayar = 0;
    let bulanBayar = 0;

    for (const { index: colIdx } of monthCols) {
      try {
        const nominal = parseRupiah(row[colIdx] || "");
        if (nominal > 0) {
          totalBayar += nominal;
          bulanBayar++;
        }
      } catch (_) {}
    }

    members.push({
      nama: row[namaIndex],
      totalBayar,
      bulanBayar,
      bulanTotal: totalBulan,
    });
  }

  // Sort by bulanBayar desc, then totalBayar desc
  members.sort((a, b) => b.bulanBayar - a.bulanBayar || b.totalBayar - a.totalBayar);

  return { members, totalBulan };
}

// ===============================
// DORMANT DETECTION
// ===============================

/**
 * Get members yang ga bayar N bulan berturut-turut terakhir
 * @param {number} minBulan - minimal berapa bulan berturut ga bayar (default 3)
 * @returns {Array} [{ nama, nomorWa, consecutiveUnpaid }]
 */
async function getDormantMembers(minBulan = 3, forceRefresh = false) {
  try {
    const rows = await fetchSpreadsheet(forceRefresh);
    const header = rows[0].map(h => String(h).toLowerCase().trim());
    const namaIndex = header.indexOf("nama");
    const waIndex = header.indexOf("nomor_wa");

    if (namaIndex === -1 || waIndex === -1) throw new Error("Kolom tidak lengkap");

    // Get all valid month columns up to now, sorted chronologically
    const monthColumns = [];
    for (let i = waIndex + 1; i < header.length; i++) {
      if (isMonthUpToNow(header[i])) {
        monthColumns.push({ index: i, month: header[i] });
      }
    }

    const dormant = [];

    rows.slice(1).forEach(row => {
      if (!row[namaIndex]) return;
      const nomorWa = row[waIndex] || null;
      if (!nomorWa) return;

      // Count consecutive unpaid months from the latest month backwards
      let consecutive = 0;
      for (let j = monthColumns.length - 1; j >= 0; j--) {
        const nominal = parseRupiah(row[monthColumns[j].index] || "");
        if (nominal > 0) break; // paid, stop counting
        consecutive++;
      }

      if (consecutive >= minBulan) {
        dormant.push({ nama: row[namaIndex], nomorWa, consecutiveUnpaid: consecutive });
      }
    });

    return dormant;
  } catch (err) {
    console.error("Error in getDormantMembers:", err.message);
    throw err;
  }
}

// ===============================
// PROFIL ANGGOTA (Sheet1)
// ===============================
let profileCache = null;
let profileCacheTs = 0;

/**
 * Ambil profil anggota dari Sheet1: { nama, jurusan, email, status }
 * Return map keyed by normalized name untuk lookup cepat.
 */
async function getProfiles(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && profileCache && now - profileCacheTs < CACHE_TTL) {
    return profileCache;
  }

  const client = await auth.getClient();
  const sheets = google.sheets({ version: "v4", auth: client });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: "Sheet1!A:Z",
  });

  const rows = res.data.values || [];
  const map = {};
  if (rows.length >= 2) {
    const header = rows[0].map(h => String(h).toLowerCase().trim());
    const iNama = header.findIndex(h => h === "nama");
    const iJur = header.findIndex(h => h.includes("jurusan"));
    const iMail = header.findIndex(h => h.includes("mail"));
    const iStatus = header.findIndex(h => h === "status");

    rows.slice(1).forEach(r => {
      const nama = iNama >= 0 ? String(r[iNama] || "").trim() : "";
      if (!nama) return;
      map[normalizeString(nama)] = {
        nama,
        jurusan: iJur >= 0 ? String(r[iJur] || "").trim() : "",
        email: iMail >= 0 ? String(r[iMail] || "").trim() : "",
        status: iStatus >= 0 ? String(r[iStatus] || "").trim() : "",
      };
    });
  }

  profileCache = map;
  profileCacheTs = now;
  return map;
}

// ===============================
// EXPORTS
// ===============================
module.exports = {
  getProfiles,
  getIuranByNama,
  searchIuranByNama,
  markIuranLunas,
  getIuranSummary,
  getAllMembersStatus,
  getIuranTrend,
  getIuranLeaderboard,
  getDormantMembers,
  clearCache,
  getCurrentMonth,
  formatBulan,
};