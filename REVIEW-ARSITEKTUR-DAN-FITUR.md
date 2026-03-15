# Review Kode & Arsitektur — Bot Angkatan

Dokumen ini berisi hasil review arsitektur, potensi pengembangan fitur, dan kesesuaian pengguna untuk **Bot Angkatan** (WhatsApp bot berbasis Baileys untuk manajemen iuran/komunitas angkatan).

---

## 1. Ringkasan Arsitektur Saat Ini

### 1.1 Stack & Alur Data

| Komponen | Teknologi | Peran |
|----------|-----------|--------|
| WhatsApp | Baileys (@whiskeysockets/baileys) | Koneksi WA, kirim/terima pesan |
| Konfigurasi | Google Sheets (Config sheet) | Config dinamis (mis. `bot_active`) |
| Data Iuran | Google Sheets (Iuran, Pengeluaran) | Sumber kebenaran iuran & laporan |
| State | File JSON (dm_queue, message_stats, groupActivity, dll.) | Queue DM, statistik, cooldown |
| API Dashboard | Express (api-server.js) | Status bot, logs, kontrol (restart/stop) |

### 1.2 Modul Utama

```
index.js                 → Entry point, handler pesan, cron, koneksi Baileys
config.js                → Baca config dari Google Sheets
report.js                → Generate laporan bulanan (sudah/belum bayar, kas)
reportTemplate.js        → Template teks laporan
reportGuard.js           → Batasan kirim laporan (per phase per bulan)
iuran.js                 → Cek iuran per nama, summary, cache spreadsheet
smartEngagement.js       → Progress bar, early bird, DM dengan payment link, Hall of Fame
groupActivity.js         → Cooldown “bot boleh bicara” (24 jam sejak manusia)
messagePool.js           → Pesan “sepi ringan”, insight iuran, event calendar
userBan.js               → Anti-spam, ban otomatis
ratelimiter.js           → Rate limit per user (cooldown, quota)
networkStatus.js         → Offline/online, announce “bot kembali”
badgeSystem.js           → Badge (consistent payer, dll.) — belum terintegrasi penuh
api-server.js            → REST API untuk dashboard/monitoring
utils/uang.js            → Parse nominal Rupiah
version.js + updateLogger → Versi & changelog
```

### 1.3 Kekuatan Arsitektur

- **Pemisahan tanggung jawab**: Laporan, iuran, engagement, queue DM, dan network status masing-masing di modul terpisah.
- **Proteksi anti-spam**: Rate limit, daily quota (total/DM/grup), cooldown grup 24 jam, user ban.
- **Sumber data tunggal**: Google Sheets sebagai sumber kebenaran; bot hanya baca (readonly).
- **Cron jelas**: Laporan (3/14/27), refresh queue jam 8, proses DM jam 9–19, reset harian tengah malam, progress/early bird terjadwal.
- **Queue DM terkelola**: Retry 7 hari, batch + jeda, penandaan sukses/gagal.

---

## 2. Temuan & Risiko

### 2.1 Bug / Inkonsistensi

1. **API Server — `generateDMReminderMessage` tidak ada**  
   - `api-server.js` memanggil `generateDMReminderMessage("Contoh Nama")` dari `iuran.js`.  
   - Di `iuran.js` tidak ada fungsi tersebut; template DM ada di `smartEngagement.js` (`getVariedMessageWithPaymentLink`).  
   - **Dampak**: Endpoint `GET /api/messages/pending` bisa throw saat mengambil `messagePreview`.  
   - **Rekomendasi**: Ganti panggilan ke `getVariedMessageWithPaymentLink` (dari `smartEngagement`) dengan parameter contoh, atau tampilkan string statis sebagai preview.

2. **Early Bird — `sudahList` kosong**  
   - `checkAndSendEarlyBird` di `smartEngagement.js` memakai `summary.sudahList` (array `{ nama }`).  
   - `getIuranSummary()` di `iuran.js` tidak mengembalikan `sudahList`.  
   - Di `index.js` dipakai `sudahList: summary.sudahList || []`, sehingga daftar nama early bird kosong.  
   - **Dampak**: Pesan early bird terkirim tanpa daftar nama (atau hanya “dan X lainnya”).  
   - **Rekomendasi**: Tambah `sudahList` di return `getIuranSummary` (dari baris yang `nominal > 0`), atau panggil `getAllMembersStatus` dan filter `status === 'lunas'` lalu pass ke early bird.

3. **reportGuard — `reason` saat tidak allowed**  
   - `canSendReport()` mengembalikan `{ allowed: false, key }` tanpa field `reason`.  
   - Di `index.js` dipakai `guard.reason` di log.  
   - **Dampak**: Log tampil `Skip report: undefined`.  
   - **Rekomendasi**: Tambah `reason: 'already_sent_this_phase'` (atau serupa) ketika `allowed: false`.

### 2.2 Hardcode & Konfigurasi

- **GROUP_ID, GROUP_ID_TESTING**: Hardcode di `index.js`. Untuk multi-grup atau lingkungan lain, lebih aman dari env atau config sheet.
- **SPREADSHEET_ID**: Ada di `config.js`, `report.js`, `iuran.js`, dan di dalam `index.js` (Hall of Fame). Sebaiknya satu sumber (config atau env).
- **ADMIN_NUMBERS**: Hardcode di `index.js`. Bisa dipindah ke config sheet atau env agar bisa diubah tanpa deploy.
- **Nominal rekening, nomor rekening**: Di `iuran.js` dan `smartEngagement.js`. Idealnya dari config/Sheets supaya mudah diubah.

### 2.3 Keamanan

