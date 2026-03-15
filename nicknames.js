const fs = require("fs");
const path = require("path");

const NICKNAMES_FILE = path.join(__dirname, "nicknames.json");

let cache = null;
let lastMtime = 0;

function loadNicknames() {
  try {
    const stat = fs.statSync(NICKNAMES_FILE);
    if (cache && stat.mtimeMs === lastMtime) return cache;

    const data = JSON.parse(fs.readFileSync(NICKNAMES_FILE, "utf8"));
    cache = data;
    lastMtime = stat.mtimeMs;
    return data;
  } catch {
    return {};
  }
}

function getNickname(fullName) {
  if (!fullName) return fullName;
  const map = loadNicknames();
  const nick = map[fullName.trim()];
  if (nick) return nick;

  // Fallback: first name
  const parts = fullName.trim().split(/\s+/);
  return parts[0];
}

// Daftar nama perempuan (29 orang, sisanya laki-laki)
const FEMALE_NAMES = new Set([
  "Heny Apsari Winagari",
  "Ismi Cahyani",
  "Ranti Yulia Wandari",
  "Sepia Ayu Prihatini",
  "Zefanya Ardhianti Purna Murti",
  "Dessy Ramadhani Putri",
  "Dewi Rahmawati Riskila",
  "Diba Aliya Faradilla",
  "Intan Pandini",
  "LALA",
  "Margareta Shinta Herawati",
  "Meilana Putri Andini",
  "Nabila Putriardyana Cinta",
  "Raina Putri Ramandha",
  "Septiana Mega Anggraini",
  "Shafa Davina Ferriany",
  "Yeni Marlina Siregar",
  "Aliya Maulidiah",
  "Ananda Jihan Salsabila",
  "Anis Sastia Ayu",
  "Anisa Triya Nur Adibah",
  "Eva Puspita Sari",
  "Frettycia Natan",
  "Imelia Wulan Sagita",
  "Justika Desi Lestari",
  "Kinanti Dwi Nurjanah",
  "Sukma Nur Mala Sari",
  "Yuliati",
  "Alfi Dwiyanti Rahayu",
]);

function getGender(fullName) {
  if (!fullName) return "M";
  return FEMALE_NAMES.has(fullName.trim()) ? "F" : "M";
}

module.exports = { getNickname, getGender };
