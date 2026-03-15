import { useState } from 'react'
import { Card, CardHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Alert } from '../components/ui/Alert'

const COMMANDS = [
  // ── User Commands (!) ──
  {
    cmd: '!iuran [nama]',
    aliases: ['!cekiuran'],
    category: 'Iuran',
    description: 'Cek status iuran pribadi berdasarkan nama. Menampilkan detail pembayaran per bulan.',
    scope: 'DM',
    access: 'Semua',
  },
  {
    cmd: '!bayar',
    aliases: [],
    category: 'Iuran',
    description: 'Konfirmasi pembayaran iuran. Admin memverifikasi via Google Sheets.',
    scope: 'DM',
    access: 'Semua',
  },
  {
    cmd: '!summary',
    aliases: ['!rekap'],
    category: 'Iuran',
    description: 'Tampilkan ringkasan iuran seluruh anggota di grup.',
    scope: 'Grup',
    access: 'Admin',
  },
  {
    cmd: '!report',
    aliases: ['!laporan'],
    category: 'Laporan',
    description: 'Generate dan kirim laporan lengkap (iuran, aktivitas, dll). Di grup akan dikirim via DM.',
    scope: 'DM / Grup',
    access: 'Semua',
  },
  {
    cmd: '!badge',
    aliases: [],
    category: 'Gamifikasi',
    description: 'Lihat badge dan poin yang dimiliki.',
    scope: 'Grup',
    access: 'Semua',
  },
  {
    cmd: '!leaderboard',
    aliases: ['!lb'],
    category: 'Gamifikasi',
    description: 'Tampilkan papan peringkat aktivitas anggota.',
    scope: 'Grup',
    access: 'Semua',
  },
  {
    cmd: '!ban',
    aliases: [],
    category: 'Moderasi',
    description: 'Blokir pengguna dari interaksi dengan bot.',
    scope: 'Grup',
    access: 'Admin',
  },
  {
    cmd: '!unban',
    aliases: [],
    category: 'Moderasi',
    description: 'Pulihkan akses pengguna yang sebelumnya di-ban.',
    scope: 'Grup',
    access: 'Admin',
  },
  {
    cmd: '!ping',
    aliases: [],
    category: 'Utilitas',
    description: 'Cek apakah bot aktif dan responsif.',
    scope: 'DM / Grup',
    access: 'Semua',
  },
  {
    cmd: '!version',
    aliases: [],
    category: 'Utilitas',
    description: 'Tampilkan versi bot, build number, tanggal rilis, dan 3 perubahan terakhir.',
    scope: 'DM / Grup',
    access: 'Semua',
  },
  {
    cmd: '!help',
    aliases: ['!bantuan'],
    category: 'Utilitas',
    description: 'Tampilkan daftar command yang tersedia.',
    scope: 'DM / Grup',
    access: 'Semua',
  },
  {
    cmd: '!bukber',
    aliases: [],
    category: 'Event',
    description: 'Informasi dan konfirmasi kehadiran buka bersama.',
    scope: 'Grup',
    access: 'Semua',
  },

  // ── Admin Slash Commands (/) ──
  {
    cmd: '/iuran-lunas [nama] [nominal] [bulan]',
    aliases: [],
    category: 'Iuran',
    description: 'Tandai iuran anggota sebagai lunas. Nominal dan bulan opsional. Contoh: /iuran-lunas Budi 150000 2026-3',
    scope: 'DM',
    access: 'Admin',
  },
  {
    cmd: '/status',
    aliases: [],
    category: 'Bot Control',
    description: 'Status lengkap bot: memory, CPU, jumlah pesan hari ini (total/DM/grup), uptime, koneksi.',
    scope: 'DM',
    access: 'Admin',
  },
  {
    cmd: '/ping',
    aliases: [],
    category: 'Bot Control',
    description: 'Test konektivitas bot secara cepat.',
    scope: 'DM',
    access: 'Admin',
  },
  {
    cmd: '/queue',
    aliases: [],
    category: 'DM Queue',
    description: 'Tampilkan status antrian DM: pending, sukses, gagal, dan daftar penerima yang belum terkirim.',
    scope: 'DM',
    access: 'Admin',
  },
  {
    cmd: '/send-dm',
    aliases: [],
    category: 'DM Queue',
    description: 'Trigger manual proses pengiriman DM dari antrian yang pending.',
    scope: 'DM',
    access: 'Admin',
  },
  {
    cmd: '/refresh-queue',
    aliases: [],
    category: 'DM Queue',
    description: 'Refresh antrian DM dari data iuran terbaru (re-pull yang belum bayar).',
    scope: 'DM',
    access: 'Admin',
  },
  {
    cmd: '/mark-done [nomor]',
    aliases: [],
    category: 'DM Queue',
    description: 'Tandai DM ke nomor tertentu sebagai sukses secara manual. Contoh: /mark-done 6281234567890',
    scope: 'DM',
    access: 'Admin',
  },
  {
    cmd: '/dm-pause',
    aliases: [],
    category: 'DM Queue',
    description: 'Pause semua DM otomatis (tagihan, AI, thank you). Persisten setelah restart.',
    scope: 'DM',
    access: 'Admin',
  },
  {
    cmd: '/dm-resume',
    aliases: [],
    category: 'DM Queue',
    description: 'Resume antrian DM setelah di-pause manual.',
    scope: 'DM',
    access: 'Admin',
  },
  {
    cmd: '/dm-status',
    aliases: [],
    category: 'DM Queue',
    description: 'Tampilkan status pause DM: tipe pause, jumlah failure, waktu auto-resume.',
    scope: 'DM',
    access: 'Admin',
  },
  {
    cmd: '/thank-queue',
    aliases: [],
    category: 'DM Queue',
    description: 'Tampilkan status antrian thank you: pending, terkirim, gagal, dan daftar penerima.',
    scope: 'DM',
    access: 'Admin',
  },
  {
    cmd: '/ai-status',
    aliases: [],
    category: 'AI',
    description: 'Tampilkan status AI gateway (OpenClaw): online/offline, model, queue stats, daily limits.',
    scope: 'DM',
    access: 'Admin',
  },
  {
    cmd: '/ai-toggle',
    aliases: [],
    category: 'AI',
    description: 'Aktifkan atau nonaktifkan fitur AI response.',
    scope: 'DM',
    access: 'Admin',
  },
  {
    cmd: '/test-hof',
    aliases: [],
    category: 'Bot Control',
    description: 'Test generate Hall of Fame dari Google Sheets dan kirim ke grup testing.',
    scope: 'DM',
    access: 'Admin',
  },
]

