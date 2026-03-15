# Opsi Auto-Update Status Bayar Iuran

**Masalah:** Update Sheet masih manual → user yang sudah bayar tetap dapat reminder dari bot.

**Tujuan:** Agar status "sudah bayar" bisa tercatat lebih cepat sehingga bot tidak mengingatkan yang sudah bayar.

---

## Opsi 1: User konfirmasi lewat bot (!sudahbayar)

**Alur:** User kirim **!sudahbayar** ke bot (chat pribadi). Bot mengidentifikasi user dari nomor WA, lalu **mengupdate cell bulan ini** di Sheet untuk user tersebut jadi nominal iuran (Rp 25.000). *(Belum diimplementasikan — siap dipakai saat kamu mau.)*

**Kelebihan:**
- Satu langkah untuk user (tinggal chat bot).
- Bot langsung update Sheet → refresh queue / thank you pakai data terbaru.
- Hanya nomor WA yang terdaftar di Sheet yang bisa konfirmasi (bot cari row by nomor WA).

**Risiko & mitigasi:**
- **Risiko:** User bilang sudah bayar padahal belum.
- **Mitigasi:** Admin bisa pakai command **/revert-bayar [nomor]** untuk kembalikan status bulan ini jadi kosong (opsional, bisa ditambah belakangan). Atau tetap andalkan rekening bank sebagai bukti; konfirmasi bot hanya untuk “catatan” agar reminder berhenti.

**Yang perlu disiapkan:**
- Service account / credentials yang dipakai bot harus punya **akses edit** ke Google Sheet (bukan hanya view). Di Google Drive: Share sheet ke email service account, role **Editor**.
- Scope API di code diubah dari `spreadsheets.readonly` ke `spreadsheets` (untuk modul yang menulis).

---

## Opsi 2: Google Form + Apps Script

**Alur:** Buat Google Form "Konfirmasi pembayaran" (nama, bulan, tanggal). Response Form disambung ke Sheet. Pakai **Apps Script** di Sheet: saat ada response baru, script mengisi cell yang sesuai di sheet Iuran (row sesuai nama/nomor, kolom sesuai bulan).

**Kelebihan:**
- Bot tidak perlu akses tulis ke Sheet; tetap read-only.
- Form bisa dipakai siapa saja (link dibagikan ke grup).

**Kekurangan:**
- User harus buka link Form, isi, submit (bukan dari WA saja).
- Perlu setup dan rawatan Apps Script + struktur Form.

---

## Opsi 3: Konfirmasi user + approval admin

**Alur:** User kirim !sudahbayar → bot **tidak langsung** update Sheet, tapi mencatat "User X minta konfirmasi bayar" (file atau sheet "Pending konfirmasi"). Admin cek (rekening/transfer), lalu pakai command **/approve-bayar 628xxx** → bot baru update Sheet.

**Kelebihan:**
- Validasi manusia sebelum status berubah; cocok kalau ingin zero false positive.

**Kekurangan:**
- Tetap ada delay sampai admin approve; user bisa tetap dapat reminder sampai di-approve.

---

## Rekomendasi

- **Opsi 1** paling praktis: saat siap, bisa diimplementasikan (command **!sudahbayar** via chat pribadi + bot update Sheet + clear cache). Pastikan **Google Sheet dishare ke email service account** dengan role **Editor**.
- Jika mau tambah pengamanan, bisa tambah command **/revert-bayar [nomor]** untuk admin membatalkan konfirmasi bulan ini.
