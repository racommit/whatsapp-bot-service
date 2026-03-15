const { google } = require("googleapis");
const path = require("path");

const SPREADSHEET_ID = "1pThkIFIaR920okUQnlDkYT0nvWNxa80UlCJx9pIztR0";
const SHEET_NAME = "BotUpdates";

const auth = new google.auth.GoogleAuth({
  keyFile: path.join(__dirname, "credentials.json"),
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});

let sheetCache = null;
let cacheTimestamp = 0;
const CACHE_TTL = 30_000;

/**
 * Pastikan sheet BotUpdates ada, kalau belum auto-create + header
 */
async function ensureSheet(sheetsClient) {
  const meta = await sheetsClient.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    fields: "sheets.properties.title",
  });

  const exists = meta.data.sheets.some(
    (s) => s.properties.title === SHEET_NAME
  );

  if (!exists) {
    await sheetsClient.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      resource: {
        requests: [
          { addSheet: { properties: { title: SHEET_NAME } } },
        ],
      },
    });

    await sheetsClient.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `${SHEET_NAME}!A1:E1`,
      valueInputOption: "RAW",
      resource: {
        values: [["Tanggal", "Judul", "Deskripsi", "Versi", "Kategori"]],
      },
    });

    console.log("✅ Sheet BotUpdates created");
  }
}

/**
 * Tambah bot update ke spreadsheet
 */
async function addBotUpdate({ judul, deskripsi, versi, kategori }) {
  const client = await auth.getClient();
  const sheets = google.sheets({ version: "v4", auth: client });

  await ensureSheet(sheets);

  const now = new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" });

  await sheets.spreadsheets.values.append({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A:E`,
    valueInputOption: "USER_ENTERED",
    resource: {
      values: [[now, judul, deskripsi, versi, kategori]],
    },
  });

  // Clear cache
  sheetCache = null;
  cacheTimestamp = 0;

  return { tanggal: now, judul, deskripsi, versi, kategori };
}

/**
 * Ambil semua bot updates
 */
async function getBotUpdates(limit = 20) {
  const now = Date.now();
  if (sheetCache && now - cacheTimestamp < CACHE_TTL) {
    return sheetCache.slice(0, limit);
  }

  const client = await auth.getClient();
  const sheets = google.sheets({ version: "v4", auth: client });

  await ensureSheet(sheets);

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A:E`,
  });

  const rows = res.data.values || [];
  if (rows.length < 2) {
    sheetCache = [];
    cacheTimestamp = now;
    return [];
  }

  // Skip header, map ke object, reverse (terbaru dulu)
  const updates = rows
    .slice(1)
    .map((r) => ({
      tanggal: r[0] || "",
      judul: r[1] || "",
      deskripsi: r[2] || "",
      versi: r[3] || "",
      kategori: r[4] || "",
    }))
    .reverse();

  sheetCache = updates;
  cacheTimestamp = now;

  return updates.slice(0, limit);
}

module.exports = { addBotUpdate, getBotUpdates };
