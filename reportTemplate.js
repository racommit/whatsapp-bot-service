// reportTemplate.js
const { getNickname } = require("./nicknames");

function separator() {
  return "────────────────────────";
}


function formatRupiah(num) {
  return `Rp ${num.toLocaleString("id-ID")}`;
}

function headerStatus({ phase, bulan, belum, total }) {
  let status;
  if (belum === 0) {
    status = "🟢 CAKEP! Semua sudah berkontribusi";
  } else if (belum <= 30) {
    status = "🟡 Dikit lagi elah yang belum bayar";
  } else {
    status = "🔴 Perlu perhatian: masih banyak yang belum berkontribusi";
  };

  return `📌 STATUS BULAN ${bulan.toUpperCase()}
${status}
`;
}

function ringkasan({ total, sudah, belum }) {
  const persen = total ? Math.round((sudah / total) * 100) : 0;

  return `📊 RINGKASAN BULANAN
👥 Total alumni tercatat : ${total} orang
✅ Sudah berkontribusi   : ${sudah} orang (${persen}%)
❌ Belum berkontribusi   : ${belum} orang`;
}


function belumSection({ phase, belum, total }) {
  if (phase === "awal") {
    return `Pada belum bayar: ${belum.length} dari ${total} alumni\n
ℹ️ Masih awal bulan, laporan akan diperbarui secara berkala.`;
  }

  if (phase === "tengah" && belum.length > 10) {
    return `Pada belum bayar: ${belum.length} dari ${total} alumni\n
⚠️ Mohon perhatian, jumlah ini masih cukup banyak.
(Detail akan ditampilkan di laporan akhir bulan)`;
  }

  if (!belum.length) {
    return "🎉 Seluruh alumni sudah berkontribusi bulan ini. Terima kasih 🙏";
  }

  return `❌ Belum berkontribusi (${belum.length} orang):
${belum.map(o => `- ${o.nama}`).join("\n")}

🙏 Mohon kerja samanya agar iuran bulan ini dapat segera diselesaikan.`;
}


function kasBulanan({ masuk, keluar, sisa }) {
  return `💰 Total iuran masuk bulan ini:
${formatRupiah(masuk)}

💸 Pengeluaran bulan ini:
${keluar.details.length ? keluar.details.join("\n") : "- Tidak ada pengeluaran tercatat"}

💵 Sisa iuran bulan ini (snapshot):
${formatRupiah(sisa)}
`;
}


function kasTotal({ totalIuran, totalKeluar, saldo }) {
  let status;
  if (saldo < 500000) status = "⚠️ Perhatian: saldo kas relatif rendah";
  else status = "";

  return `🏦 POSISI KAS KESELURUHAN

💰 Total iuran terkumpul:
${formatRupiah(totalIuran)}

💸 Total pengeluaran:
${formatRupiah(totalKeluar)}

💵 Saldo kas saat ini:
${formatRupiah(saldo)}
${status}`;
}


function footer({ closing }) {
  return `🏦 Informasi Pembayaran\n
Rp 25.000 / orang / bulan
SEABANK 901905306899
a.n. Mufid

🗓️ Update terakhir:
${new Date().toLocaleDateString("id-ID")}

📌 Catatan:
Data akan diperbarui pada fase laporan berikutnya.

${closing}`;
}


module.exports = {
  separator,
  headerStatus,
  ringkasan,
  belumSection,
  kasBulanan,
  kasTotal,
  footer,
};