- **API_KEY** di `api-server.js`: Default `"your-secret-api-key-change-this"`. Harus diganti dan di-set lewat env (`API_KEY`) di production.
- **credentials.json**: Google service account. Pastikan tidak ikut commit; sudah standar untuk Sheets API.

---

## 3. Potensi Pengembangan Fitur

### 3.1 Kesesuaian Pengguna (Persona: Pengurus Angkatan / Alumni)

- **Sudah sesuai**: Laporan bulanan, cek iuran per nama (!iuran), pengingat DM, progress/early bird, Hall of Fame, anti-spam, jadwal jelas.
- **Bisa ditingkatkan**:
  - **Konfirmasi terima bayar**: Bot hanya baca Sheets; tidak ada konfirmasi otomatis “Terima kasih, pembayaran X tercatat”. Bisa tambah webhook/script yang dipicu saat baris di Sheet di-update, lalu kirim DM/Sebarkan “sudah tercatat”.
  - **Link bayar per user**: `generatePaymentLink` di `smartEngagement` sudah ada (manual + seabank deep link). Bisa diekspos di !iuran dan di DM pengingat agar satu tempat.
  - **Badge system**: `badgeSystem.js` ada tapi tidak dipanggil dari `index.js`. Bisa integrasikan: setelah laporan atau saat !iuran, tampilkan badge yang sudah diraih.
  - **Multi-grup**: Saat ini satu grup utama + satu grup testing. Jika nanti ada beberapa angkatan/grup, perlu abstraksi “target group” dari config/Sheets.

### 3.2 Fitur Baru yang Masuk Akal

1. **!bantuan / !help**  
   Daftar singkat perintah (!ping, !version, !report, !iuran) dan siapa yang boleh pakai (admin vs member). Mengurangi pertanyaan berulang.

2. **Notifikasi “terima kasih” setelah bayar**  
   Jika ada mekanisme update Sheet (manual atau form), trigger bot untuk kirim DM “Pembayaran [bulan] sudah tercatat. Terima kasih.” Bisa pakai `sendThankYou` di `smartEngagement` atau pesan khusus.

3. **Laporan singkat per minggu (opsional)**  
   Selain laporan 3/14/27, opsi “ringkasan mingguan” (mis. setiap Senin) untuk progres tanpa detail penuh.

4. **Dashboard web sederhana**  
   API sudah ada; bisa tambah halaman web yang menampilkan status bot, queue DM, grafik progres iuran (dari `/api/iuran/summary`), dan log error. Berguna untuk pengurus non-teknis.

5. **Event reminder dari messagePool**  
   `messagePool.js` punya EVENTS dan `getNextEvent`. Bisa cron atau interval yang mengirim pengingat “H-7 / H-3 / H-1” ke grup untuk event terdekat.

6. **Whitelist grup**  
   Saat ini bot merespon di GROUP_ID dan GROUP_ID_TESTING. Bisa tambah whitelist (env/Sheets) agar hanya grup yang terdaftar yang dilayani.

### 3.3 Peningkatan Teknis (Tanpa Mengubah Fitur)

- **Env untuk semua ID dan secret**: GROUP_ID, SPREADSHEET_ID, ADMIN_NUMBERS, API_KEY, nominal/rekening. Satu file `.env.example` untuk dokumentasi.
- **Satu modul config**: Gabung config Sheets + env; modul lain hanya `require('./config')` untuk spreadsheet ID, grup, dll.
- **Struktur handler perintah**: Pisahkan blok `if (cmd === '...')` di `index.js` ke object/map “command → handler” supaya tambah perintah baru cukup satu tempat.
- **Logging**: Ganti `console.log` dengan logger (mis. pino yang sudah dipakai Baileys) dengan level (info/warn/error) agar production lebih enak di-filter.
- **Tes otomatis**: Unit test untuk `parseRupiah`, `getReportPhase`, `getIuranSummary`, dan fungsi murni di report/iuran/smartEngagement agar refactor aman.

---

## 4. Rekomendasi Prioritas

| Prioritas | Aksi | Alasan |
|-----------|------|--------|
| Tinggi | Perbaiki bug `generateDMReminderMessage` di api-server | Mencegah error 500 di dashboard |
| Tinggi | Isi `sudahList` untuk early bird (dari getIuranSummary/getAllMembersStatus) | Early bird bermakna untuk pengguna |
| Sedang | Tambah `reason` di reportGuard saat allowed: false | Log lebih jelas |
| Sedang | Pindah GROUP_ID, SPREADSHEET_ID, ADMIN ke env/config | Fleksibel dan aman |
| Sedang | Tambah !bantuan / !help | Kurangi beban dukungan |
| Rendah | Integrasi badgeSystem ke flow bot | Nilai tambah engagement |
| Rendah | Dashboard web + event reminder dari messagePool | Nilai tambah untuk pengurus |

---

## 5. Kesimpulan

Arsitektur bot sudah jelas dan cocok untuk use case “pengurus angkatan + alumni”: satu sumber data (Sheets), queue DM terkontrol, laporan terjadwal, dan proteksi spam. Kesesuaian untuk pengguna (pengurus/alumni) sudah baik; yang masih bisa ditingkatkan terutama konfirmasi bayar, ekspos link bayar, dan integrasi badge.

Perbaikan bug kecil (API message preview, early bird list, reportGuard reason) dan pemusatan konfigurasi (env/config) akan membuat kode lebih maintainable dan siap untuk penambahan fitur seperti multi-grup, dashboard, dan event reminder.

---

*Review dibuat berdasarkan snapshot kode pada Februari 2025.*
