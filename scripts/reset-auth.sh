#!/bin/bash
# Reset WhatsApp auth session dan restart bot
# Gunakan jika bot terus-menerus conflict (error 440)

BOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
AUTH_DIR="$BOT_DIR/baileys_auth"
BACKUP_DIR="$BOT_DIR/baileys_auth_backup_$(date +%Y%m%d_%H%M%S)"

echo "=== RESET AUTH BOT ANGKATAN ==="
echo ""

# 1. Hentikan proses bot yang berjalan
echo "[1/4] Menghentikan proses bot..."
pkill -f "node.*index.js" 2>/dev/null && echo "     Bot dihentikan." || echo "     Bot tidak sedang berjalan."
sleep 2

# 2. Backup auth lama
echo "[2/4] Backup auth ke $BACKUP_DIR ..."
cp -r "$AUTH_DIR" "$BACKUP_DIR" 2>/dev/null && echo "     Backup berhasil." || echo "     Tidak ada auth untuk dibackup."

# 3. Hapus auth lama
echo "[3/4] Menghapus auth lama..."
rm -rf "$AUTH_DIR"
mkdir -p "$AUTH_DIR"
echo "     Auth dihapus."

# 4. Hapus lock file jika ada
rm -f "$BOT_DIR/bot.lock" 2>/dev/null

echo ""
echo "[4/4] Selesai!"
echo ""
echo "Sekarang jalankan bot dengan:"
echo "  cd $BOT_DIR && node index.js"
echo ""
echo "Lalu scan QR code yang muncul di terminal."
echo "Backup auth lama tersimpan di: $BACKUP_DIR"
