# Changelog

Semua perubahan penting pada project ini akan didokumentasikan di file ini.

Format berdasarkan [Keep a Changelog](https://keepachangelog.com/id-ID/1.0.0/),
dan project ini mengikuti [Semantic Versioning](https://semver.org/lang/id/).

## Panduan Update

Setiap kali melakukan update, WAJIB:
1. Update versi di `package.json`
2. Update versi di `version.js` (VERSION.current dan VERSION_HISTORY)
3. Tambahkan entry baru di file ini (CHANGELOG.md)
4. Jalankan `npm run version:check` untuk verifikasi

### Tipe Perubahan
- `Added` - Fitur baru
- `Changed` - Perubahan pada fitur yang sudah ada
- `Deprecated` - Fitur yang akan dihapus di versi mendatang
- `Removed` - Fitur yang dihapus
- `Fixed` - Perbaikan bug
- `Security` - Perbaikan keamanan

---

## [Unreleased]

### Added
- (Tulis fitur baru di sini sebelum release)

### Changed
- (Tulis perubahan di sini sebelum release)

### Fixed
- (Tulis perbaikan bug di sini sebelum release)

---

## [2.1.0] - 2026-02-08

### Codename: (tambahkan codename)

Feature Release

### Added
-

### Changed
-

### Fixed
-

---

## [2.0.1] - 2026-02-02

### Codename: (tambahkan codename)

Patch Release

### Added
-

### Changed
-

### Fixed
-

---

## [2.0.0] - 2026-01-31

### Codename: Baileys Migration

Versi major dengan migrasi library WhatsApp dari `whatsapp-web.js` ke `@whiskeysockets/baileys`.

### Added
- Native multi-device support
- Auto-reconnect mechanism yang lebih reliable
- Connection state management yang lebih baik
- QR code terminal display untuk pairing
- Pino logger untuk logging yang lebih terstruktur

### Changed
- **BREAKING**: Library WhatsApp berubah dari whatsapp-web.js ke Baileys
- **BREAKING**: Struktur message handler berubah
- **BREAKING**: Authentication flow berubah (folder auth baru)
- Memory usage lebih efisien (50% lebih hemat)
- Rate limiting algorithm yang lebih baik
- Message queuing system yang lebih robust

### Removed
- Dependency puppeteer (tidak diperlukan lagi)
- Chromium browser requirement
- LocalAuth dari whatsapp-web.js

### Migration Notes
- Hapus folder `.wwebjs_auth` lama
- Scan ulang QR code untuk autentikasi baru
- Lihat `README-BAILEYS.md` untuk panduan lengkap

---

## [1.0.0] - 2026-01-29

### Codename: Initial Release

Versi pertama Bot Angkatan dengan fitur lengkap.

### Added
- WhatsApp bot core dengan whatsapp-web.js
- Iuran tracking system (integrasi Google Sheets)
- Monthly report generation
- Badge/achievement system
- Smart engagement dengan progress tracking
- Group activity monitoring
- User ban/warning system
- Rate limiting protection
- Message queue untuk DM batch
- Network status monitoring
- Scheduled tasks dengan node-cron

### Technical
- Node.js >= 18.0.0
- Google Sheets API integration
- JSON-based state persistence

---

## Version History Summary

| Version | Date | Codename | Type |
|---------|------|----------|------|
| 2.1.0 | 2026-02-08 | (codename) | Minor |
| 2.0.1 | 2026-02-02 | (codename) | Patch |
| 2.0.0 | 2026-01-31 | Baileys Migration | Major |
| 1.0.0 | 2026-01-29 | Initial Release | Major |

---

## Cara Membaca Versi

Format: `MAJOR.MINOR.PATCH`

- **MAJOR**: Perubahan yang tidak backward-compatible (breaking changes)
- **MINOR**: Penambahan fitur baru yang backward-compatible
- **PATCH**: Perbaikan bug yang backward-compatible

Contoh:
- `1.0.0` -> `2.0.0`: Major update, ada breaking changes
- `2.0.0` -> `2.1.0`: Fitur baru ditambahkan
- `2.1.0` -> `2.1.1`: Bug fix
