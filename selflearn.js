// ===============================
// SELF-LEARNING ENGINE
// Fuzzy matching, auto-learn, admin feedback
// ===============================

const fs = require("fs");
const path = require("path");

const autorespond = require("./autorespond");
const LEARNED_PATH = path.join(__dirname, "learned_responses.json");
const MISSED_PATH = path.join(__dirname, "missed_messages.json");
const PENDING_LEARN_PATH = path.join(__dirname, "pending_learn.json");
const MAX_MISSED = 200;
const SIMILARITY_THRESHOLD = 0.65;
const TFIDF_THRESHOLD = 0.4;
const AUTO_LEARN_THRESHOLD = 2; // berapa kali pesan mirip muncul sebelum auto-learn

// ===============================
// SYNONYM DICTIONARY (Indonesian)
// ===============================
const SYNONYM_GROUPS = [
  ["bayar", "transfer", "tf", "kirim", "lunasi", "setor", "lunasin"],
  ["iuran", "kas", "duit", "uang", "bayaran", "tagihan", "setoran"],
  ["kapan", "tanggal", "deadline", "batas", "waktu", "dl"],
  ["berapa", "brp", "nominal", "jumlah", "total", "harga"],
  ["cek", "check", "liat", "lihat", "status", "info", "informasi"],
  ["cara", "gimana", "gmn", "bagaimana", "how", "caranya"],
  ["belum", "blm", "gak", "ga", "tidak", "nggak", "engga", "enggak"],
  ["sudah", "udah", "udh", "dah", "already", "done"],
  ["rekening", "rek", "norek", "akun", "account", "nomer"],
  ["minta", "pengen", "ingin", "butuh", "perlu"],
  ["siapa", "sapa", "who"],
  ["halo", "hai", "hey", "hi", "hello", "hallo", "assalamualaikum"],
  ["makasih", "thanks", "thx", "tq", "trims", "tengkyu", "terima kasih", "nuhun"],
  ["maaf", "sorry", "sori", "maap", "maapin", "ampun"],
  ["oke", "ok", "sip", "siap", "yoi", "iya", "okey"],
  ["grup", "group", "kelompok", "angkatan"],
  ["tanya", "nanya", "mau tau", "penasaran"],
  ["boleh", "dapat", "dapet", "mampu"],
  ["dashboard", "web", "website", "panel", "halaman"],
  ["command", "perintah", "fitur", "menu", "fungsi"],
  ["konfirmasi", "confirm", "bukti", "proof", "verifikasi"],
  ["lupa", "kelupaan", "kelewat", "skip"],
  ["nunggak", "telat", "terlambat", "ngutang", "hutang"],
];

// Build synonym lookup map: word -> Set of synonyms
const SYNONYM_MAP = new Map();
for (const group of SYNONYM_GROUPS) {
  for (const word of group) {
    const synonyms = new Set(group);
    synonyms.delete(word);
    if (SYNONYM_MAP.has(word)) {
      for (const s of synonyms) SYNONYM_MAP.get(word).add(s);
    } else {
      SYNONYM_MAP.set(word, new Set(synonyms));
    }
  }
}

// ===============================
// STOPWORDS (kata umum yang diabaikan TF-IDF)
// ===============================
const STOPWORDS = new Set([
  "yang", "dan", "di", "ke", "dari", "ini", "itu", "dengan", "untuk",
  "pada", "adalah", "juga", "akan", "atau", "punya", "ada", "nya",
  "dong", "deh", "sih", "aja", "doang", "ya", "yah", "lah", "kok",
  "nih", "tuh", "nah", "loh", "lho", "emg", "kan", "kah", "pun",
  "gue", "gua", "gw", "lo", "lu", "elo", "dia", "kita", "kami",
  "mereka", "ku", "mu", "kamu", "saya", "aku",
  "mau", "bisa", "harus", "jadi", "udah", "dah", "banget", "bgt",
  "cuma", "hanya", "masih", "pernah", "baru", "lagi", "sedang",
]);

// ===============================
// TF-IDF ENGINE
// ===============================

