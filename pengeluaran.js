const { google } = require("googleapis");
const path = require("path");
const { parseRupiah } = require("./utils/uang");

// ===============================
// CONFIG
// ===============================
const SPREADSHEET_ID = "1pThkIFIaR920okUQnlDkYT0nvWNxa80UlCJx9pIztR0";
const SHEET_NAME = "Pengeluaran";
const CACHE_TTL = 30 * 1000; // 30 detik

// ===============================
// CACHE
// ===============================
let sheetCache = null;
let cacheTimestamp = 0;

// ===============================
// AUTH
// ===============================
const auth = new google.auth.GoogleAuth({
  keyFile: path.join(__dirname, "credentials.json"),
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});

// ===============================
// HELPERS
// ===============================

function clearCache() {
  sheetCache = null;
  cacheTimestamp = 0;
}

/**
 * Fetch sheet Pengeluaran dengan caching
 */
async function fetchSheet(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && sheetCache && (now - cacheTimestamp) < CACHE_TTL) {
    return sheetCache;
  }

  const client = await auth.getClient();
  const sheets = google.sheets({ version: "v4", auth: client });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A:E`,
  });

  const rows = res.data.values || [];
  sheetCache = rows;
  cacheTimestamp = now;
  return rows;
}

/**
 * Parse row dari sheet ke object
 * Header: Bulan | Tanggal | Keterangan | Nominal | Kategori
 */
function parseRow(row, rowIndex) {
  const nominal = parseRupiah(row[3] || "");
  return {
    id: String(rowIndex), // rowIndex = spreadsheet row number (1-indexed, skip header)
    bulan: (row[0] || "").trim(),
    tanggal: (row[1] || "").trim(),
    deskripsi: (row[2] || "").trim(),
    nominal,
    kategori: (row[4] || "").trim(),
  };
}

/**
 * Convert column index ke letter
 */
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

// ===============================
// MAIN FUNCTIONS
// ===============================

/**
 * Get all pengeluaran, optionally filtered by bulan (YYYY-M format)
 */
async function getAllPengeluaran(bulan = null) {
  const rows = await fetchSheet();
  if (rows.length < 2) return [];

  const items = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || (!row[0] && !row[1] && !row[2] && !row[3])) continue; // skip empty rows
    const item = parseRow(row, i + 1); // i+1 = spreadsheet row number (1-indexed)
    if (bulan && item.bulan !== bulan) continue;
    items.push(item);
  }

  return items;
}

/**
 * Create new pengeluaran - append row ke sheet
 */
async function createPengeluaran({ deskripsi, nominal, bulan, kategori, tanggal }) {
  if (!deskripsi || typeof deskripsi !== "string" || !deskripsi.trim()) {
    throw new Error("Keterangan wajib diisi");
  }
  if (!nominal || isNaN(nominal) || Number(nominal) <= 0) {
    throw new Error("Nominal harus berupa angka positif");
  }
  if (!bulan || !/^\d{4}-\d{1,2}$/.test(bulan)) {
    throw new Error("Format bulan harus YYYY-M (contoh: 2026-3)");
  }

  // Default tanggal = hari ini
  if (!tanggal) {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, "0");
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const yyyy = now.getFullYear();
    tanggal = `${dd}/${mm}/${yyyy}`;
  }

  const client = await auth.getClient();
  const sheets = google.sheets({ version: "v4", auth: client });

  const newRow = [
    bulan,
    tanggal,
    deskripsi.trim(),
    Number(nominal),
    (kategori || "").trim(),
  ];

  await sheets.spreadsheets.values.append({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A:E`,
    valueInputOption: "USER_ENTERED",
    insertDataOption: "INSERT_ROWS",
    resource: { values: [newRow] },
  });

  clearCache();

  // Fetch ulang untuk dapet row index
  const rows = await fetchSheet(true);
  const lastIdx = rows.length; // 1-indexed row number

  return {
    id: String(lastIdx),
    bulan,
    tanggal,
    deskripsi: deskripsi.trim(),
    nominal: Number(nominal),
    kategori: (kategori || "").trim(),
  };
}

