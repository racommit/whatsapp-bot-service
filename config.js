const { google } = require("googleapis");
const path = require("path");

const auth = new google.auth.GoogleAuth({
  keyFile: path.join(__dirname, "credentials.json"),
  scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
});

const SPREADSHEET_ID = "1pThkIFIaR920okUQnlDkYT0nvWNxa80UlCJx9pIztR0";

async function getConfig() {
  const client = await auth.getClient();
  const sheets = google.sheets({ version: "v4", auth: client });

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: "Config!A:B",
  });

  const rows = res.data.values || [];
  const config = {};

  rows.slice(1).forEach(row => {
    let value = row[1];

    if (typeof value === "string") {
      if (value.toUpperCase() === "TRUE") value = true;
      else if (value.toUpperCase() === "FALSE") value = false;
      else if (!isNaN(value)) value = Number(value);
    }

    config[row[0]] = value;
  });

  return config;
}

module.exports = { getConfig };