function tokenize(text) {
  return normalize(text)
    .split(" ")
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

function expandWithSynonyms(tokens) {
  const expanded = new Set(tokens);
  for (const token of tokens) {
    const synonyms = SYNONYM_MAP.get(token);
    if (synonyms) {
      for (const syn of synonyms) expanded.add(syn);
    }
  }
  return [...expanded];
}

// Corpus cache
let corpusCache = null;
let corpusLastBuild = 0;
const CORPUS_TTL = 60_000; // 60 detik

function buildCorpus(config) {
  const now = Date.now();
  if (corpusCache && now - corpusLastBuild < CORPUS_TTL) return corpusCache;

  if (!config || !config.responses) return null;

  const documents = [];
  const df = {}; // document frequency per term

  for (const entry of config.responses) {
    if (entry.matchType === "media_only") continue;

    // Gabung semua text dari entry: keywords + phrases
    const allText = [
      ...(entry.keywords || []),
      ...(entry.phrases || []),
    ].join(" ");

    const tokens = tokenize(allText);
    const expandedTokens = expandWithSynonyms(tokens);

    // Hitung TF
    const tf = {};
    for (const t of expandedTokens) {
      tf[t] = (tf[t] || 0) + 1;
    }
    // Normalize TF
    const maxTf = Math.max(...Object.values(tf), 1);
    for (const t in tf) {
      tf[t] = tf[t] / maxTf;
    }

    // Track DF
    const uniqueTokens = new Set(expandedTokens);
    for (const t of uniqueTokens) {
      df[t] = (df[t] || 0) + 1;
    }

    documents.push({ entry, tf, tokens: expandedTokens });
  }

  const totalDocs = documents.length;
  // Compute IDF
  const idf = {};
  for (const t in df) {
    idf[t] = Math.log((totalDocs + 1) / (df[t] + 1)) + 1;
  }

  // Compute TF-IDF vectors
  for (const doc of documents) {
    doc.tfidf = {};
    for (const t in doc.tf) {
      doc.tfidf[t] = doc.tf[t] * (idf[t] || 1);
    }
  }

  corpusCache = { documents, idf, totalDocs };
  corpusLastBuild = now;
  return corpusCache;
}

function cosineSimilarity(vecA, vecB) {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  const allKeys = new Set([...Object.keys(vecA), ...Object.keys(vecB)]);
  for (const key of allKeys) {
    const a = vecA[key] || 0;
    const b = vecB[key] || 0;
    dotProduct += a * b;
    normA += a * a;
    normB += b * b;
  }

  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

function findTFIDFMatch(text, autoRespondConfig) {
  const corpus = buildCorpus(autoRespondConfig);
  if (!corpus) return null;

  const queryTokens = tokenize(text);
  if (queryTokens.length === 0) return null;

  const expandedQuery = expandWithSynonyms(queryTokens);

  // Build query TF-IDF vector
  const queryTf = {};
  for (const t of expandedQuery) {
    queryTf[t] = (queryTf[t] || 0) + 1;
  }
  const maxQTf = Math.max(...Object.values(queryTf), 1);
  const queryTfidf = {};
  for (const t in queryTf) {
    queryTfidf[t] = (queryTf[t] / maxQTf) * (corpus.idf[t] || 1);
  }

  let bestMatch = null;
  let bestScore = 0;

  for (const doc of corpus.documents) {
    const score = cosineSimilarity(queryTfidf, doc.tfidf);
    if (score > bestScore && score >= TFIDF_THRESHOLD) {
      bestScore = score;
      bestMatch = doc.entry;
    }
  }

  if (!bestMatch) return null;

  const reply = bestMatch.replies[Math.floor(Math.random() * bestMatch.replies.length)];
  console.log(
    `🧠 TF-IDF match [${bestMatch.id}] score=${bestScore.toFixed(3)} → "${text.substring(0, 40)}"`
  );
  return {
    id: bestMatch.id,
    category: bestMatch.category,
    reply,
    score: bestScore,
    matchType: "tfidf",
    source: "autorespond_tfidf",
  };
}

// Invalidate corpus cache when autorespond config changes
function invalidateCorpusCache() {
  corpusCache = null;
  corpusLastBuild = 0;
}

// File-backed: track forwarded messages untuk admin feedback (tahan restart)
// { messageId: { userId, originalText, timestamp } }
function loadPendingLearn() {
  try {
    if (fs.existsSync(PENDING_LEARN_PATH)) {
      const data = JSON.parse(fs.readFileSync(PENDING_LEARN_PATH, "utf-8"));
      return new Map(Object.entries(data));
    }
  } catch {}
  return new Map();
}

function savePendingLearn(map) {
  try {
    const obj = Object.fromEntries(map);
    fs.writeFileSync(PENDING_LEARN_PATH, JSON.stringify(obj, null, 2));
  } catch (err) {
    console.error("❌ PendingLearn save error:", err.message);
  }
}

const pendingLearn = loadPendingLearn();

// Cleanup pending setelah 24 jam
setInterval(() => {
  const now = Date.now();
  let changed = false;
  for (const [key, val] of pendingLearn) {
    if (now - val.timestamp > 24 * 60 * 60 * 1000) {
      pendingLearn.delete(key);
      changed = true;
    }
  }
  if (changed) savePendingLearn(pendingLearn);
}, 60 * 60 * 1000);

// ===============================
// LEVENSHTEIN DISTANCE (pure JS)
// ===============================
function levenshtein(a, b) {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const matrix = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

function similarity(a, b) {
  if (!a || !b) return 0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

// ===============================
// NORMALIZE (same as autorespond)
// ===============================
function normalize(text) {
  return text
    .toLowerCase()
    .replace(/[.,!?;:'"()[\]{}\-_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ===============================
// PROFANITY / KATA KASAR DETECTION
// ===============================
const PROFANITY_WORDS = new Set([
  "anjing", "anjg", "anjir", "anjrit", "anj", "ajg", "ajig",
  "bangsat", "bgst", "bngst", "bangsad",
  "kontol", "kntl", "kontl", "kontel",
  "memek", "mmk", "memex",
  "ngentot", "ngewe", "entot", "ngntot",
  "babi", "babi lu", "dasar babi",
  "tolol", "tol", "tololl",
  "goblok", "goblog", "gblk", "goblg",
  "bodoh", "bodo", "bdoh",
  "bego", "begok", "bgo",
  "tai", "taik", "tae", "taek",
  "kampret", "kmprt", "kamprt",
  "setan", "setan lu", "setn",
  "iblis",
  "bajingan", "bjngn", "bajingn",
  "keparat", "kprt",
  "monyet", "mnyet", "monyed",
  "idiot",
  "dungu",
  "perek", "pelacur", "lonte", "lont",
  "jancok", "jancuk", "jnck", "jancoq", "cok", "cuk", "cug",
  "asu", "asuu",
  "kimak", "kimk",
  "pukimak", "puki",
  "pantek", "pantek", "pntk",
  "bacot", "bacod", "bacott", "bct",
  "ndasmu", "ndas",
  "diamput", "diancuk",
  "geblek", "gblk",
  "somplak", "somplk",
  "songong", "sngong",
  "kampang",
  "sialan", "sial",
  "brengsek", "brengsex", "brngsk",
  "laknat",
  "bedebah",
  "kunyuk",
  "tengik",
]);

const PROFANITY_RESPONSES = [
  // Roasting balik gaul
  "Woi mulut dijaga dong bro, emang gua temen SD lo? 😂",
  "Kasar amat, emang gua salah apa coba 😭",
  "Santai bro santai, gua cuma bot jangan dimarahin 😅",
  "Aduh sakit hati gua, padahal gua cuma mau bantu 💔",
  "Heh kalem bro, gua lapor Mufid nih kalau lo kasar mulu 😤",
  "Ngomong kasar mah gampang, coba bayar iuran dulu sana 😂",
  "Wkwk emosi amat, kurang tidur ya? 😴",
  "Bro gua robot, ga punya perasaan. Tapi tetep ga sopan tuh 😂",
  "Waduh toxic amat, mending energinya buat bayar iuran aja 💸",
  "Lo ngomong gitu ke bot, gimana ke manusia? 😅",
  "Kasar banget sih, gua aduin ke Agus nih 😤",
  "Eh eh, jaga omongan dong. Gua bot tapi punya harga diri juga 😂",
  "Gua sabar ya, gua sabar... tapi tetep gua catat 📝",
  "Sini gua peluk dulu biar ga emosi 🤗",
  "Lo kayaknya butuh minum air putih deh, kok emosi gitu 😂",
  "Bro chill, ini cuma chat, bukan ring tinju 🥊",
  "Marah-marah mulu, ntar cepet tua loh 😂",
  "Yaudah gua maafin, tapi next time jaga omongan ya 😤",
  "Gua ga ngerti lo marah kenapa, tapi gua tetep sayang lo kok ❤️",
  "Haha lucu, lo kira gua takut? Gua bot bro 😎",
  "Dih kasar, mending bilang yang baik-baik aja deh",
  "Woles bro, gua ga dibayar buat dimarahin 😂",
  "Lo ngomong kasar gitu, iuran lo udah lunas belum? 🤔",
  "Hmm kasar nih, gua bilangin Mufid sama Agus ya 😏",
  "Buset dah, keyboard warrior banget 😂",
  "Tenang bro, tarik napas dulu. Hiiit... haaa... 😤😮‍💨",
  "Gua ga bales kasar ya, gua bot yang bermartabat 😎",
  "Ckck, gua doain lo jadi orang baik ya bro 🤲",
  "Lo tau ga, ngomong kasar itu ngurangin pahala? 😂",
  "Gua laporin ke admin grup nih kalo gini terus 📢",
  "Wkwk emosi banget, coba makan snickers dulu bro 🍫",
  "Sabar ya bro, dunia belum kiamat kok 😂",
  "Gua bot aja ga pernah ngomong kasar, masa lo kalah sama bot? 😅",
  "Kasian amat hidup lo sampe marah-marah ke bot 😂",
  "Duh, gua kira lo mau nanya baik-baik. Ternyata... 😔",
  "Lo perlu liburan kayaknya deh bro 🏖️",
  "Gua tetep baik kok sama lo, walaupun lo kasar 😇",
  "Yah gitu deh, gua mah apa atuh dikasarin mulu 😂",
  "Ngomong yang bener dong bro, gua juga punya perasaan (bohong sih, gua bot) 😂",
  "Lo marah-marah gini, jangan-jangan belum bayar iuran ya? 🤣",
];

function containsProfanity(text) {
  const normalized = normalize(text);
  const words = normalized.split(" ");
  for (const word of words) {
    if (PROFANITY_WORDS.has(word)) return true;
  }
  // Check multi-word profanity
  for (const prof of PROFANITY_WORDS) {
    if (prof.includes(" ") && normalized.includes(prof)) return true;
  }
  return false;
}

function getRandomProfanityResponse() {
  return PROFANITY_RESPONSES[Math.floor(Math.random() * PROFANITY_RESPONSES.length)];
}

// ===============================
// INDONESIAN WORD VALIDATION
// ===============================
const COMMON_INDO_WORDS = new Set([
  // Kata ganti
  "gue", "gua", "gw", "lo", "lu", "elo", "elu", "kamu", "saya", "aku", "dia",
  "kita", "kami", "mereka", "kalian", "nya", "ku", "mu", "ini", "itu",
  // Kata tanya
  "apa", "siapa", "kapan", "dimana", "mana", "kenapa", "gimana", "bagaimana",
  "berapa", "yang", "gmn", "knp", "dmn", "brp",
  // Kata kerja umum
  "ada", "bisa", "mau", "minta", "perlu", "butuh", "udah", "sudah", "belum",
  "blm", "udh", "akan", "lagi", "sedang", "punya", "bikin", "buat", "jadi",
  "kasih", "ambil", "taruh", "cari", "dapet", "dapat", "tahu", "tau",
  "bilang", "ngomong", "nanya", "tanya", "jawab", "kirim", "baca", "tulis",
  "lihat", "liat", "dengar", "denger", "pikir", "mikir", "kerja", "main",
  "makan", "minum", "tidur", "bangun", "pergi", "datang", "pulang", "masuk",
  "keluar", "beli", "jual", "bayar", "transfer", "tf", "cek", "check",
  // Kata sifat
  "bagus", "jelek", "besar", "kecil", "tinggi", "rendah", "banyak", "sedikit",
  "cepat", "lambat", "gampang", "susah", "mudah", "sulit", "enak", "mahal",
  "murah", "baru", "lama", "tua", "muda", "baik", "buruk", "benar", "salah",
  "betul", "bener", "keren", "mantap", "mantep", "gokil", "asik", "seru",
  // Kata hubung & preposisi
  "dan", "atau", "tapi", "tetapi", "karena", "soalnya", "kalau", "kalo",
  "jika", "supaya", "biar", "agar", "untuk", "buat", "dari", "ke", "di",
  "pada", "sama", "dengan", "dgn", "tanpa", "tentang", "soal", "ttg",
  // Kata keterangan
  "juga", "jg", "sih", "dong", "deh", "aja", "doang", "cuma", "hanya",
  "pasti", "mungkin", "mgkn", "kayak", "kayaknya", "kyk", "emang", "memang",
  "banget", "bgt", "sekali", "sangat", "amat", "terlalu", "agak", "lumayan",
  "hampir", "udah", "dah", "belum", "masih", "selalu", "sering", "jarang",
  "pernah", "tidak", "nggak", "gak", "ga", "engga", "enggak", "bukan",
  "jangan", "belum", "sekarang", "skrg", "nanti", "besok", "kemarin", "kmrn",
  "tadi", "dulu", "ntar", "tar",
  // Sapaan
  "bro", "brow", "gan", "coy", "cuk", "bang", "mas", "kak", "sis", "mbak",
  "pak", "bu", "om", "tante", "guys", "gaes", "woy", "woi", "oi", "hey",
  "halo", "hai", "hi", "hello", "hallo",
  // Kata umum lainnya
  "ya", "yaa", "iya", "iyaa", "yoi", "yoih", "oke", "ok", "okey", "sip",
  "siap", "boleh", "tolong", "tlg", "mohon", "silakan", "silahkan",
  "terima", "kasih", "makasih", "thanks", "thx", "tq", "maaf", "sorry",
  "sori", "permisi", "hehe", "haha", "wkwk", "wkwkwk", "lol", "xixi",
  "hmm", "ohh", "ooh", "ahh", "waduh", "aduh", "duh", "anjir", "njir",
  "gila", "coy", "astagfirullah",
  // Angka kata
  "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan",
  "sembilan", "sepuluh", "ribu", "juta", "rb", "jt",
  // Waktu
  "hari", "minggu", "bulan", "tahun", "jam", "menit", "detik",
  "pagi", "siang", "sore", "malam", "subuh",
  "senin", "selasa", "rabu", "kamis", "jumat", "sabtu",
  "januari", "februari", "maret", "april", "mei", "juni",
  "juli", "agustus", "september", "oktober", "november", "desember",
  // Tempat/benda
  "rumah", "sekolah", "kampus", "kantor", "toko", "warung",
  "jalan", "kota", "desa",
  "uang", "duit", "rekening", "norek", "rek",
  "hp", "hape", "handphone", "laptop", "komputer",
  "foto", "gambar", "video", "link", "web", "website",
  // Konteks bot
  "iuran", "bayar", "lunas", "nunggak", "telat", "tagihan",
  "angkatan", "alumni", "teman", "temen", "grup", "group",
  "bot", "admin", "perintah", "command", "fitur", "menu",
  "dashboard", "data", "info", "informasi",
  "wisuda", "lulus", "kuliah", "semester", "dosen", "matkul",
  "kalpati", "poltek", "seabank",
  // Slang umum
  "gpp", "gapapa", "gaskeun", "gas", "yuk", "ayok", "ayo",
  "otw", "btw", "fyi", "asap", "cmiiw", "imho",
  "gabut", "galau", "baper", "receh", "santuy", "santai",
  "ngab", "njay", "bestie", "bruh", "sus", "cap",
  "literally", "lowkey", "highkey", "vibes",
  "bet", "ngebetnya", "kesel", "sebel", "seneng", "senang",
  "sedih", "kangen", "rindu", "sayang",
  // Kata kerja tambahan
  "download", "upload", "install", "update", "share",
  "follow", "unfollow", "like", "comment", "post",
  "chat", "dm", "pm", "call", "telpon", "telepon",
  "booking", "order", "cancel", "konfirmasi", "verifikasi",
  "daftar", "register", "login", "logout", "sign",
  // Ekspresi
  "wah", "wow", "eh", "lah", "kok", "sih", "dong",
  "nih", "tuh", "nah", "yah", "dah", "loh", "lho",
  "emg", "emng", "beneran", "serius", "seriusan",
  "gercep", "cepetan", "buruan", "lekas",
]);

function isValidIndonesian(text) {
  const normalized = normalize(text);
  const words = normalized.split(" ").filter((w) => w.length >= 2);
  if (words.length < 2 || words.length > 50) return false;
  // Pure angka/simbol?
  if (/^\d+$/.test(normalized.replace(/\s/g, ""))) return false;
  let validCount = 0;
  for (const word of words) {
    if (COMMON_INDO_WORDS.has(word)) validCount++;
  }
  return validCount / words.length >= 0.4; // 40% kata harus dikenali
}

// ===============================
// LOAD/SAVE LEARNED RESPONSES
// ===============================
let learnedCache = null;
let learnedLastLoad = 0;

function loadLearned() {
  const now = Date.now();
  if (learnedCache && now - learnedLastLoad < 30000) return learnedCache;
  try {
    const raw = fs.readFileSync(LEARNED_PATH, "utf-8");
    learnedCache = JSON.parse(raw);
    learnedLastLoad = now;
    return learnedCache;
  } catch {
    learnedCache = { patterns: [] };
    learnedLastLoad = now;
    return learnedCache;
  }
}

function saveLearned(data) {
  try {
    fs.writeFileSync(LEARNED_PATH, JSON.stringify(data, null, 2));
    learnedCache = data;
    learnedLastLoad = Date.now();
    return true;
  } catch (err) {
    console.error("❌ Gagal save learned_responses.json:", err.message);
    return false;
  }
}

// ===============================
// LOAD/SAVE MISSED MESSAGES
// ===============================
function loadMissed() {
  try {
    return JSON.parse(fs.readFileSync(MISSED_PATH, "utf-8"));
  } catch {
    return { messages: [] };
  }
}

function saveMissed(data) {
  try {
    // Keep rolling max
    if (data.messages.length > MAX_MISSED) {
      data.messages = data.messages.slice(-MAX_MISSED);
    }
    fs.writeFileSync(MISSED_PATH, JSON.stringify(data, null, 2));
  } catch (err) {
    console.error("❌ Gagal save missed_messages.json:", err.message);
  }
}

// ===============================
// FUZZY MATCH against autorespond entries
// ===============================
function findFuzzyMatch(text, autoRespondConfig) {
  if (!autoRespondConfig || !autoRespondConfig.responses) return null;
  const normalized = normalize(text);
  if (!normalized || normalized.length < 2) return null;

  let bestMatch = null;
  let bestSim = 0;

  for (const entry of autoRespondConfig.responses) {
    if (entry.matchType === "media_only") continue;

    // Check similarity with each keyword
    for (const keyword of entry.keywords || []) {
      const normKw = normalize(keyword);
      const sim = similarity(normalized, normKw);
      if (sim > bestSim && sim >= SIMILARITY_THRESHOLD) {
        bestSim = sim;
        bestMatch = entry;
      }
    }

    // Check similarity with each phrase
    for (const phrase of entry.phrases || []) {
      const normPhrase = normalize(phrase);
      const sim = similarity(normalized, normPhrase);
      if (sim > bestSim && sim >= SIMILARITY_THRESHOLD) {
        bestSim = sim;
        bestMatch = entry;
      }
      // Also check if text contains a fuzzy match of the phrase
      if (normalized.length > normPhrase.length) {
        // Sliding window for substring similarity
        for (let i = 0; i <= normalized.length - normPhrase.length; i++) {
          const sub = normalized.substring(i, i + normPhrase.length + 2);
          const subSim = similarity(sub, normPhrase);
          if (subSim > bestSim && subSim >= SIMILARITY_THRESHOLD) {
            bestSim = subSim;
            bestMatch = entry;
          }
        }
      }
    }
  }

  if (!bestMatch) return null;

  const reply = bestMatch.replies[Math.floor(Math.random() * bestMatch.replies.length)];
  console.log(
    `🧠 SelfLearn fuzzy match [${bestMatch.id}] sim=${bestSim.toFixed(2)} → "${text.substring(0, 40)}"`
  );
  return {
    id: bestMatch.id,
    category: bestMatch.category,
    reply,
    score: bestSim,
    matchType: "fuzzy",
    source: "autorespond_fuzzy",
  };
}

// ===============================
// MATCH against learned responses
// ===============================
function findLearnedMatch(text) {
  const learned = loadLearned();
  if (!learned.patterns || learned.patterns.length === 0) return null;
  const normalized = normalize(text);
  if (!normalized) return null;

  let bestMatch = null;
  let bestSim = 0;

  for (const pattern of learned.patterns) {
    const normTrigger = normalize(pattern.trigger);
    // Exact match
    if (normalized === normTrigger) {
      bestMatch = pattern;
      bestSim = 1.0;
      break;
    }
    // Fuzzy match
    const sim = similarity(normalized, normTrigger);
    if (sim > bestSim && sim >= SIMILARITY_THRESHOLD) {
      bestSim = sim;
      bestMatch = pattern;
    }
  }

  if (!bestMatch) return null;

  // Increment usage count
  bestMatch.usageCount = (bestMatch.usageCount || 0) + 1;
  saveLearned(loadLearned()); // re-load to avoid stale write

  console.log(
    `🧠 SelfLearn learned match [${bestMatch.id}] sim=${bestSim.toFixed(2)} → "${text.substring(0, 40)}"`
  );
  return {
    id: bestMatch.id,
    category: "learned",
    reply: bestMatch.response,
    score: bestSim,
    matchType: "learned",
    source: "selflearn",
  };
}

// ===============================
// COMBINED FIND MATCH
// ===============================
function findMatch(text, autoRespondConfig) {
  // 1. Try fuzzy match against autorespond entries (typo catching)
  const fuzzy = findFuzzyMatch(text, autoRespondConfig);
  if (fuzzy) return fuzzy;

  // 2. Try TF-IDF match against autorespond entries (semantic matching)
  const tfidf = findTFIDFMatch(text, autoRespondConfig);
  if (tfidf) return tfidf;

  // 3. Try learned patterns (fuzzy)
  const learned = findLearnedMatch(text);
  if (learned) return learned;

  return null;
}

// ===============================
// RECORD MISS + AUTO-LEARN
// ===============================
function recordMiss(text, userId, autoRespondConfig) {
  const normalized = normalize(text);
  if (!normalized || normalized.length < 2) return;
  if (!isValidIndonesian(text)) {
    console.log(`🧠 SelfLearn skip non-Indonesian: "${text.substring(0, 30)}"`);
    return;
  }

  const missed = loadMissed();

  // Check if similar message already exists in missed
  let similarCount = 0;
  let similarGroup = [];
  for (const msg of missed.messages) {
    const sim = similarity(normalize(msg.text), normalized);
    if (sim >= SIMILARITY_THRESHOLD) {
      similarCount++;
      similarGroup.push(msg);
    }
  }

  // Add to missed log
  missed.messages.push({
    text,
    normalized,
    userId,
    timestamp: Date.now(),
    similarCount: similarCount + 1,
  });
  saveMissed(missed);

  // Auto-learn: if threshold reached, try to add as keyword to existing entry
  if (similarCount + 1 >= AUTO_LEARN_THRESHOLD && autoRespondConfig) {
    tryAutoAddKeyword(normalized, autoRespondConfig);
  }
}

// Try to add the missed text as keyword to the closest autorespond entry
function tryAutoAddKeyword(normalizedText, config) {
  if (!config || !config.responses) return;

  let bestEntry = null;
  let bestSim = 0;

  for (const entry of config.responses) {
    if (entry.matchType === "media_only") continue;
    for (const kw of entry.keywords || []) {
      const sim = similarity(normalizedText, normalize(kw));
      if (sim > bestSim && sim >= 0.5) {
        bestSim = sim;
        bestEntry = entry;
      }
    }
    for (const ph of entry.phrases || []) {
      const sim = similarity(normalizedText, normalize(ph));
      if (sim > bestSim && sim >= 0.5) {
        bestSim = sim;
        bestEntry = entry;
      }
    }
  }

  // If fuzzy didn't find good match, try TF-IDF for better classification
  if (!bestEntry || bestSim < 0.5) {
    const tfidfResult = findTFIDFMatch(normalizedText, config);
    if (tfidfResult && tfidfResult.score >= TFIDF_THRESHOLD) {
      const tfidfEntry = config.responses.find((r) => r.id === tfidfResult.id);
      if (tfidfEntry && tfidfResult.score > bestSim) {
        bestSim = tfidfResult.score;
        bestEntry = tfidfEntry;
      }
    }
  }

  if (bestEntry && bestSim >= 0.35) {
    // Add as keyword to existing entry
    if (!bestEntry.keywords) bestEntry.keywords = [];
    const alreadyExists = bestEntry.keywords.some(
      (k) => normalize(k) === normalizedText
    );
    if (!alreadyExists) {
      bestEntry.keywords.push(normalizedText);
      // Save config + invalidate corpus cache
      try {
        const configPath = path.join(__dirname, "autorespond.json");
        fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
        autorespond.reloadConfig();
        invalidateCorpusCache();
        console.log(
          `🧠 SelfLearn auto-added keyword "${normalizedText}" to entry [${bestEntry.id}] (sim=${bestSim.toFixed(2)})`
        );
      } catch (err) {
        console.error("❌ SelfLearn gagal save autorespond.json:", err.message);
      }
    }
  }
}

// ===============================
// ADMIN FEEDBACK: Forward to testing group
// ===============================
async function forwardToAdmin(sock, text, userId, groupId) {
  try {
    const msg = `🧠 *Self-Learn Request*\nDari: ${userId}\nPesan: "${text}"\n\n_Reply pesan ini dengan jawaban yang tepat untuk bot pelajari._`;
    const sent = await sock.sendMessage(groupId, { text: msg });
    if (sent && sent.key && sent.key.id) {
      pendingLearn.set(sent.key.id, {
        userId,
        originalText: text,
        timestamp: Date.now(),
      });
      savePendingLearn(pendingLearn);
      console.log(`🧠 SelfLearn forwarded to admin group, msgId=${sent.key.id}`);
    }
    return true;
  } catch (err) {
    console.error("❌ SelfLearn forward error:", err.message);
    return false;
  }
}

// Check if a message in testing group is a reply to a selflearn forward
function getPendingLearn(quotedMessageId) {
  if (!quotedMessageId) return null;
  const entry = pendingLearn.get(quotedMessageId) || null;
  if (entry) {
    // Hapus setelah diambil (sudah diproses)
    pendingLearn.delete(quotedMessageId);
    savePendingLearn(pendingLearn);
  }
  return entry;
}

// Restore a pending entry if send to user failed, so admin can retry
function restorePendingLearn(quotedMessageId, entry) {
  if (!quotedMessageId || !entry) return;
  pendingLearn.set(quotedMessageId, entry);
  savePendingLearn(pendingLearn);
}

// Classify trigger text against existing autorespond entries
// Returns { entryId, category, similarity } or null
function classifyTrigger(normalizedText) {
  try {
    const configPath = path.join(__dirname, "autorespond.json");
    const config = JSON.parse(require("fs").readFileSync(configPath, "utf-8"));
    if (!config || !config.responses) return null;

    let bestEntry = null;
    let bestSim = 0;

    for (const entry of config.responses) {
      if (entry.matchType === "media_only") continue;

      // Check similarity with keywords
      for (const kw of entry.keywords || []) {
        const sim = similarity(normalizedText, normalize(kw));
        if (sim > bestSim) { bestSim = sim; bestEntry = entry; }
      }
      // Check similarity with phrases
      for (const ph of entry.phrases || []) {
        const sim = similarity(normalizedText, normalize(ph));
        if (sim > bestSim) { bestSim = sim; bestEntry = entry; }
      }
      // Check similarity with replies (to match response style)
      for (const rp of entry.replies || []) {
        const normRp = normalize(rp);
        // Check if admin reply words overlap with existing replies
        const words = normalizedText.split(" ");
        const rpWords = normRp.split(" ");
        const overlap = words.filter((w) => w.length > 2 && rpWords.includes(w));
        if (overlap.length >= 2) {
          const overlapScore = overlap.length / Math.max(words.length, 1);
          if (overlapScore > bestSim) { bestSim = overlapScore; bestEntry = entry; }
        }
      }
    }

    // If fuzzy didn't find good match, try TF-IDF
    if (!bestEntry || bestSim < 0.45) {
      const tfidfResult = findTFIDFMatch(normalizedText, config);
      if (tfidfResult && tfidfResult.score >= TFIDF_THRESHOLD) {
        const tfidfEntry = config.responses.find((r) => r.id === tfidfResult.id);
        if (tfidfEntry && tfidfResult.score > bestSim) {
          bestSim = tfidfResult.score;
          bestEntry = tfidfEntry;
        }
      }
    }

    if (bestEntry && bestSim >= 0.25) {
      return { entryId: bestEntry.id, category: bestEntry.category, similarity: bestSim, entry: bestEntry };
    }
    return null;
  } catch {
    return null;
  }
}

// Learn from admin reply + classify
function learnFromReply(originalText, adminReply, userId) {
  const learned = loadLearned();
  const normalized = normalize(originalText);
  const normalizedReply = normalize(adminReply);

  // Step 1: Classify trigger against existing autorespond entries
  const classification = classifyTrigger(normalized);
  const classifiedCategory = classification ? classification.category : "uncategorized";

  // Step 2: If trigger is similar enough to existing entry, add as keyword to that entry
  if (classification && classification.similarity >= 0.5 && classification.entry) {
    const entry = classification.entry;
    if (!entry.keywords) entry.keywords = [];
    const alreadyExists = entry.keywords.some((k) => normalize(k) === normalized);
    if (!alreadyExists) {
      entry.keywords.push(originalText);
      // Also add admin reply if it's different from existing replies
      const replyExists = entry.replies.some((r) => normalize(r) === normalizedReply);
      if (!replyExists && adminReply.length > 3) {
        entry.replies.push(adminReply);
      }
      try {
        const configPath = path.join(__dirname, "autorespond.json");
        const config = JSON.parse(require("fs").readFileSync(configPath, "utf-8"));
        const idx = config.responses.findIndex((r) => r.id === entry.id);
        if (idx !== -1) {
          config.responses[idx] = entry;
          require("fs").writeFileSync(configPath, JSON.stringify(config, null, 2));
          autorespond.reloadConfig();
          console.log(
            `🧠 SelfLearn classified "${originalText}" → entry [${entry.id}] (${classifiedCategory}, sim=${classification.similarity.toFixed(2)})`
          );
          console.log(`🧠 SelfLearn added keyword + reply to [${entry.id}]`);
        }
      } catch (err) {
        console.error("❌ SelfLearn classify save error:", err.message);
      }
    }
  }

  // Step 3: Save to learned patterns (with category info)
  const existing = learned.patterns.find(
    (p) => normalize(p.trigger) === normalized
  );
  if (existing) {
    existing.response = adminReply;
    existing.category = classifiedCategory;
    existing.classifiedTo = classification ? classification.entryId : null;
    console.log(`🧠 SelfLearn updated pattern: "${originalText}" [${classifiedCategory}]`);
  } else {
    learned.patterns.push({
      id: `learn_${Date.now()}`,
      trigger: originalText,
      response: adminReply,
      learnedFrom: "admin_feedback",
      category: classifiedCategory,
      classifiedTo: classification ? classification.entryId : null,
      classifiedSimilarity: classification ? classification.similarity : 0,
      usageCount: 0,
      createdAt: new Date().toISOString(),
      taughtBy: userId || "unknown",
    });
    console.log(
      `🧠 SelfLearn new pattern: "${originalText}" → "${adminReply.substring(0, 50)}" [${classifiedCategory}]`
    );
  }
  saveLearned(learned);

  // Clean up from pending
  for (const [key, val] of pendingLearn) {
    if (normalize(val.originalText) === normalized) {
      pendingLearn.delete(key);
    }
  }

  return { success: true, classified: !!classification, category: classifiedCategory };
}

// ===============================
// FALLBACK RESPONSES (100+ variasi gaul)
// ===============================
const FALLBACK_RESPONSES = [
  // Nanya ke Mufid
  "Wah gua tanya dulu dah ke si Mufid, bentar ya",
  "Hmm bentar gua tanyain Mufid dulu",
  "Waduh gua ga ngerti, ntar gua tanya Mufid ya",
  "Gua forward ke Mufid dulu nih, tunggu ya",
  "Bentar, gua cek ke Mufid dulu soal itu",
  "Gua belum tau tuh, tanya Mufid dulu ya bentar",
  "Wah ini di luar kemampuan gua, gua sampein ke Mufid deh",
  "Mufid yang lebih ngerti soal itu, bentar gua tanyain",
  "Sip gua forward ke Mufid ya, ntar dikabarin",
  "Hmm gua kurang paham, gua tanya si Mufid dulu dah",
  "Oke gua sampaikan ke Mufid dulu bro",
  "Wah itu mah tanya Mufid langsung deh, bentar gua hubungin",
  "Bentar ya, gua konfirm ke Mufid dulu soal itu",
  "Gua ga bisa jawab sekarang, gua tanya Mufid ya",
  "Wait, gua ping Mufid dulu bentar",
  "Oalah, itu mah domainnya Mufid. Bentar ya gua tanyain",
  "Hold on, gua chat Mufid dulu soal itu",
  "Hmm gatau juga sih, gua kasih tau Mufid deh biar dia jawab",

  // Nanya ke Agus
  "Bentar gua tanya si Agus dulu ya",
  "Wah itu tanya Agus aja deh, gua forward ya",
  "Gua kurang ngerti bro, gua tanyain Agus dulu",
  "Hmm gua ga yakin, bentar gua cek ke Agus",
  "Si Agus kayaknya tau deh, bentar gua tanya",
  "Gua sampaikan ke Agus ya, ntar dibales",
  "Waduh gua blank, gua tanya Agus dulu deh",
  "Oke gua forward ke Agus bro, sabar ya",
  "Agus yang lebih paham soal itu, bentar gua hubungin",
  "Bentar ya bro, gua confirm ke Agus dulu",
  "Gua ga bisa jawab itu, gua lempar ke Agus ya",
  "Hmm, gua tanyain Agus ya biar jelas",
  "Wait gua DM Agus dulu soal itu",
  "Kayaknya si Agus yang tau, bentar ya",

  // Generic ga ngerti (gaul)
  "Ngetik apa lu? Gua ga mudeng 😅",
  "Hah? Gua ga paham bro, coba jelasin lagi",
  "Waduh bahasa planet itu mah, gua ga ngerti 😂",
  "Lu ngomong apa sih? Gua bingung",
  "Ga nyambung bro, coba ulangi dong",
  "Hmm gua loading nih, ga ngerti maksud lo",
  "Otak gua ga sampe bro, coba pake bahasa yang gua ngerti",
  "Wah gua ga bisa jawab yang itu",
  "Bro gua cuma bot, ga ngerti hal-hal kayak gitu 😅",
  "Gua blank bro, ga ngerti",
  "Hah apaan? Gua beneran ga paham",
  "Error 404: gua ga ngerti 😂",
  "Maaf bro gua ga nangkep maksudnya",
  "Gua lemot, ga ngerti lo ngomong apa",
  "Waduh, diluar jangkauan gua tuh",
  "Lo serius nanya itu? Gua ga bisa jawab 😅",

  // Minta ulangi / jelasin
  "Coba jelasin lagi dong bro, gua ga ngerti",
  "Bisa diperjelas ga? Gua bingung nih",
  "Gua ga nangkep, coba kasih konteks lagi",
  "Hmm gua ga paham, bisa ulangi ga?",
  "Maksudnya gimana tuh? Gua ga connect",
  "Coba dong dijelasin lebih detail, gua ga ngerti",
  "Gua ga mudeng bro, ulangi dong pake kata lain",

  // Santai / gaul
  "Yah gua gatau tuh, maap ya 😅",
  "Waduh, gua ga bisa bantu soal itu",
  "Hmm berat nih, gua ga tau jawabannya",
  "Gua pass deh buat yang itu, ga ngerti 😂",
  "Wkwk gua bingung, lo nanya apaan sih",
  "Aduh gua ga tau, jangan tanya gua 😅",
  "Gua cuma ngerti soal iuran doang bro 😂",
  "Diluar keahlian gua tuh, sori ya",
  "Gua mah apa atuh, ga bisa jawab yang itu",
  "Hehe gua ga ngerti, maap ya bro",

  // Redirect ke fitur yang ada
  "Gua ga ngerti bro, tapi kalau mau cek iuran ketik !iuran [nama]",
  "Hmm ga paham, btw lo bisa pake !iuran buat cek status bayar",
  "Gua ga bisa jawab itu, tapi kalau soal iuran gua bisa bantu! Ketik !iuran [nama]",
  "Ga ngerti sih, coba ketik !dashboard aja kalau mau liat data",

  // Bentar / sabar
  "Bentar ya, gua proses dulu",
  "Sabar bro, gua cari tau dulu",
  "Hold on, gua cek dulu ya",
  "Tunggu bentar ya, gua pikirin dulu",
  "Gua belum bisa jawab sekarang, ntar ya",
  "Bentar gua loading dulu 😅",
  "Sabar ya bro, gua tanya yang lebih ngerti dulu",
  "Ditunggu ya, gua cari jawabannya dulu",

  // Self-aware bot
  "Maklum bro gua cuma bot, ga segala tau 😂",
  "Gua kan robot, ga bisa jawab semua 😅",
  "Yah namanya juga bot, ga bisa semua dijawab",
  "Gua masih belajar bro, belum ngerti yang itu",
  "Otak gua terbatas bro, belum diajarin soal itu",
  "Gua belum di-upgrade buat jawab yang kayak gitu 😂",
  "Fitur itu belum ada di otak gua bro",
  "Gua belum dikasih data soal itu, sori ya",

  // Nyebut Mufid + Agus
  "Gua tanya Mufid sama Agus dulu ya, bentar",
  "Hmm ini mah urusannya Mufid atau Agus, gua forward ya",
  "Bentar gua koordinasi sama Mufid & Agus dulu",
  "Wah gua ga tau, ntar gua tanya Mufid apa Agus yang bisa jawab",
  "Itu di luar kapasitas gua bro, gua lempar ke Mufid/Agus ya",

  // Humor
  "Gua kira lo mau nanya soal iuran, ternyata bukan 😂",
  "Lu nanya gua? Gua aja masih belajar hidup 😂",
  "Pertanyaan lo bikin gua existential crisis 😅",
  "Wkwk gua juga pengen tau jawabannya bro",
  "Kalau gua tau jawabannya, gua udah ga jadi bot 😂",
  "Gua robot bro bukan cenayang 😅",
  "Hmm good question, sayangnya gua ga punya good answer 😂",
  "Lo tanya ke bot yang salah kayaknya 😅",
];

function getRandomFallback() {
  return FALLBACK_RESPONSES[Math.floor(Math.random() * FALLBACK_RESPONSES.length)];
}

// ===============================
// API FUNCTIONS
// ===============================
function getLearnedPatterns() {
  return loadLearned().patterns;
}

function getMissedMessages() {
  return loadMissed().messages;
}

function deleteLearnedPattern(id) {
  const learned = loadLearned();
  const idx = learned.patterns.findIndex((p) => p.id === id);
  if (idx === -1) return { success: false, error: "Pattern not found" };
  learned.patterns.splice(idx, 1);
  saveLearned(learned);
  return { success: true };
}

function promoteToAutorespond(id) {
  const learned = loadLearned();
  const pattern = learned.patterns.find((p) => p.id === id);
  if (!pattern) return { success: false, error: "Pattern not found" };

  // Load autorespond config
  try {
    const configPath = path.join(__dirname, "autorespond.json");
    const config = JSON.parse(fs.readFileSync(configPath, "utf-8"));

    const newEntry = {
      id: `promoted_${pattern.id}`,
      category: "learned",
      keywords: [pattern.trigger],
      phrases: [],
      replies: [pattern.response],
    };
    config.responses.push(newEntry);
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
    autorespond.reloadConfig();

    // Remove from learned
    const idx = learned.patterns.findIndex((p) => p.id === id);
    learned.patterns.splice(idx, 1);
    saveLearned(learned);

    return { success: true, entry: newEntry };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function getStats() {
  const learned = loadLearned();
  const missed = loadMissed();
  return {
    learnedCount: learned.patterns.length,
    missedCount: missed.messages.length,
    pendingAdminCount: pendingLearn.size,
    topLearned: learned.patterns
      .sort((a, b) => (b.usageCount || 0) - (a.usageCount || 0))
      .slice(0, 10)
      .map((p) => ({ id: p.id, trigger: p.trigger, usageCount: p.usageCount })),
  };
}

module.exports = {
  findMatch,
  findFuzzyMatch,
  findLearnedMatch,
  findTFIDFMatch,
  recordMiss,
  forwardToAdmin,
  getPendingLearn,
  restorePendingLearn,
  learnFromReply,
  getRandomFallback,
  isValidIndonesian,
  containsProfanity,
  getRandomProfanityResponse,
  invalidateCorpusCache,
  // API
  getLearnedPatterns,
  getMissedMessages,
  deleteLearnedPattern,
  promoteToAutorespond,
  getStats,
};