/**
 * Update pengeluaran by row ID (spreadsheet row number)
 */
async function updatePengeluaran(id, updates) {
  const rowNum = parseInt(id, 10);
  if (isNaN(rowNum) || rowNum < 2) {
    throw new Error("ID pengeluaran tidak valid");
  }

  // Fetch current data to verify row exists
  const rows = await fetchSheet(true);
  if (rowNum > rows.length) {
    throw new Error("Pengeluaran tidak ditemukan");
  }

  const currentRow = rows[rowNum - 1]; // 0-indexed
  if (!currentRow || (!currentRow[0] && !currentRow[1] && !currentRow[2] && !currentRow[3])) {
    throw new Error("Pengeluaran tidak ditemukan");
  }

  // Build updated row
  const bulan = updates.bulan !== undefined ? updates.bulan : (currentRow[0] || "").trim();
  const tanggal = updates.tanggal !== undefined ? updates.tanggal : (currentRow[1] || "").trim();
  const deskripsi = updates.deskripsi !== undefined ? updates.deskripsi.trim() : (currentRow[2] || "").trim();
  const nominal = updates.nominal !== undefined ? Number(updates.nominal) : parseRupiah(currentRow[3] || "");
  const kategori = updates.kategori !== undefined ? (updates.kategori || "").trim() : (currentRow[4] || "").trim();

  if (!deskripsi) throw new Error("Keterangan wajib diisi");
  if (isNaN(nominal) || nominal <= 0) throw new Error("Nominal harus berupa angka positif");

  const client = await auth.getClient();
  const sheets = google.sheets({ version: "v4", auth: client });

  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A${rowNum}:E${rowNum}`,
    valueInputOption: "USER_ENTERED",
    resource: {
      values: [[bulan, tanggal, deskripsi, nominal, kategori]],
    },
  });

  clearCache();

  return { id, bulan, tanggal, deskripsi, nominal, kategori };
}

/**
 * Delete pengeluaran by row ID - clear the row content
 */
async function deletePengeluaran(id) {
  const rowNum = parseInt(id, 10);
  if (isNaN(rowNum) || rowNum < 2) {
    throw new Error("ID pengeluaran tidak valid");
  }

  const rows = await fetchSheet(true);
  if (rowNum > rows.length) {
    throw new Error("Pengeluaran tidak ditemukan");
  }

  const currentRow = rows[rowNum - 1];
  if (!currentRow || (!currentRow[0] && !currentRow[1] && !currentRow[2] && !currentRow[3])) {
    throw new Error("Pengeluaran tidak ditemukan");
  }

  const deleted = parseRow(currentRow, rowNum);

  // Delete row using batchUpdate (actually delete the row, not just clear)
  const client = await auth.getClient();
  const sheets = google.sheets({ version: "v4", auth: client });

  // First get sheet ID
  const spreadsheet = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
  });
  const sheet = spreadsheet.data.sheets.find(
    (s) => s.properties.title === SHEET_NAME
  );
  if (!sheet) throw new Error("Sheet Pengeluaran tidak ditemukan");

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    resource: {
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId: sheet.properties.sheetId,
              dimension: "ROWS",
              startIndex: rowNum - 1, // 0-indexed
              endIndex: rowNum,
            },
          },
        },
      ],
    },
  });

  clearCache();
  return deleted;
}

/**
 * Get pengeluaran summary grouped by month
 */
async function getPengeluaranSummary() {
  const items = await getAllPengeluaran();
  const byMonth = {};

  for (const item of items) {
    const key = item.bulan || "unknown";
    if (!byMonth[key]) {
      byMonth[key] = { totalPengeluaran: 0, items: [] };
    }
    byMonth[key].totalPengeluaran += item.nominal;
    byMonth[key].items.push(item);
  }

  return byMonth;
}

module.exports = {
  getAllPengeluaran,
  createPengeluaran,
  updatePengeluaran,
  deletePengeluaran,
  getPengeluaranSummary,
  clearCache,
};
