import { useState, useEffect, useCallback } from 'react'
import { api } from '../api/client'
import { PageSpinner } from '../components/ui/Spinner'
import { Modal, ConfirmModal } from '../components/ui/Modal'
import { Button } from '../components/ui/Button'
import { usePrivacy } from '../stores/privacy'

function formatRp(n) {
  return 'Rp ' + Number(n || 0).toLocaleString('id-ID')
}

// ==========================================
// MAIN TABS
// ==========================================
const MAIN_TABS = [
  { key: 'iuran', label: 'Iuran' },
  { key: 'cashflow', label: 'Cashflow' },
  { key: 'leaderboard', label: 'Leaderboard' },
  { key: 'pengeluaran', label: 'Pengeluaran' },
]

export default function Iuran() {
  const [mainTab, setMainTab] = useState('iuran')

  return (
    <div className="flex flex-col gap-4 h-full">
      {/* Main tab navigation */}
      <div className="flex gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-1 flex-shrink-0">
        {MAIN_TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setMainTab(t.key)}
            className={`px-4 py-2 rounded-md text-xs font-medium transition-colors flex-1 ${
              mainTab === t.key
                ? 'bg-zinc-700 text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {mainTab === 'iuran' && <IuranTab />}
      {mainTab === 'cashflow' && <CashflowTab />}
      {mainTab === 'leaderboard' && <LeaderboardTab />}
      {mainTab === 'pengeluaran' && <PengeluaranTab />}
    </div>
  )
}

// ==========================================
// IURAN TAB (existing functionality)
// ==========================================
function IuranTab() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState('belum')
  const privacyOn = usePrivacy()
  const blur = privacyOn ? 'privacy-blur' : ''

  const fetchData = useCallback(async () => {
    try {
      const res = await api.getIuranSummary()
      setData(res.data)
    } catch {
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData()
    const id = setInterval(fetchData, 30000)
    return () => clearInterval(id)
  }, [fetchData])

  if (loading) return <div className="flex items-center justify-center h-full"><PageSpinner /></div>
  if (!data || data.error) return <div className="flex items-center justify-center h-full"><p className="text-sm text-zinc-500">Data iuran tidak tersedia</p></div>

  const sudahList = data.sudahList || []
  const belumList = data.belumList || []
  const progress = data.progress || 0
  const q = search.toLowerCase()
  const filteredSudah = q ? sudahList.filter(m => m.nama.toLowerCase().includes(q)) : sudahList
  const filteredBelum = q ? belumList.filter(m => m.nama.toLowerCase().includes(q)) : belumList
  const activeList = tab === 'belum' ? filteredBelum : filteredSudah

  return (
    <>
      <div className="flex-shrink-0">
        <h1 className="text-lg font-bold text-zinc-100">Iuran {data.bulanFormatted || ''}</h1>
        <p className="text-xs text-zinc-500 mt-0.5">Status pembayaran iuran bulan ini</p>
      </div>

      {/* Stats cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-shrink-0">
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 text-center">
          <p className="text-2xl font-bold font-mono text-zinc-100">{data.totalAnggota}</p>
          <p className="text-[11px] text-zinc-500 mt-1">Total Anggota</p>
        </div>
        <div className="bg-zinc-900 border border-emerald-900/40 rounded-xl p-4 text-center">
          <p className="text-2xl font-bold font-mono text-emerald-400">{data.sudah}</p>
          <p className="text-[11px] text-zinc-500 mt-1">Sudah Bayar</p>
        </div>
        <div className="bg-zinc-900 border border-red-900/40 rounded-xl p-4 text-center">
          <p className="text-2xl font-bold font-mono text-red-400">{data.belum}</p>
          <p className="text-[11px] text-zinc-500 mt-1">Belum Bayar</p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 text-center">
          <p className="text-2xl font-bold font-mono text-amber-400">{formatRp(data.total)}</p>
          <p className="text-[11px] text-zinc-500 mt-1">Terkumpul</p>
        </div>
      </div>

      {/* Progress bar */}
      <div className="flex-shrink-0 bg-zinc-900 border border-zinc-800 rounded-xl p-4">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs text-zinc-400 font-medium">Progress Pembayaran</span>
          <span className="text-sm font-bold font-mono text-zinc-100">{progress}%</span>
        </div>
        <div className="h-3 bg-zinc-800 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-700 ${
              progress >= 80 ? 'bg-emerald-500' : progress >= 50 ? 'bg-amber-500' : 'bg-red-500'
            }`}
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="flex justify-between mt-1.5">
          <span className="text-[10px] text-zinc-600 font-mono">{data.sudah}/{data.totalAnggota} orang</span>
          <span className="text-[10px] text-zinc-600 font-mono">{formatRp(data.total)} / {formatRp(data.totalAnggota * 25000)}</span>
        </div>
      </div>

      {/* Search + Tab */}
      <div className="flex flex-col sm:flex-row gap-2 flex-shrink-0">
        <div className="relative flex-1">
          <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="text"
            placeholder="Cari nama..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2.5 bg-zinc-900 border border-zinc-800 rounded-lg text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-600 transition-colors"
          />
        </div>
        <div className="flex gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-1">
          <button
            onClick={() => setTab('belum')}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-medium transition-colors ${
              tab === 'belum' ? 'bg-red-950/60 text-red-400 border border-red-800/40' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-red-500" />
            Belum Bayar ({filteredBelum.length})
          </button>
          <button
            onClick={() => setTab('sudah')}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-medium transition-colors ${
              tab === 'sudah' ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-800/40' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            Sudah Bayar ({filteredSudah.length})
          </button>
        </div>
      </div>

      {/* Member list */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {activeList.length === 0 ? (
          <div className="flex items-center justify-center h-32">
            <p className="text-sm text-zinc-600">
              {search ? 'Tidak ada hasil pencarian' : tab === 'belum' ? 'Semua sudah bayar!' : 'Belum ada yang bayar'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {activeList.map((m, i) => (
              <div
                key={i}
                className={`flex items-center gap-3 px-4 py-3 rounded-xl border transition-colors ${
                  tab === 'belum' ? 'bg-zinc-900 border-zinc-800 hover:border-red-800/40' : 'bg-zinc-900 border-zinc-800 hover:border-emerald-800/40'
                }`}
              >
                <div className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 ${
                  tab === 'belum' ? 'bg-red-950/60 text-red-400' : 'bg-emerald-950/60 text-emerald-400'
                }`}>
                  {(m.nama || '?')[0]?.toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-medium text-zinc-200 truncate ${blur}`}>{m.nama}</p>
                  {tab === 'sudah' && m.nominal ? (
                    <p className="text-[11px] text-emerald-500 font-mono">{formatRp(m.nominal)}</p>
                  ) : tab === 'belum' ? (
                    <p className="text-[11px] text-red-500/70">Belum bayar</p>
                  ) : null}
                </div>
                {tab === 'sudah' ? (
                  <svg className="w-5 h-5 text-emerald-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5 text-red-500/50 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}

// ==========================================
// CASHFLOW TAB
// ==========================================
function CashflowTab() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [expandedMonth, setExpandedMonth] = useState(null)

  useEffect(() => {
    api.getIuranCashflow().then(res => {
      setData(res.data)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [])

  if (loading) return <div className="flex items-center justify-center h-full"><PageSpinner /></div>
  if (!data) return <div className="flex items-center justify-center h-full"><p className="text-sm text-zinc-500">Data cashflow tidak tersedia</p></div>

  const cashflow = [...(data.cashflow || [])].reverse()

  return (
    <>
      <div className="flex-shrink-0">
        <h1 className="text-lg font-bold text-zinc-100">Cashflow Iuran</h1>
        <p className="text-xs text-zinc-500 mt-0.5">Ringkasan pemasukan & pengeluaran per bulan</p>
      </div>

      {/* Total summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-shrink-0">
        <div className="bg-zinc-900 border border-emerald-900/40 rounded-xl p-4 text-center">
          <p className="text-xl font-bold font-mono text-emerald-400">{formatRp(data.totalPemasukan)}</p>
          <p className="text-[11px] text-zinc-500 mt-1">Total Pemasukan</p>
        </div>
        <div className="bg-zinc-900 border border-red-900/40 rounded-xl p-4 text-center">
          <p className="text-xl font-bold font-mono text-red-400">{formatRp(data.totalPengeluaran)}</p>
          <p className="text-[11px] text-zinc-500 mt-1">Total Pengeluaran</p>
        </div>
        <div className="bg-zinc-900 border border-amber-900/40 rounded-xl p-4 text-center">
          <p className={`text-xl font-bold font-mono ${data.saldoAkhir >= 0 ? 'text-amber-400' : 'text-red-400'}`}>{formatRp(data.saldoAkhir)}</p>
          <p className="text-[11px] text-zinc-500 mt-1">Saldo Akhir</p>
        </div>
      </div>

      {/* Monthly breakdown */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
        {cashflow.map((cf) => {
          const isExpanded = expandedMonth === cf.bulan
          return (
            <div key={cf.bulan} className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
              <button
                onClick={() => setExpandedMonth(isExpanded ? null : cf.bulan)}
                className="w-full px-4 py-3 flex items-center justify-between hover:bg-zinc-800/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-zinc-800 flex items-center justify-center">
                    <svg className="w-4 h-4 text-zinc-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <div className="text-left">
                    <p className="text-sm font-medium text-zinc-200">{cf.bulanFormatted}</p>
                    <p className="text-[11px] text-zinc-500">{cf.jumlahBayar} orang bayar</p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <p className="text-xs font-mono text-emerald-400">+{formatRp(cf.pemasukan)}</p>
                    {cf.pengeluaran > 0 && <p className="text-xs font-mono text-red-400">-{formatRp(cf.pengeluaran)}</p>}
                  </div>
                  <div className={`text-right px-2 py-1 rounded-md ${cf.saldo >= 0 ? 'bg-emerald-950/40' : 'bg-red-950/40'}`}>
                    <p className={`text-xs font-mono font-bold ${cf.saldo >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{formatRp(cf.saldo)}</p>
                  </div>
                  <svg className={`w-4 h-4 text-zinc-500 transition-transform ${isExpanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </button>

              {isExpanded && (
                <div className="px-4 pb-3 border-t border-zinc-800">
                  <div className="grid grid-cols-2 gap-3 py-3">
                    <div>
                      <p className="text-[11px] text-zinc-500 mb-1">Pemasukan Iuran</p>
                      <p className="text-sm font-mono text-emerald-400">{formatRp(cf.pemasukan)}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-zinc-500 mb-1">Total Pengeluaran</p>
                      <p className="text-sm font-mono text-red-400">{formatRp(cf.pengeluaran)}</p>
                    </div>
                  </div>

                  {cf.pengeluaranItems && cf.pengeluaranItems.length > 0 && (
                    <div className="mt-1">
                      <p className="text-[11px] text-zinc-500 mb-2">Detail Pengeluaran:</p>
                      <div className="space-y-1">
                        {cf.pengeluaranItems.map((item, idx) => (
                          <div key={idx} className="flex items-center justify-between px-3 py-2 bg-zinc-800/50 rounded-lg">
                            <div>
                              <p className="text-xs text-zinc-300">{item.deskripsi}</p>
                              <div className="flex items-center gap-2">
                                {item.kategori && <p className="text-[10px] text-zinc-500">{item.kategori}</p>}
                                {item.tanggal && <p className="text-[10px] text-zinc-600">{item.tanggal}</p>}
                              </div>
                            </div>
                            <p className="text-xs font-mono text-red-400">{formatRp(item.nominal)}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {(!cf.pengeluaranItems || cf.pengeluaranItems.length === 0) && (
                    <p className="text-[11px] text-zinc-600 italic">Tidak ada pengeluaran di bulan ini</p>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}

// ==========================================
// LEADERBOARD TAB
// ==========================================
function LeaderboardTab() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const privacyOn = usePrivacy()
  const blur = privacyOn ? 'privacy-blur' : ''

  useEffect(() => {
    api.getIuranLeaderboard().then(res => {
      setData(res.data)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [])

  if (loading) return <div className="flex items-center justify-center h-full"><PageSpinner /></div>
  if (!data?.members) return <div className="flex items-center justify-center h-full"><p className="text-sm text-zinc-500">Data tidak tersedia</p></div>

  const { members, totalBulan } = data
  const top3 = members.slice(0, 3)
  const rest = members.slice(3)

  // Podium order: [2nd, 1st, 3rd] for visual layout
  const podiumOrder = top3.length >= 3 ? [top3[1], top3[0], top3[2]] : top3
  const podiumHeights = ['h-28', 'h-36', 'h-24']
  const podiumBg = [
    'from-zinc-400/20 to-zinc-500/5 border-zinc-400/30',
    'from-yellow-400/20 to-yellow-500/5 border-yellow-400/30',
    'from-amber-700/20 to-amber-800/5 border-amber-700/30',
  ]
  const podiumBadge = [
    'bg-zinc-400/20 text-zinc-300 ring-zinc-400/40',
    'bg-yellow-400/20 text-yellow-300 ring-yellow-400/40',
    'bg-amber-700/20 text-amber-500 ring-amber-700/40',
  ]
  const podiumRank = ['2', '1', '3']
  const podiumCrown = ['', 'text-yellow-400', '']

  // Find who has 0 months paid
  const belumPernah = members.filter(m => m.bulanBayar === 0)
  const sudahBayar = members.filter(m => m.bulanBayar > 0)

  return (
    <>
      <div className="flex-shrink-0">
        <h1 className="text-lg font-bold text-zinc-100">Leaderboard Iuran</h1>
        <p className="text-xs text-zinc-500 mt-0.5">Peringkat konsistensi pembayaran dari {totalBulan} bulan</p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3 flex-shrink-0">
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-center">
          <p className="text-2xl font-bold font-mono text-zinc-100">{members.length}</p>
          <p className="text-[10px] text-zinc-500 mt-0.5">Total Anggota</p>
        </div>
        <div className="bg-zinc-900 border border-emerald-900/40 rounded-xl p-3 text-center">
          <p className="text-2xl font-bold font-mono text-emerald-400">{sudahBayar.length}</p>
          <p className="text-[10px] text-zinc-500 mt-0.5">Pernah Bayar</p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-center">
          <p className="text-2xl font-bold font-mono text-amber-400">{totalBulan}</p>
          <p className="text-[10px] text-zinc-500 mt-0.5">Total Bulan</p>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto space-y-4">
        {/* Podium - Olympic style (2nd | 1st | 3rd) */}
        {top3.length >= 3 && (
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
            <div className="flex items-end justify-center gap-3">
              {podiumOrder.map((m, i) => {
                const pct = totalBulan > 0 ? Math.round((m.bulanBayar / totalBulan) * 100) : 0
                return (
                  <div key={m.nama} className="flex flex-col items-center flex-1 max-w-[140px]">
                    {/* Avatar + Crown */}
                    <div className="relative mb-2">
                      {i === 1 && <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-lg">&#128081;</span>}
                      <div className={`w-12 h-12 rounded-full flex items-center justify-center text-base font-bold ring-2 ${podiumBadge[i]}`}>
                        {(m.nama || '?')[0]?.toUpperCase()}
                      </div>
                    </div>
                    {/* Name */}
                    <p className={`text-xs font-medium text-zinc-200 text-center truncate w-full mb-1 ${blur}`}>{m.nama}</p>
                    <p className="text-[10px] text-zinc-500 mb-2">{m.bulanBayar}/{totalBulan} bulan</p>
                    {/* Podium bar */}
                    <div className={`w-full ${podiumHeights[i]} rounded-t-xl bg-gradient-to-t border border-b-0 ${podiumBg[i]} flex flex-col items-center justify-center`}>
                      <span className="text-2xl font-black text-zinc-300/30">{podiumRank[i]}</span>
                      <p className="text-xs font-mono font-bold text-emerald-400 mt-1">{formatRp(m.totalBayar)}</p>
                      <p className="text-[10px] text-zinc-400">{pct}%</p>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Top 3 for < 3 members fallback */}
        {top3.length > 0 && top3.length < 3 && (
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
            <p className="text-xs text-zinc-400 font-medium mb-3">Top Pembayar</p>
            <div className="space-y-2">
              {top3.map((m, i) => (
                <div key={m.nama} className="flex items-center gap-3 px-4 py-3 rounded-xl border bg-zinc-800/50 border-zinc-700">
                  <span className="text-lg">{i === 0 ? '\u{1F947}' : '\u{1F948}'}</span>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-medium text-zinc-200 truncate ${blur}`}>{m.nama}</p>
                    <p className="text-[10px] text-zinc-500">{m.bulanBayar}/{totalBulan} bulan</p>
                  </div>
                  <p className="text-sm font-mono font-bold text-emerald-400">{formatRp(m.totalBayar)}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Full ranking table */}
        {rest.length > 0 && (
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-800">
              <p className="text-xs text-zinc-400 font-medium">Peringkat Lengkap</p>
            </div>
            <div className="divide-y divide-zinc-800/50">
              {rest.map((m, i) => {
                const pct = totalBulan > 0 ? Math.round((m.bulanBayar / totalBulan) * 100) : 0
                const barColor = pct >= 80 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-500' : pct > 0 ? 'bg-orange-500' : 'bg-zinc-700'
                return (
                  <div key={m.nama} className="px-4 py-2.5 flex items-center gap-3 hover:bg-zinc-800/30 transition-colors">
                    <span className="text-xs font-mono text-zinc-600 w-6 text-right">{i + 4}</span>
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold ${
                      pct >= 80 ? 'bg-emerald-950/60 text-emerald-400' : pct >= 50 ? 'bg-amber-950/60 text-amber-400' : pct > 0 ? 'bg-orange-950/60 text-orange-400' : 'bg-zinc-800 text-zinc-500'
                    }`}>
                      {(m.nama || '?')[0]?.toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm text-zinc-300 truncate ${blur}`}>{m.nama}</p>
                      <div className="flex items-center gap-2 mt-1">
                        <div className="flex-1 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-[10px] font-mono text-zinc-500 w-8 text-right">{pct}%</span>
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-xs font-mono text-emerald-400">{formatRp(m.totalBayar)}</p>
                      <p className="text-[10px] text-zinc-600">{m.bulanBayar}/{totalBulan}</p>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Belum pernah bayar */}
        {belumPernah.length > 0 && (
          <div className="bg-zinc-900 border border-red-900/20 rounded-xl p-4">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              <p className="text-xs text-red-400/80 font-medium">Belum Pernah Bayar ({belumPernah.length} orang)</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {belumPernah.map((m, i) => (
                <span key={i} className={`px-3 py-1.5 bg-red-950/20 border border-red-900/20 rounded-lg text-xs text-red-400/70 ${blur}`}>
                  {m.nama}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  )
}

// ==========================================
// PENGELUARAN TAB (CRUD)
// ==========================================
const KATEGORI_OPTIONS = ['Rutin', 'Konsumsi', 'Kegiatan', 'Administrasi', 'Transportasi', 'Perlengkapan', 'Donasi', 'Urgent', 'Lainnya']

const KATEGORI_COLORS = {
  Rutin:          { bg: 'bg-blue-950/40',    text: 'text-blue-400',    border: 'border-blue-800/30',   dot: 'bg-blue-400' },
  Konsumsi:       { bg: 'bg-orange-950/40',  text: 'text-orange-400',  border: 'border-orange-800/30', dot: 'bg-orange-400' },
  Kegiatan:       { bg: 'bg-purple-950/40',  text: 'text-purple-400',  border: 'border-purple-800/30', dot: 'bg-purple-400' },
  Administrasi:   { bg: 'bg-cyan-950/40',    text: 'text-cyan-400',    border: 'border-cyan-800/30',   dot: 'bg-cyan-400' },
  Transportasi:   { bg: 'bg-teal-950/40',    text: 'text-teal-400',    border: 'border-teal-800/30',   dot: 'bg-teal-400' },
  Perlengkapan:   { bg: 'bg-indigo-950/40',  text: 'text-indigo-400',  border: 'border-indigo-800/30', dot: 'bg-indigo-400' },
  Donasi:         { bg: 'bg-pink-950/40',    text: 'text-pink-400',    border: 'border-pink-800/30',   dot: 'bg-pink-400' },
  Urgent:         { bg: 'bg-red-950/40',     text: 'text-red-400',     border: 'border-red-800/30',    dot: 'bg-red-400' },
  Lainnya:        { bg: 'bg-zinc-800/40',    text: 'text-zinc-400',    border: 'border-zinc-700/30',   dot: 'bg-zinc-400' },
}

function PengeluaranTab() {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editItem, setEditItem] = useState(null)
  const [deleteItem, setDeleteItem] = useState(null)
  const [saving, setSaving] = useState(false)

  const [form, setForm] = useState({ deskripsi: '', nominal: '', bulan: '', kategori: 'Lainnya', tanggal: '' })

  const fetchData = useCallback(async () => {
    try {
      const res = await api.getPengeluaran()
      setItems(res.data.data || [])
    } catch {
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  function getCurrentMonthStr() {
    const now = new Date()
    return `${now.getFullYear()}-${now.getMonth() + 1}`
  }

  function getTodayStr() {
    const now = new Date()
    const dd = String(now.getDate()).padStart(2, '0')
    const mm = String(now.getMonth() + 1).padStart(2, '0')
    return `${dd}/${mm}/${now.getFullYear()}`
  }

  function openCreate() {
    setForm({ deskripsi: '', nominal: '', bulan: getCurrentMonthStr(), kategori: 'Lainnya', tanggal: getTodayStr() })
    setEditItem(null)
    setShowForm(true)
  }

  function openEdit(item) {
    setForm({ deskripsi: item.deskripsi, nominal: String(item.nominal), bulan: item.bulan, kategori: item.kategori, tanggal: item.tanggal || '' })
    setEditItem(item)
    setShowForm(true)
  }

  async function handleSave() {
    setSaving(true)
    try {
      const payload = {
        deskripsi: form.deskripsi,
        nominal: Number(form.nominal),
        bulan: form.bulan,
        kategori: form.kategori,
        tanggal: form.tanggal,
      }
      if (editItem) {
        await api.updatePengeluaran(editItem.id, payload)
      } else {
        await api.createPengeluaran(payload)
      }
      setShowForm(false)
      fetchData()
    } catch (err) {
      alert(err.response?.data?.error || 'Gagal menyimpan')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    setSaving(true)
    try {
      await api.deletePengeluaran(deleteItem.id)
      setDeleteItem(null)
      fetchData()
    } catch (err) {
      alert(err.response?.data?.error || 'Gagal menghapus')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="flex items-center justify-center h-full"><PageSpinner /></div>

  // Group by month
  const grouped = {}
  for (const item of items) {
    const key = item.bulan || 'lainnya'
    if (!grouped[key]) grouped[key] = []
    grouped[key].push(item)
  }
  const months = Object.keys(grouped).sort((a, b) => {
    if (a === 'lainnya') return 1
    if (b === 'lainnya') return -1
    const [ya, ma] = a.split('-').map(Number)
    const [yb, mb] = b.split('-').map(Number)
    return (yb * 12 + mb) - (ya * 12 + ma)
  })

  function formatBulanLabel(b) {
    const monthNames = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
    const [y, m] = b.split('-').map(Number)
    return `${monthNames[m - 1]} ${y}`
  }

  const totalAll = items.reduce((sum, i) => sum + i.nominal, 0)

  // Category breakdown
  const byKategori = {}
  for (const item of items) {
    const k = item.kategori || 'Lainnya'
    byKategori[k] = (byKategori[k] || 0) + item.nominal
  }
  const kategoriEntries = Object.entries(byKategori).sort((a, b) => b[1] - a[1])

  return (
    <>
      <div className="flex items-center justify-between flex-shrink-0">
        <div>
          <h1 className="text-lg font-bold text-zinc-100">Pengeluaran</h1>
          <p className="text-xs text-zinc-500 mt-0.5">Kelola pengeluaran dana iuran angkatan</p>
        </div>
        <button
          onClick={openCreate}
          className="flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium rounded-lg transition-colors shadow-lg shadow-emerald-900/30"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          Tambah Baru
        </button>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-shrink-0">
        <div className="bg-zinc-900 border border-red-900/30 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-8 h-8 rounded-lg bg-red-950/60 flex items-center justify-center">
              <svg className="w-4 h-4 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6" />
              </svg>
            </div>
          </div>
          <p className="text-lg font-bold font-mono text-red-400">{formatRp(totalAll)}</p>
          <p className="text-[10px] text-zinc-500 mt-0.5">Total Pengeluaran</p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-8 h-8 rounded-lg bg-zinc-800 flex items-center justify-center">
              <svg className="w-4 h-4 text-zinc-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              </svg>
            </div>
          </div>
          <p className="text-lg font-bold font-mono text-zinc-100">{items.length}</p>
          <p className="text-[10px] text-zinc-500 mt-0.5">Total Transaksi</p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-8 h-8 rounded-lg bg-zinc-800 flex items-center justify-center">
              <svg className="w-4 h-4 text-zinc-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            </div>
          </div>
          <p className="text-lg font-bold font-mono text-zinc-100">{months.length}</p>
          <p className="text-[10px] text-zinc-500 mt-0.5">Bulan Tercatat</p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-8 h-8 rounded-lg bg-zinc-800 flex items-center justify-center">
              <svg className="w-4 h-4 text-zinc-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A2 2 0 013 12V7a4 4 0 014-4z" />
              </svg>
            </div>
          </div>
          <p className="text-lg font-bold font-mono text-zinc-100">{kategoriEntries.length}</p>
          <p className="text-[10px] text-zinc-500 mt-0.5">Kategori</p>
        </div>
      </div>

      {/* Category breakdown bar */}
      {kategoriEntries.length > 0 && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 flex-shrink-0">
          <p className="text-xs text-zinc-400 font-medium mb-3">Distribusi per Kategori</p>
          <div className="flex h-2.5 rounded-full overflow-hidden gap-0.5 mb-3">
            {kategoriEntries.map(([k, v]) => {
              const c = KATEGORI_COLORS[k] || KATEGORI_COLORS.Lainnya
              const pct = totalAll > 0 ? (v / totalAll) * 100 : 0
              return <div key={k} className={`${c.dot} rounded-full`} style={{ width: `${Math.max(pct, 2)}%` }} title={`${k}: ${formatRp(v)}`} />
            })}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {kategoriEntries.map(([k, v]) => {
              const c = KATEGORI_COLORS[k] || KATEGORI_COLORS.Lainnya
              const pct = totalAll > 0 ? Math.round((v / totalAll) * 100) : 0
              return (
                <div key={k} className="flex items-center gap-1.5">
                  <div className={`w-2 h-2 rounded-full ${c.dot}`} />
                  <span className="text-[11px] text-zinc-400">{k}</span>
                  <span className="text-[10px] font-mono text-zinc-600">{pct}%</span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* List grouped by month */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-3">
        {months.length === 0 && (
          <div className="flex flex-col items-center justify-center h-40 gap-3">
            <div className="w-12 h-12 rounded-full bg-zinc-800 flex items-center justify-center">
              <svg className="w-6 h-6 text-zinc-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
              </svg>
            </div>
            <p className="text-sm text-zinc-600">Belum ada pengeluaran tercatat</p>
            <button onClick={openCreate} className="text-xs text-emerald-400 hover:text-emerald-300 transition-colors">
              + Tambah pengeluaran pertama
            </button>
          </div>
        )}

        {months.map((bulan) => {
          const monthItems = grouped[bulan]
          const monthTotal = monthItems.reduce((s, i) => s + i.nominal, 0)
          const monthPct = totalAll > 0 ? Math.round((monthTotal / totalAll) * 100) : 0
          return (
            <div key={bulan} className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
              {/* Month header */}
              <div className="px-4 py-3 border-b border-zinc-800 bg-zinc-900">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-red-950/40 flex items-center justify-center">
                      <svg className="w-4 h-4 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-200">{bulan === 'lainnya' ? 'Lainnya' : formatBulanLabel(bulan)}</p>
                      <p className="text-[10px] text-zinc-600">{monthItems.length} transaksi</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-mono font-bold text-red-400">{formatRp(monthTotal)}</p>
                    <p className="text-[10px] text-zinc-600">{monthPct}% dari total</p>
                  </div>
                </div>
              </div>

              {/* Items */}
              <div className="divide-y divide-zinc-800/40">
                {monthItems.map((item) => {
                  const kc = KATEGORI_COLORS[item.kategori] || KATEGORI_COLORS.Lainnya
                  return (
                    <div key={item.id} className="px-4 py-3 flex items-start gap-3 group hover:bg-zinc-800/20 transition-colors">
                      {/* Kategori dot */}
                      <div className={`w-8 h-8 rounded-lg ${kc.bg} flex items-center justify-center flex-shrink-0 mt-0.5`}>
                        <div className={`w-2.5 h-2.5 rounded-full ${kc.dot}`} />
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-zinc-200 font-medium">{item.deskripsi}</p>
                        <div className="flex items-center gap-2 mt-1">
                          {item.kategori && (
                            <span className={`text-[10px] px-2 py-0.5 rounded-md border ${kc.bg} ${kc.text} ${kc.border}`}>
                              {item.kategori}
                            </span>
                          )}
                          {item.tanggal && (
                            <span className="text-[10px] text-zinc-600 flex items-center gap-1">
                              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                              </svg>
                              {item.tanggal}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Amount + Actions */}
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <p className="text-sm font-mono font-bold text-red-400">{formatRp(item.nominal)}</p>
                        <div className="flex items-center gap-0.5 ml-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            onClick={() => openEdit(item)}
                            className="p-1.5 rounded-lg text-zinc-600 hover:text-amber-400 hover:bg-amber-950/30 transition-colors"
                            title="Edit"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                            </svg>
                          </button>
                          <button
                            onClick={() => setDeleteItem(item)}
                            className="p-1.5 rounded-lg text-zinc-600 hover:text-red-400 hover:bg-red-950/30 transition-colors"
                            title="Hapus"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      {/* Create/Edit Modal */}
      <Modal
        open={showForm}
        onClose={() => setShowForm(false)}
        title={editItem ? 'Edit Pengeluaran' : 'Tambah Pengeluaran'}
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setShowForm(false)} disabled={saving}>Batal</Button>
            <Button variant={editItem ? 'warning' : 'success'} size="sm" onClick={handleSave} loading={saving}>{editItem ? 'Simpan Perubahan' : 'Tambah Pengeluaran'}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">Deskripsi</label>
            <input
              type="text"
              value={form.deskripsi}
              onChange={(e) => setForm({ ...form, deskripsi: e.target.value })}
              placeholder="Contoh: Konsumsi rapat bulanan"
              className="w-full px-3 py-2.5 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Nominal (Rp)</label>
              <input
                type="number"
                value={form.nominal}
                onChange={(e) => setForm({ ...form, nominal: e.target.value })}
                placeholder="50000"
                className="w-full px-3 py-2.5 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Tanggal (DD/MM/YYYY)</label>
              <input
                type="text"
                value={form.tanggal}
                onChange={(e) => setForm({ ...form, tanggal: e.target.value })}
                placeholder="05/03/2026"
                className="w-full px-3 py-2.5 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Bulan (YYYY-M)</label>
              <input
                type="text"
                value={form.bulan}
                onChange={(e) => setForm({ ...form, bulan: e.target.value })}
                placeholder="2026-3"
                className="w-full px-3 py-2.5 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Kategori</label>
              <select
                value={form.kategori}
                onChange={(e) => setForm({ ...form, kategori: e.target.value })}
                className="w-full px-3 py-2.5 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 focus:outline-none focus:border-zinc-500 transition-colors"
              >
                {KATEGORI_OPTIONS.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </Modal>

      {/* Delete Confirm Modal */}
      <ConfirmModal
        open={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={handleDelete}
        title="Hapus Pengeluaran"
        description={`Yakin ingin menghapus "${deleteItem?.deskripsi}" (${formatRp(deleteItem?.nominal)})?`}
        confirmLabel="Hapus"
        confirmVariant="danger"
        loading={saving}
      />
    </>
  )
}