const CATEGORIES = ['Semua', ...new Set(COMMANDS.map(c => c.category))]

const catColors = {
  'Iuran':       'bg-blue-950/50 text-blue-400',
  'Laporan':     'bg-amber-950/50 text-amber-400',
  'Gamifikasi':  'bg-violet-950/50 text-violet-400',
  'Moderasi':    'bg-red-950/50 text-red-400',
  'Utilitas':    'bg-zinc-800 text-zinc-400',
  'Event':       'bg-emerald-950/50 text-emerald-400',
  'Bot Control': 'bg-sky-950/50 text-sky-400',
  'DM Queue':    'bg-teal-950/50 text-teal-400',
  'AI':          'bg-purple-950/50 text-purple-400',
}

const accessColors = {
  Admin: 'warning',
  Semua: 'neutral',
}

export default function Commands() {
  const [search, setSearch]   = useState('')
  const [category, setCategory] = useState('Semua')

  const filtered = COMMANDS.filter(c => {
    const matchSearch = !search ||
      c.cmd.includes(search.toLowerCase()) ||
      c.description.toLowerCase().includes(search.toLowerCase()) ||
      c.aliases.some(a => a.includes(search.toLowerCase()))
    const matchCat = category === 'Semua' || c.category === category
    return matchSearch && matchCat
  })

  return (
    <div className="space-y-5">
      <Alert
        type="info"
        title="Mode Read-Only"
        message="Daftar command ini bersifat statis berdasarkan kode bot. Untuk CRUD command via dashboard, diperlukan endpoint API tambahan di api-server.js."
      />

      {/* Filter bar */}
      <Card>
        <div className="flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-48">
            <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              type="text"
              placeholder="Cari command..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-sm border border-zinc-700 bg-zinc-800 text-zinc-200 placeholder:text-zinc-600 rounded-lg focus:outline-none focus:border-zinc-500"
            />
          </div>

          <div className="flex gap-1 flex-wrap">
            {CATEGORIES.map(cat => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  category === cat
                    ? 'bg-zinc-100 text-zinc-900'
                    : 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Table */}
      <Card padding={false}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-800">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">Daftar Command</h3>
            <p className="text-xs text-zinc-400 mt-0.5">{filtered.length} command</p>
          </div>
        </div>

        {/* Desktop table */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-800">
                {['Command', 'Kategori', 'Deskripsi', 'Scope', 'Akses'].map(h => (
                  <th key={h} className="text-left px-4 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-widest first:pl-5">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center py-12 text-sm text-zinc-400">
                    Tidak ada command yang cocok
                  </td>
                </tr>
              ) : (
                filtered.map((c, i) => (
                  <tr key={i} className="border-b border-zinc-800/60 last:border-0 hover:bg-zinc-800/40 transition-colors">
                    <td className="px-5 py-3 font-mono font-semibold text-emerald-400 whitespace-nowrap text-sm">
                      <div>{c.cmd}</div>
                      {c.aliases.length > 0 && (
                        <div className="text-[10px] text-zinc-600 mt-0.5 font-normal">{c.aliases.join(', ')}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${catColors[c.category] || 'bg-zinc-800 text-zinc-400'}`}>
                        {c.category}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-zinc-400 text-xs max-w-xs">{c.description}</td>
                    <td className="px-4 py-3 text-zinc-600 whitespace-nowrap text-xs font-mono">{c.scope}</td>
                    <td className="px-4 py-3.5">
                      <Badge variant={accessColors[c.access] || 'neutral'}>{c.access}</Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile list */}
        <div className="sm:hidden divide-y divide-zinc-800">
          {filtered.map((c, i) => (
            <div key={i} className="px-4 py-3.5">
              <div className="flex items-start justify-between gap-2 mb-1.5">
                <code className="text-sm font-bold text-emerald-400 font-mono">{c.cmd}</code>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${catColors[c.category] || 'bg-zinc-100'}`}>
                    {c.category}
                  </span>
                  <Badge variant={accessColors[c.access] || 'neutral'} className="text-[10px]">{c.access}</Badge>
                </div>
              </div>
              <p className="text-xs text-zinc-500">{c.description}</p>
              {c.aliases.length > 0 && (
                <p className="text-[10px] text-zinc-400 mt-1">Alias: {c.aliases.join(', ')}</p>
              )}
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}
