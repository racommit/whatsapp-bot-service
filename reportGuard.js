const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "reportLock.json");

function load() {
  if (!fs.existsSync(FILE)) {
    fs.writeFileSync(FILE, "{}");
  }
  return JSON.parse(fs.readFileSync(FILE));
}

function save(data) {
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

function getCurrentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() + 1}`;
}

function getReportPhase() {
  const day = new Date().getDate();
  if (day <= 7) return "awal";
  if (day <= 21) return "tengah";
  return "akhir";
}

function canSendReport() {
  const month = getCurrentMonth();
  const phase = getReportPhase();
  const key = `${month}_${phase}`;

  const data = load();

  if (data[key]) {
    return { allowed: false, key, reason: 'already_sent_this_phase' };
  }

  data[key] = {
    sentAt: new Date().toISOString(),
  };

  save(data);
  return { allowed: true, key };
}

module.exports = { canSendReport };
