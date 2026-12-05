# WhatsApp Bot Service

WhatsApp bot otomatis untuk **manajemen komunitas**, cocok untuk alumni, organisasi, kelas, angkatan, klub, maupun grup lain yang butuh pengelolaan anggota, iuran, dan interaksi otomatis. Dibangun dengan [Baileys](https://github.com/WhiskeySockets/Baileys). Koneksi langsung ke WhatsApp Web protocol tanpa browser, hemat resource.

> Bot ini dapat disesuaikan untuk komunitas apa pun. Nama, nominal iuran, template pesan, dan aturan auto-reply semuanya bisa diatur lewat konfigurasi.

## Preview

### Dashboard
![Dashboard Bot](assets/botdashboard.webp)

### Bot di WhatsApp
![Bot di WhatsApp](assets/botwa.webp)

---

## Daftar Isi

- [Preview](#preview)
- [Fitur](#fitur)
- [Tech Stack](#tech-stack)
- [Prasyarat](#prasyarat)
- [Instalasi](#instalasi)
- [Konfigurasi](#konfigurasi)
- [Menjalankan Bot](#menjalankan-bot)
- [Dashboard](#dashboard)
- [API Endpoints](#api-endpoints)
- [Struktur Project](#struktur-project)
- [Troubleshooting](#troubleshooting)

---

## Fitur

### Messaging & AI
| Fitur | Deskripsi |
|-------|-----------|
| **Autorespond** | Pattern-matching auto-reply dengan wildcard, regex, dan fuzzy matching |
| **Self-Learning** | Belajar otomatis dari pesan yang belum terjawab (TF-IDF + sinonim Indonesia) |
| **Groq AI** | Integrasi LLaMA via Groq API dengan memory per-user (30 menit) |
| **AI Queue** | Antrian AI response dengan rate-limit per user |
| **Smart Engagement** | Progress bar, apresiasi pembayar awal, perayaan milestone |
| **Dormant Greeting** | Sapa otomatis anggota yang lama tidak aktif (100+ variasi sapaan) |
| **Message Pool** | Template pesan siap pakai |

### Keuangan
| Fitur | Deskripsi |
|-------|-----------|
| **Iuran** | Tracking iuran anggota via Google Sheets (nominal dan periode dapat dikonfigurasi) |
| **Pengeluaran** | CRUD pencatatan pengeluaran kas |
| **Report** | Laporan otomatis (awal, tengah, akhir bulan) |

### Keamanan & Moderasi
| Fitur | Deskripsi |
|-------|-----------|
| **Antiban** | Warmup 7 hari untuk nomor baru, delay Gaussian, variasi konten |
| **User Ban** | Sistem warning → ban → mute otomatis (3 warning, 5 ban = mute 48 jam) |
| **Rate Limiter** | Throttle request API per IP |

### Analytics & Gamifikasi
| Fitur | Deskripsi |
|-------|-----------|
| **Analytics** | Traffic per jam, arsip 90 hari |
| **Badge System** | 5+ badge: Consistent Payer, Responsive, Helpful, Top Contributor, Perfect Year |
| **Leaderboard** | Ranking bulanan dan tahunan |

### Dashboard Web
- 10 halaman: Dashboard, Analytics, Logs, Bot Control, Broadcast, Commands, Iuran, Autorespond, Users, Login
- Real-time log streaming (SSE)
- Drag-and-drop widget layout
- Responsive (Tailwind CSS)

---

## Tech Stack

| Layer | Teknologi |
|-------|-----------|
| Bot Engine | Node.js ≥ 18 + Baileys |
| API Server | Express 5 |
| AI | Groq (LLaMA, model dapat dipilih di konfigurasi) |
| Database | Google Sheets API + JSON file-based state |
| Dashboard | React 18 + Vite + Tailwind CSS + Recharts |
| Process Manager | PM2 |
| Scheduler | node-cron |

---

## Prasyarat

- **Node.js** ≥ 18.0.0
- **npm** ≥ 8
- **PM2** (`npm install -g pm2`)
- **Google Cloud** service account dengan akses Sheets API
- **Groq API key** (untuk fitur AI, opsional)
- **Nomor WhatsApp** yang akan digunakan sebagai bot

---

## Instalasi

### 1. Clone repository

```bash
git clone https://github.com/racommit/whatsapp-bot-service.git
cd whatsapp-bot-service
```

### 2. Install dependencies

```bash
npm install
```

### 3. Setup credentials

Buat file `credentials.json` di root project berisi service account Google Cloud:

```json
{
  "type": "service_account",
  "project_id": "your-project-id",
  "private_key_id": "...",
  "private_key": "-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n",
  "client_email": "your-sa@your-project.iam.gserviceaccount.com",
  "client_id": "...",
  "auth_uri": "https://accounts.google.com/o/oauth2/auth",
  "token_uri": "https://oauth2.googleapis.com/token"
}
```

> Pastikan service account ini punya akses ke spreadsheet iuran & pengeluaran.

### 4. Setup Groq AI (opsional)

Edit `groq/groq_config.json`:

```json
{
  "apiKey": "gsk_your_groq_api_key",
  "model": "llama-3.3-70b-versatile",
  "enabled": true
}
```

> Model dapat diganti sesuai kebutuhan, misalnya `llama-3.1-8b-instant` untuk respons yang lebih cepat dan hemat kuota.

### 5. Build dashboard

```bash
cd dashboard
npm install
npm run build
cd ..
```

---

## Konfigurasi

### Environment Variables

| Variable | Default | Deskripsi |
|----------|---------|-----------|
| `API_PORT` | `3001` | Port API server |
| `API_KEY` | *(wajib diisi)* | Bearer token untuk autentikasi API dan login dashboard |

> **Penting:** gunakan API key yang panjang dan acak, jangan gunakan nilai default atau mudah ditebak, terutama jika dashboard dapat diakses dari luar jaringan lokal.

### Google Sheets

Bot membaca data dari spreadsheet dengan sheet berikut:
- **Config**: Konfigurasi runtime (key-value), misalnya nama komunitas, nominal iuran, dan pengaturan lain
- **Iuran**: Data pembayaran iuran
- **Pengeluaran**: Data pengeluaran kas

### File Konfigurasi

| File | Fungsi |
|------|--------|
| `credentials.json` | Service account Google Cloud |
| `groq/groq_config.json` | Konfigurasi Groq AI |
| `openclaw_config.json` | Konfigurasi OpenClaw (opsional) |
| `autorespond.json` | Rules auto-reply |
| `nicknames.json` | Mapping nama → nickname |
| `whitelist.json` | Nomor yang di-whitelist |

### Menyesuaikan untuk Komunitas Anda

Hal-hal yang biasanya perlu disesuaikan:
- **Identitas komunitas**: nama dan sapaan, lewat sheet `Config` dan template di `messagePool.js`
- **Nominal & periode iuran**: lewat sheet `Config`
- **Auto-reply**: edit `autorespond.json` atau kelola dari dashboard
- **Nickname anggota**: edit `nicknames.json`

---

## Menjalankan Bot

### Development (manual)

```bash
# Terminal 1: Bot utama
node index.js

# Terminal 2: API server
node api-server.js
```

Saat pertama kali jalan, scan QR code yang muncul di terminal dengan WhatsApp.

### Production (PM2)

```bash
# Start kedua service
pm2 start index.js --name wa-bot
pm2 start api-server.js --name bot-api

# Save config agar auto-start saat reboot
pm2 save
pm2 startup

# Monitor
pm2 logs
pm2 monit
```

### Restart / Stop

```bash
pm2 restart wa-bot bot-api    # restart
pm2 stop wa-bot bot-api       # stop
pm2 delete wa-bot bot-api     # hapus dari PM2
```

---

## Dashboard

Setelah bot dan API server jalan, akses dashboard di:

```
http://localhost:3001
```

Login dengan API key yang sudah Anda atur di environment variable `API_KEY`.

### Halaman Dashboard

| Halaman | Fungsi |
|---------|--------|
| **Dashboard** | Overview status bot, statistik harian |
| **Analytics** | Grafik traffic pesan & trend iuran |
| **Bot Control** | Start/stop/restart bot |
| **Broadcast** | Kirim pesan ke grup |
| **Autorespond** | Kelola rules auto-reply |
| **Iuran** | Status pembayaran & summary |
| **Users** | Ban/unban/mute anggota |
| **Logs** | Real-time log viewer |
| **Commands** | Daftar command tersedia |

---

## API Endpoints

Semua endpoint (kecuali public) memerlukan header:
```
Authorization: Bearer <API_KEY>
```

### Status & Health

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| GET | `/health` | Health check |
| GET | `/api/status` | Status lengkap bot |

### Bot Control

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| POST | `/api/bot/restart` | Restart bot |
| POST | `/api/bot/stop` | Stop bot |
| POST | `/api/bot/start` | Start bot |

### Messaging

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| POST | `/api/broadcast` | Broadcast ke grup |
| POST | `/api/dm/send` | Kirim DM |
| GET | `/api/dm/queue` | Antrian DM |

### Iuran & Keuangan

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| GET | `/api/iuran/summary` | Ringkasan iuran |
| GET | `/api/iuran/leaderboard` | Top payers |
| GET | `/api/iuran/cashflow` | Cash flow |
| GET | `/api/pengeluaran` | List pengeluaran |
| POST | `/api/pengeluaran` | Tambah pengeluaran |

### Autorespond & AI

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| GET | `/api/autorespond/entries` | List rules |
| POST | `/api/autorespond/entries` | Tambah rule |
| GET | `/api/selflearn` | Hasil learning |
| GET | `/api/groq/config` | Config Groq AI |
| PUT | `/api/groq/config` | Update config AI |

### Analytics & Users

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| GET | `/api/analytics` | Data analytics |
| GET | `/api/users` | Semua users |
| POST | `/api/users/:id/ban` | Ban user |
| POST | `/api/users/:id/unban` | Unban user |

### Public (tanpa auth)

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| GET | `/cek-iuran` | Halaman cek iuran (HTML) |
| GET | `/api/public/iuran` | API publik iuran (rate-limited) |

> Lihat `api-server.js` untuk daftar endpoint lengkap (50+ endpoint).

---

## Struktur Project

```
whatsapp-bot-service/
├── index.js              # Bot utama (Baileys + message handler)
├── api-server.js         # REST API server (Express)
├── config.js             # Config loader (Google Sheets)
│
├── autorespond.js        # Auto-reply engine
├── selflearn.js          # Self-learning (TF-IDF)
├── smartEngagement.js    # Engagement system
├── dormant-greeting.js   # Greeting anggota dormant
├── iuran.js              # Tracking iuran (Google Sheets)
├── pengeluaran.js        # Tracking pengeluaran
├── report.js             # Report generator
├── antiban.js            # Anti-ban & warmup system
├── userBan.js            # Ban/warning system
├── badgeSystem.js        # Badge & gamifikasi
├── analytics.js          # Analytics & archiving
├── aiResponseQueue.js    # AI queue manager
├── networkStatus.js      # Connection monitor
├── groupActivity.js      # Group activity tracker
├── nicknames.js          # Nickname mapper
├── messagePool.js        # Message templates
├── ratelimiter.js        # API rate limiter
├── updateLogger.js       # Version logger
├── version.js            # Version manager
├── reportTemplate.js     # Report formatter
│
├── groq/
│   ├── groqClient.js     # Groq API wrapper
│   └── groq_config.json  # Groq config
├── openclawClient.js     # OpenClaw wrapper (disabled)
│
├── utils/
│   └── uang.js           # Currency parser
├── scripts/
│   ├── bump-version.js   # Version bump
│   ├── reset-auth.sh     # Reset WhatsApp session
│   └── ...
│
├── dashboard/            # React dashboard
│   ├── src/
│   │   ├── pages/        # 10 halaman
│   │   ├── components/   # UI components
│   │   ├── context/      # Auth context
│   │   └── api/          # API client
│   ├── dist/             # Build output
│   └── package.json
│
├── baileys_auth/         # WhatsApp session (auto-generated)
├── credentials.json      # Google API key (JANGAN COMMIT)
└── package.json
```

---

## Troubleshooting

### Bot tidak bisa connect
```bash
# Reset session WhatsApp, lalu scan QR ulang
rm -rf baileys_auth/
pm2 restart wa-bot
pm2 logs wa-bot    # lihat QR code di log
```

### Bot sering restart (OOM)
```bash
# Cek memory usage
pm2 monit

# Set memory limit
pm2 start index.js --name wa-bot --max-memory-restart 200M
```

### Google Sheets error
- Pastikan `credentials.json` valid
- Pastikan service account email punya akses **Editor** ke spreadsheet
- Cek apakah Sheets API sudah di-enable di Google Cloud Console

### Dashboard tidak bisa diakses
```bash
# Pastikan API server jalan
pm2 status bot-api

# Rebuild dashboard jika perlu
cd dashboard && npm run build && cd ..
pm2 restart bot-api
```

### Reset semua state
```bash
# Hapus semua state JSON (hati-hati, data hilang)
rm -f *_state.json *_queue.json *_stats.json *_log.json
pm2 restart wa-bot bot-api
```

---

## Resource Usage

| Metrik | Nilai |
|--------|-------|
| RAM (bot) | ~95 MB |
| RAM (API) | ~90 MB |
| CPU | < 1% idle |
| Startup | 3-5 detik |

Jauh lebih ringan dibanding whatsapp-web.js yang butuh 500-800 MB + Chromium.

---

## License

MIT
