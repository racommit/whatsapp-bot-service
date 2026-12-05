import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useAuth } from '../context/AuthContext'
import { api } from '../api/client'
import { StatCard } from '../components/ui/StatCard'
import { CollapsibleCard } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { PageSpinner } from '../components/ui/Spinner'
import { toast } from '../components/ui/Alert'
import { addNotification } from '../stores/notifications'
import { usePrivacy } from '../stores/privacy'
import { DraggableGrid } from '../components/ui/DraggableGrid'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts'

// ─── Quota Card ─────────────────────────────────────────────────────────────

function QuotaCard({ label, used = 0, max, icon, loading, sub }) {
  const pct = max ? Math.min((used / max) * 100, 100) : null
  const color = pct === null ? 'bg-emerald-500' : pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500'
  const textColor = pct === null ? 'text-emerald-400' : pct >= 90 ? 'text-red-400' : pct >= 70 ? 'text-amber-400' : 'text-emerald-400'

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 overflow-hidden">
      <div className="flex items-center justify-between mb-1.5">
        <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-widest truncate">{label}</p>
        <span className="text-sm flex-shrink-0">{icon}</span>
      </div>
      {loading ? (
        <div className="h-4 bg-zinc-800 rounded animate-pulse" />
      ) : (
        <>
          <p className={`text-lg font-bold font-mono leading-none ${textColor}`}>
            {max != null ? `${used}/${max}` : used}
          </p>
          {max != null && (
            <div className="mt-2 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
              <div className={`h-full rounded-full transition-all duration-500 ${color}`} style={{ width: `${pct}%` }} />
            </div>
          )}
          {sub && <p className="text-[10px] text-zinc-500 mt-1">{sub}</p>}
          {max != null && !sub && <p className="text-[10px] text-zinc-500 mt-1">{pct?.toFixed(0)}% terpakai</p>}
        </>
      )}
    </div>
  )
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function fmt(secs) {
  if (secs <= 0) return '00:00'
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  const s = secs % 60
  if (h > 0) return `${h}j ${String(m).padStart(2, '0')}m`
  return `${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`
}

function DataRow({ label, value, valueClass = 'text-zinc-100' }) {
  if (value === undefined || value === null) return null
  return (
    <div className="flex items-center justify-between py-1.5 border-b border-zinc-800/60 last:border-0">
      <span className="text-xs text-zinc-500">{label}</span>
      <span className={`text-xs font-medium font-mono ${valueClass}`}>{value}</span>
    </div>
  )
}

// ─── SSE hook for real-time incoming messages + error/warning notifications ──

function useSSEMessages(onMessage, onLog) {
  const cbRef = useRef(onMessage)
  const logRef = useRef(onLog)
  useEffect(() => { cbRef.current = onMessage; logRef.current = onLog })

  useEffect(() => {
    const url = api.getLogStreamUrl()
    const sse = new EventSource(url)
    // pm2 logs may still send a small burst on connect — skip initial window
    const connectedAt = Date.now()
    const GRACE_MS = 8000
    // Dedup: track recent log messages to prevent repeats
    const recentLogs = new Set()
    const DEDUP_WINDOW = 60_000 // 1 minute dedup window

    sse.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        const isLive = Date.now() - connectedAt > GRACE_MS

        if (data.category === 'message') {
          const m = data.message.match(/📩 Message: "(.+?)" from (.+)/)
          if (m && isLive) {
            cbRef.current({
              from: m[2].trim(),
              text: m[1].trim(),
              isGroup: false,
              timestamp: data.timestamp || new Date().toLocaleTimeString('id-ID'),
              id: Date.now() + Math.random(),
            })
          }
        }
        // Notify on error and warning logs (only live, not replayed, with dedup)
        if (isLive && (data.category === 'error' || data.category === 'warning')) {
          const dedupKey = `${data.category}:${(data.message || '').substring(0, 100)}`
          if (!recentLogs.has(dedupKey)) {
            recentLogs.add(dedupKey)
            setTimeout(() => recentLogs.delete(dedupKey), DEDUP_WINDOW)
            logRef.current?.(data)
          }
        }
      } catch {}
    }
    sse.onerror = () => {}   // silent reconnect
    return () => sse.close()
  }, [])
}

// ─── Enhanced countdown banner ───────────────────────────────────────────────

const TYPE_STYLE = {
  ai:     { ring: 'border-violet-800/50 bg-violet-950/30 text-violet-400', dot: 'bg-violet-400' },
  dm:     { ring: 'border-emerald-800/50 bg-emerald-950/30 text-emerald-400', dot: 'bg-emerald-400' },
  event:  { ring: 'border-amber-800/50 bg-amber-950/30 text-amber-400', dot: 'bg-amber-400' },
  system: { ring: 'border-sky-800/50 bg-sky-950/30 text-sky-400', dot: 'bg-sky-400' },
}

function NextActionBanner() {
  const [data, setData] = useState(null)
  const [secs, setSecs] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const tickRef = useRef(null)
  const lastLabelRef = useRef(null)

  const load = useCallback(async () => {
    try {
      const res = await api.getNextAction()
      const serverSecs = res.data.next?.secondsLeft ?? 0
      const newLabel = res.data.next?.label ?? null
      // Only hard-reset counter if the action changed or local counter drifted too far
      setSecs(prev => {
        if (newLabel !== lastLabelRef.current) return serverSecs
        const drift = Math.abs(prev - serverSecs)
        return drift > 5 ? serverSecs : prev
      })
      setData(res.data)
      lastLabelRef.current = newLabel
    } catch {}
  }, [])

  useEffect(() => {
    load()
    const id = setInterval(load, 15000)
    return () => clearInterval(id)
  }, [load])

  useEffect(() => {
    if (tickRef.current) clearInterval(tickRef.current)
    tickRef.current = setInterval(() => {
      setSecs(s => {
        const next = Math.max(0, s - 1)
        // Re-fetch when countdown reaches 0 to get the next action
        if (next === 0 && s > 0) setTimeout(load, 2000)
        return next
      })
    }, 1000)
    return () => clearInterval(tickRef.current)
  }, [data, load])

  if (!data?.next) return null
  const n = data.next
  const st = TYPE_STYLE[n.type] || TYPE_STYLE.system
  const hasMessage = n.detail?.messageContent || n.detail?.originalMessage

  return (
    <div
      className={`rounded-xl border px-3.5 py-2.5 flex-shrink-0 transition-all ${st.ring} ${hasMessage ? 'cursor-pointer hover:brightness-110' : ''}`}
      onClick={() => hasMessage && setExpanded(prev => !prev)}
    >
      <div className="flex items-center gap-3">
        <span className="text-lg flex-shrink-0">{n.emoji}</span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[10px] opacity-50 font-mono">AKSI BERIKUTNYA</span>
            <span className={`w-1.5 h-1.5 rounded-full animate-pulse ${st.dot}`} />
            {hasMessage && (
              <span className="text-[10px] opacity-40 font-mono">{expanded ? '▲' : '▼'} detail</span>
            )}
          </div>
          <p className="text-xs font-semibold font-mono truncate">{n.label}</p>
          {n.detail && (
            <p className="text-[11px] opacity-60 truncate mt-0.5">
              → {n.detail.target}
              {n.detail.destination && <span className="ml-1.5 opacity-70">· {n.detail.destination}</span>}
              {n.detail.count != null && <span className="ml-1.5 opacity-70">· {n.detail.count} antrian</span>}
              {n.detail.preview && <span className="ml-1.5">· "{n.detail.preview}"</span>}
            </p>
          )}
        </div>
        <div className="flex-shrink-0 text-right">
          <p className="text-xl font-bold font-mono tabular-nums">{fmt(secs)}</p>
          <p className="text-[10px] opacity-40 font-mono">{new Date(n.scheduledAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB</p>
        </div>
      </div>

      {/* Expanded message detail */}
      {expanded && hasMessage && (
        <div className="mt-2.5 pt-2.5 border-t border-current/10">
          {n.detail.originalMessage && (
            <div className="mb-2">
              <p className="text-[10px] opacity-40 font-mono mb-1">PESAN MASUK</p>
              <div className="bg-black/20 rounded-lg px-3 py-2">
                <p className="text-[11px] opacity-80 whitespace-pre-wrap break-words">{n.detail.originalMessage}</p>
              </div>
            </div>
          )}
          <p className="text-[10px] opacity-40 font-mono mb-1">
            {n.detail.originalMessage ? 'BALASAN BOT' : 'PESAN YANG AKAN DIKIRIM'}
          </p>
          <div className="bg-black/20 rounded-lg px-3 py-2">
            <p className="text-[11px] opacity-80 whitespace-pre-wrap break-words">{n.detail.messageContent}</p>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── AntiBan Card ────────────────────────────────────────────────────────────

const RISK_COLORS = {
  low:      { bg: 'bg-emerald-950/40', border: 'border-emerald-800/40', text: 'text-emerald-400', bar: 'bg-emerald-500' },
  medium:   { bg: 'bg-amber-950/40',   border: 'border-amber-800/40',   text: 'text-amber-400',   bar: 'bg-amber-500' },
  high:     { bg: 'bg-orange-950/40',  border: 'border-orange-800/40',  text: 'text-orange-400',  bar: 'bg-orange-500' },
  critical: { bg: 'bg-red-950/40',     border: 'border-red-800/40',     text: 'text-red-400',     bar: 'bg-red-500' },
}

function AntiBanCard({ data, loading, onAction }) {
  if (loading) return <CollapsibleCard title="🛡️ Anti-Ban"><PageSpinner /></CollapsibleCard>
  if (!data || !data.initialized) return (
    <CollapsibleCard title="🛡️ Anti-Ban">
      <p className="text-xs text-zinc-600 text-center py-4">Belum diinisialisasi</p>
    </CollapsibleCard>
  )

  const { warmUp, health, messaging, control, probe } = data
  const rc = RISK_COLORS[health.riskLevel] || RISK_COLORS.low
  const warmPct = warmUp.active ? Math.min((warmUp.day / warmUp.totalDays) * 100, 100) : 100
  const msgPct = messaging.dailyLimit ? Math.min((messaging.messagesToday / messaging.dailyLimit) * 100, 100) : 0
  const msgColor = msgPct >= 90 ? 'text-red-400' : msgPct >= 70 ? 'text-amber-400' : 'text-emerald-400'

  return (
    <CollapsibleCard title="🛡️ Anti-Ban" className="flex-1">
      {/* Paused alert */}
      {control.paused && (
        <div className="mb-3 px-3 py-2 bg-red-950/50 border border-red-800/40 rounded-lg">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-red-400 uppercase">⏸ PAUSED</p>
              <p className="text-[10px] text-red-400/70 mt-0.5">{control.pauseReason}</p>
            </div>
            <button
              onClick={() => onAction?.('resume')}
              className="px-2 py-1 text-[10px] font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded transition-colors"
            >
              Resume
            </button>
          </div>
        </div>
      )}

      {/* Warm-up progress */}
      <div className="mb-3">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[10px] text-zinc-500 font-mono uppercase tracking-wider">
            {warmUp.active ? `🔥 Warm-up Day ${warmUp.day}/${warmUp.totalDays}` : '✅ Warm-up Selesai'}
          </span>
          <span className="text-[10px] text-zinc-500 font-mono">
            limit {messaging.dailyLimit}/hari
          </span>
        </div>
        {warmUp.active && (
          <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-orange-500 rounded-full transition-all duration-500"
              style={{ width: `${warmPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Risk score */}
      <div className={`mb-3 px-3 py-2 rounded-lg border ${rc.bg} ${rc.border}`}>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">Risk Score</span>
          <span className={`text-xs font-bold font-mono uppercase ${rc.text}`}>
            {health.riskLevel} ({health.riskScore}/100)
          </span>
        </div>
        <div className="h-2 bg-zinc-800/80 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-700 ${rc.bar}`}
            style={{ width: `${health.riskScore}%` }}
          />
        </div>
      </div>

      {/* Stats grid */}
      <div className="grid grid-cols-3 gap-2 mb-3">
        <div className="bg-zinc-800/50 rounded-lg p-2 text-center">
          <p className={`text-sm font-bold font-mono ${msgColor}`}>{messaging.messagesToday}</p>
          <p className="text-[9px] text-zinc-500">Pesan Hari Ini</p>
        </div>
        <div className="bg-zinc-800/50 rounded-lg p-2 text-center">
          <p className="text-sm font-bold font-mono text-zinc-300">{health.disconnects}</p>
          <p className="text-[9px] text-zinc-500">Disconnects</p>
        </div>
        <div className="bg-zinc-800/50 rounded-lg p-2 text-center">
          <p className={`text-sm font-bold font-mono ${health.failedMessages > 0 ? 'text-red-400' : 'text-zinc-300'}`}>
            {health.failedMessages}
          </p>
          <p className="text-[9px] text-zinc-500">Failed Msgs</p>
        </div>
      </div>

      {/* Detail rows */}
      <DataRow label="Consecutive Fails" value={health.consecutiveFailures} valueClass={health.consecutiveFailures >= 3 ? 'text-red-400' : 'text-zinc-100'} />
      <DataRow label="Recent Recipients" value={messaging.recentRecipients} />
      <DataRow
        label="Pesan Terakhir"
        value={messaging.lastMessageTime ? new Date(messaging.lastMessageTime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—'}
      />

      {/* Shadow ban probe */}
      {probe && probe.totalChecks > 0 && (
        <div className="mt-2 pt-2 border-t border-zinc-800/60">
          <div className="flex items-center justify-between">
            <p className="text-[10px] text-zinc-500 font-mono uppercase">Shadow Ban Probe</p>
            <span className={`text-[10px] font-bold font-mono px-1.5 py-0.5 rounded ${
              probe.status === 'ok' ? 'bg-emerald-950/50 text-emerald-400' :
              probe.status === 'failed' ? 'bg-red-950/50 text-red-400' :
              probe.status === 'pending' ? 'bg-amber-950/50 text-amber-400' :
              'bg-zinc-800 text-zinc-400'
            }`}>
              {probe.status === 'ok' ? '✅ OK' : probe.status === 'failed' ? '❌ FAILED' : probe.status === 'pending' ? '⏳ PENDING' : '💤 IDLE'}
            </span>
          </div>
          <div className="flex items-center gap-3 mt-1">
            <span className="text-[10px] text-zinc-500">
              Checks: <span className="text-zinc-300 font-mono">{probe.totalChecks}</span>
            </span>
            {probe.failCount > 0 && (
              <span className="text-[10px] text-red-400">
                Fails: <span className="font-mono font-bold">{probe.failCount}</span>
              </span>
            )}
            {probe.lastOk && (
              <span className="text-[10px] text-zinc-500">
                Last OK: <span className="text-zinc-300 font-mono">{new Date(probe.lastOk).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span>
              </span>
            )}
          </div>
        </div>
      )}

      {/* HTTP errors */}
      {health.httpErrors?.length > 0 && (
        <div className="mt-2 pt-2 border-t border-zinc-800/60">
          <p className="text-[10px] text-zinc-500 font-mono mb-1">RECENT HTTP ERRORS</p>
          <div className="flex flex-wrap gap-1">
            {health.httpErrors.map((e, i) => (
              <span key={i} className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                e.code === 401 || e.code === 403 ? 'bg-red-950/50 text-red-400' : 'bg-zinc-800 text-zinc-400'
              }`}>
                {e.code}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Risk history */}
      {health.riskHistory?.length > 0 && (
        <div className="mt-2 pt-2 border-t border-zinc-800/60">
          <p className="text-[10px] text-zinc-500 font-mono mb-1.5 uppercase">Risk History</p>
          <div className="max-h-28 overflow-y-auto space-y-0.5 scrollbar-thin">
            {[...health.riskHistory].reverse().map((h, i) => {
              const isUp = h.delta > 0
              return (
                <div key={i} className="flex items-center gap-1.5 text-[10px] font-mono py-0.5 px-1.5 rounded hover:bg-zinc-800/50">
                  <span className={`font-bold w-8 text-right ${isUp ? 'text-red-400' : 'text-emerald-400'}`}>
                    {isUp ? '+' : ''}{h.delta}
                  </span>
                  <span className="text-zinc-500 w-8 text-center">{h.score}</span>
                  <span className="text-zinc-400 truncate flex-1">{h.reason}</span>
                  <span className="text-zinc-600 shrink-0">
                    {new Date(h.at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })}{' '}
                    {new Date(h.at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Action buttons */}
      <div className="mt-3 pt-2 border-t border-zinc-800/60 flex gap-2">
        {health.riskScore > 0 && (
          <button
            onClick={() => onAction?.('reset-risk')}
            className="flex-1 text-[10px] font-medium py-1.5 px-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg transition-colors"
          >
            Reset Risk
          </button>
        )}
        <button
          onClick={() => onAction?.('reset-warmup')}
          className="flex-1 text-[10px] font-medium py-1.5 px-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg transition-colors"
        >
          Reset Warm-up
        </button>
      </div>
    </CollapsibleCard>
  )
}

// ─── Iuran Card with member lists ────────────────────────────────────────────

function IuranCard({ data, loading }) {
  const [tab, setTab] = useState('belum')
  const privacyOn = usePrivacy()
  const blur = privacyOn ? 'privacy-blur' : ''

  if (loading) return <CollapsibleCard title="Iuran Bulan Ini" className="flex-1"><PageSpinner /></CollapsibleCard>
  if (!data || data.error) return (
    <CollapsibleCard title="Iuran Bulan Ini" className="flex-1">
      <p className="text-xs text-zinc-600 text-center py-4">Data tidak tersedia</p>
    </CollapsibleCard>
  )

  const sudahList = data.sudahList || []
  const belumList = data.belumList || []
  const progress = data.progress || 0
  const activeList = tab === 'belum' ? belumList : sudahList

  return (
    <CollapsibleCard
      title={`Iuran ${data.bulanFormatted || ''}`}
      className="flex-1"
    >
      {/* Progress bar */}
      <div className="mb-3">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] text-zinc-500 font-mono">{progress}% terkumpul</span>
          <span className="text-[10px] text-zinc-500 font-mono">
            Rp {Number(data.total || 0).toLocaleString('id-ID')}
          </span>
        </div>
        <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-emerald-500 rounded-full transition-all duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-2 mb-3">
        <div className="bg-zinc-800/50 rounded-lg p-2 text-center">
          <p className="text-sm font-bold font-mono text-zinc-300">{data.totalAnggota}</p>
          <p className="text-[9px] text-zinc-500">Total</p>
        </div>
        <div className="bg-zinc-800/50 rounded-lg p-2 text-center">
          <p className="text-sm font-bold font-mono text-emerald-400">{data.sudah}</p>
          <p className="text-[9px] text-zinc-500">Lunas</p>
        </div>
        <div className="bg-zinc-800/50 rounded-lg p-2 text-center">
          <p className="text-sm font-bold font-mono text-red-400">{data.belum}</p>
          <p className="text-[9px] text-zinc-500">Belum</p>
        </div>
      </div>

      {/* Tab toggle */}
      <div className="flex gap-1 mb-2 bg-zinc-800/60 rounded-lg p-0.5">
        <button
          onClick={() => setTab('belum')}
          className={`flex-1 text-[10px] font-medium py-1.5 rounded-md transition-colors ${
            tab === 'belum'
              ? 'bg-red-950/60 text-red-400 border border-red-800/40'
              : 'text-zinc-500 hover:text-zinc-400'
          }`}
        >
          Belum Bayar ({belumList.length})
        </button>
        <button
          onClick={() => setTab('sudah')}
          className={`flex-1 text-[10px] font-medium py-1.5 rounded-md transition-colors ${
            tab === 'sudah'
              ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-800/40'
              : 'text-zinc-500 hover:text-zinc-400'
          }`}
        >
          Sudah Bayar ({sudahList.length})
        </button>
      </div>

      {/* Member list */}
      <div className="max-h-48 overflow-y-auto space-y-0.5 scrollbar-thin">
        {activeList.length === 0 ? (
          <p className="text-[11px] text-zinc-600 text-center py-3">
            {tab === 'belum' ? 'Semua sudah bayar!' : 'Belum ada yang bayar'}
          </p>
        ) : activeList.map((m, i) => (
          <div key={i} className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-zinc-800/40 transition-colors">
            <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${tab === 'belum' ? 'bg-red-500' : 'bg-emerald-500'}`} />
            <span className={`text-[11px] text-zinc-300 truncate ${blur}`}>{m.nama}</span>
          </div>
        ))}
      </div>
    </CollapsibleCard>
  )
}

// ─── Live Feed Panel (tabbed) ────────────────────────────────────────────────

const DEST_BADGE = (isGroup) => isGroup
  ? <span className="text-[9px] px-1.5 py-0.5 rounded bg-violet-950/60 text-violet-400 border border-violet-800/40 font-mono">GRUP</span>
  : <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-400 border border-emerald-800/40 font-mono">DM</span>

function IncomingList({ items }) {
  const privacyOn = usePrivacy()
  const blur = privacyOn ? 'privacy-blur' : ''
  if (!items?.length) return <p className="text-xs text-zinc-600 py-4 text-center">Belum ada pesan masuk</p>
  return (
    <div className="space-y-1.5">
      {items.map((m, i) => (
        <div key={m.id || i} className="flex gap-2.5 px-2.5 py-2 rounded-lg bg-zinc-800/40 border border-zinc-700/30 hover:border-zinc-600/40 transition-colors">
          <div className="w-7 h-7 rounded-full bg-zinc-700 flex items-center justify-center flex-shrink-0 text-xs font-bold text-zinc-400 font-mono">
            {(m.from || '?')[0]?.toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-0.5">
              <span className={`text-[11px] font-mono text-zinc-400 truncate max-w-[130px] ${blur}`}>{m.from}</span>
              {DEST_BADGE(m.isGroup)}
            </div>
            <p className="text-xs text-zinc-200 break-words line-clamp-2">{m.text}</p>
          </div>
          {m.timestamp && <span className="text-[10px] text-zinc-600 font-mono flex-shrink-0 self-start mt-0.5">{m.timestamp?.split(' ')[1] || m.timestamp}</span>}
        </div>
      ))}
    </div>
  )
}

function AIList({ items }) {
  const privacyOn = usePrivacy()
  const blur = privacyOn ? 'privacy-blur' : ''
  if (!items?.length) return <p className="text-xs text-zinc-600 py-4 text-center">Tidak ada item AI queue</p>
  return (
    <div className="space-y-1.5">
      {items.map(item => {
        const borderCls = item.status === 'pending' ? 'border-amber-800/40' : item.status === 'sent' ? 'border-emerald-800/30' : 'border-red-800/30'
        return (
          <div key={item.id} className={`px-2.5 py-2 rounded-lg bg-zinc-800/40 border ${borderCls}`}>
            <div className="flex items-center justify-between mb-1">
              <span className={`text-[11px] font-medium text-zinc-300 truncate max-w-[60%] ${blur}`}>{item.userName}</span>
              <Badge variant={item.status === 'sent' ? 'online' : item.status === 'pending' ? 'pending' : 'offline'}>{item.status}</Badge>
            </div>
            <p className="text-[11px] text-zinc-500 truncate"><span className="text-zinc-700">Q: </span>{item.originalMessage}</p>
            {item.aiResponse && <p className="text-[11px] text-zinc-400 line-clamp-2 mt-0.5"><span className="text-zinc-700">A: </span>{item.aiResponse}</p>}
            <div className="flex items-center gap-2 mt-1">
              {item.createdAt && <span className="text-[10px] text-zinc-600 font-mono">{item.createdAt}</span>}
              {item.processedAt && item.status === 'sent' && <span className="text-[10px] text-emerald-700 font-mono">sent {item.processedAt}</span>}
              {item.error && <span className="text-[10px] text-red-500 truncate">{item.error}</span>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function JadwalList({ items }) {
  if (!items?.length) return <p className="text-xs text-zinc-600 py-4 text-center">Tidak ada aktivitas terjadwal</p>
  const PRI = { high: 'text-red-400', normal: 'text-amber-400', low: 'text-zinc-500' }
  return (
    <div className="space-y-1.5">
      {items.map((item, i) => (
        <div key={i} className="flex items-start gap-2.5 px-2.5 py-2 rounded-lg bg-zinc-800/40 border border-zinc-700/30">
          <span className="text-base flex-shrink-0 mt-0.5">{item.emoji}</span>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-zinc-200 truncate">{item.title}</p>
            <p className="text-[11px] text-zinc-500">{item.estimatedTime}{item.pendingCount ? ` · ${item.pendingCount} orang` : ''}</p>
          </div>
          <span className={`text-[10px] font-mono flex-shrink-0 ${PRI[item.priority] || PRI.normal}`}>{item.priority}</span>
        </div>
      ))}
    </div>
  )
}

function CronList({ items }) {
  if (!items?.length) return <p className="text-xs text-zinc-600 py-4 text-center">Tidak ada data cron</p>
  return (
    <div className="space-y-1.5">
      {items.map((item, i) => {
        const st = TYPE_STYLE[item.type] || TYPE_STYLE.system
        return (
          <div key={i} className="flex items-start gap-2.5 px-2.5 py-2 rounded-lg bg-zinc-800/40 border border-zinc-700/30">
            <span className="text-base flex-shrink-0">{item.emoji}</span>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-zinc-200 truncate">{item.label}</p>
              {item.detail && (
                <p className="text-[11px] text-zinc-500 truncate">
                  → {item.detail.target}
                  {item.detail.destination ? ` · ${item.detail.destination}` : ''}
                  {item.detail.count != null ? ` · ${item.detail.count} antrian` : ''}
                </p>
              )}
            </div>
            <div className="text-right flex-shrink-0">
              <p className={`text-xs font-bold font-mono tabular-nums ${st.ring.split(' ')[2]}`}>{fmt(item.secondsLeft)}</p>
              <p className="text-[10px] text-zinc-600 font-mono">{new Date(item.scheduledAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</p>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function LiveFeedPanel({ incoming, aiQueue, scheduled, nextAction, loadingExtra }) {
  const [tab, setTab] = useState('pesan')
  const TABS = [
    { key: 'pesan',  label: 'Pesan Masuk', count: incoming.length,                live: true },
    { key: 'ai',     label: 'AI Queue',     count: aiQueue?.stats?.pending ?? null },
    { key: 'jadwal', label: 'Jadwal',       count: scheduled?.count ?? null },
    { key: 'cron',   label: 'Cron',         count: nextAction?.upcoming?.length ?? null },
  ]

  return (
    <CollapsibleCard
      title="Live Feed"
      badge={incoming.length > 0 ? <Badge variant="error" dot>{incoming.length}</Badge> : null}
    >
      {/* Tab bar */}
      <div className="flex gap-1 mb-3 -mx-0.5">
        {TABS.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
              tab === t.key ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300'
            }`}
          >
            {t.live && <span className={`w-1.5 h-1.5 rounded-full ${tab === t.key ? 'bg-red-400 animate-pulse' : 'bg-zinc-600'}`} />}
            {t.label}
            {t.count != null && t.count > 0 && (
              <span className={`font-mono text-[10px] ${tab === t.key ? 'text-zinc-400' : 'text-zinc-600'}`}>{t.count}</span>
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="overflow-y-auto max-h-56">
        {loadingExtra && tab !== 'pesan' ? <PageSpinner /> : (
          <>
            {tab === 'pesan'  && <IncomingList items={incoming} />}
            {tab === 'ai'     && <AIList items={aiQueue?.items} />}
            {tab === 'jadwal' && <JadwalList items={scheduled?.items} />}
            {tab === 'cron'   && <CronList items={nextAction?.upcoming} />}
          </>
        )}
      </div>

      {/* AI Queue stats mini bar */}
      {tab === 'ai' && aiQueue?.stats && (
        <div className="grid grid-cols-4 gap-1.5 mt-3 pt-3 border-t border-zinc-800/60">
          {[
            { label: 'Total',    val: aiQueue.stats.total,   cls: 'text-zinc-300' },
            { label: 'Terkirim', val: aiQueue.stats.sent,    cls: 'text-emerald-400' },
            { label: 'Pending',  val: aiQueue.stats.pending, cls: 'text-amber-400' },
            { label: 'Gagal',    val: aiQueue.stats.failed,  cls: 'text-red-400' },
          ].map(d => (
            <div key={d.label} className="text-center">
              <p className={`text-sm font-bold font-mono ${d.cls}`}>{d.val}</p>
              <p className="text-[9px] text-zinc-600">{d.label}</p>
            </div>
          ))}
        </div>
      )}
    </CollapsibleCard>
  )
}

// ─── DM Queue Card with item list ────────────────────────────────────────────

const STATUS_CFG = {
  sukses:  { label: 'Sukses',  dot: 'bg-emerald-500', text: 'text-emerald-400', bg: 'bg-emerald-950/50 border-emerald-800/30' },
  pending: { label: 'Pending', dot: 'bg-amber-500',   text: 'text-amber-400',   bg: 'bg-amber-950/50 border-amber-800/30' },
  gagal:   { label: 'Gagal',   dot: 'bg-red-500',     text: 'text-red-400',      bg: 'bg-red-950/50 border-red-800/30' },
}

// ─── Hour Detail Modal ──────────────────────────────────────────────────────

const REPLY_BADGE = {
  autorespond: { label: 'Autorespond', cls: 'bg-violet-950/60 text-violet-400 border-violet-800/40' },
  ai:          { label: 'AI',          cls: 'bg-sky-950/60 text-sky-400 border-sky-800/40' },
  'no-reply':  { label: 'No Reply',    cls: 'bg-zinc-800/60 text-zinc-500 border-zinc-700/40' },
}

function HourDetailModal({ hour, onClose }) {
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(true)
  const privacyOn = usePrivacy()
  const blur = privacyOn ? 'privacy-blur' : ''

  useEffect(() => {
    if (hour === null) return
    let cancelled = false
    const load = async () => {
      try {
        setLoading(true)
        const res = await api.getMessagesTodayDetail()
        if (!cancelled && res.data?.grouped) {
          setMessages(res.data.grouped[hour] || [])
        }
      } catch (err) {
        console.error('Error loading hour detail:', err)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [hour])

  if (hour === null) return null

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" onClick={onClose}>
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />

      {/* Modal */}
      <div
        className="relative w-full sm:max-w-lg max-h-[80vh] bg-zinc-900 border border-zinc-700/50 rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800 flex-shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Detail Pesan — {hour}:00 - {hour}:59
            </h3>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              {loading ? 'Memuat...' : `${messages.length} pesan`}
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-zinc-800 transition-colors text-zinc-400 hover:text-zinc-200"
          >
            ✕
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 scrollbar-thin">
          {loading ? (
            <PageSpinner />
          ) : messages.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-zinc-600 text-sm">Tidak ada pesan di jam ini</p>
            </div>
          ) : (
            messages.map((m, i) => {
              const rb = REPLY_BADGE[m.replyType] || null
              const sender = m.from?.split('@')[0] || m.from || '?'
              return (
                <div key={i} className="bg-zinc-800/50 border border-zinc-700/30 rounded-xl p-3 space-y-2">
                  {/* Sender row */}
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-full bg-zinc-700 flex items-center justify-center flex-shrink-0 text-xs font-bold text-zinc-400 font-mono">
                      {sender[0]?.toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className={`text-[11px] font-mono text-zinc-300 truncate block ${blur}`}>{sender}</span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {m.isGroup
                        ? <span className="text-[9px] px-1.5 py-0.5 rounded bg-violet-950/60 text-violet-400 border border-violet-800/40 font-mono">GRUP</span>
                        : <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-400 border border-emerald-800/40 font-mono">DM</span>
                      }
                      {m.time && <span className="text-[10px] text-zinc-600 font-mono">{m.time}</span>}
                    </div>
                  </div>

                  {/* Message text */}
                  <div className="pl-9">
                    <p className="text-xs text-zinc-200 break-words">{m.text}</p>
                  </div>

                  {/* Reply section */}
                  {m.replyType && m.replyType !== 'no-reply' && (
                    <div className="pl-9 mt-1.5">
                      <div className="flex items-start gap-2 bg-zinc-900/60 border border-zinc-700/20 rounded-lg p-2.5">
                        <span className="text-[10px] mt-0.5 flex-shrink-0">↩️</span>
                        <div className="flex-1 min-w-0">
                          {rb && (
                            <span className={`text-[9px] px-1.5 py-0.5 rounded border font-mono mb-1 inline-block ${rb.cls}`}>
                              {rb.label}
                            </span>
                          )}
                          {m.replyText ? (
                            <p className="text-[11px] text-zinc-400 break-words line-clamp-4">{m.replyText}</p>
                          ) : (
                            <p className="text-[11px] text-zinc-600 italic">Balasan terkirim</p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {m.replyType === 'no-reply' && (
                    <div className="pl-9">
                      <span className="text-[10px] text-zinc-600 italic">Tidak dibalas</span>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Today's Analytics Card ─────────────────────────────────────────────────

function TodayAnalyticsCard() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [selectedHour, setSelectedHour] = useState(null)

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true)
        const res = await api.getAnalytics()
        if (res.data?.todayHourly) {
          const HOUR_LABELS = Array.from({ length: 24 }, (_, i) => `${i}:00`)
          const chartData = HOUR_LABELS.map((label, i) => ({
            hour: label,
            hourIndex: i,
            messages: res.data.todayHourly[i] || 0,
          }))
          setData(chartData)
        }
      } catch (err) {
        console.error('Error loading analytics:', err)
      } finally {
        setLoading(false)
      }
    }

    load()
    const id = setInterval(load, 60000) // Refresh setiap 1 menit
    return () => clearInterval(id)
  }, [])

  if (loading) return <CollapsibleCard title="Aktivitas Hari Ini"><PageSpinner /></CollapsibleCard>
  if (!data || data.length === 0) return null

  const maxValue = Math.max(...data.map(d => d.messages), 1)
  const getBarColor = (value) => {
    const ratio = value / maxValue
    if (ratio > 0.7) return '#10b981'    // emerald
    if (ratio > 0.4) return '#10b98155'  // emerald transparent
    return '#52525b'                     // zinc
  }

  const handleBarClick = (entry) => {
    if (entry?.messages > 0) {
      setSelectedHour(entry.hourIndex)
    }
  }

  return (
    <>
      <CollapsibleCard title="Aktivitas Hari Ini" subtitle="Distribusi pesan per jam — klik batang untuk detail">
        <div className="p-3 bg-zinc-900/50 rounded-lg overflow-x-auto -mx-3 -mb-3">
          <ResponsiveContainer width="100%" height={180} minWidth={600}>
            <BarChart data={data}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
              <XAxis
                dataKey="hour"
                stroke="#71717a"
                style={{ fontSize: '10px' }}
                tick={{ fill: '#a1a1aa' }}
              />
              <YAxis
                stroke="#71717a"
                style={{ fontSize: '11px' }}
                tick={{ fill: '#a1a1aa' }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#1f2937',
                  border: '1px solid #374151',
                  borderRadius: '6px',
                  padding: '8px',
                }}
                labelStyle={{ color: '#f1f5f9', fontSize: '12px' }}
                cursor={{ fill: '#52525b22' }}
              />
              <Bar dataKey="messages" name="Pesan" radius={[3, 3, 0, 0]} onClick={handleBarClick} style={{ cursor: 'pointer' }}>
                {data.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={getBarColor(entry.messages)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CollapsibleCard>

      <HourDetailModal
        hour={selectedHour}
        onClose={() => setSelectedHour(null)}
      />
    </>
  )
}

// ─── DMQueueCard function ────────────────────────────────────────────────────

function DMQueueCard({ stats, loading: statusLoading }) {
  const [dmData, setDmData] = useState(null)
  const [loadingDM, setLoadingDM] = useState(true)
  const [filter, setFilter] = useState(null)
  const privacyOn = usePrivacy()
  const blur = privacyOn ? 'privacy-blur' : '' // null = no list shown

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const res = await api.getDMQueue()
        if (!cancelled) setDmData(res.data)
      } catch {}
      if (!cancelled) setLoadingDM(false)
    }
    load()
    const id = setInterval(load, 30000)
    return () => { cancelled = true; clearInterval(id) }
  }, [])

  const items = dmData?.items || []
  const filtered = filter === 'all' ? items : filter ? items.filter(i => i.status === filter) : []
  const st = dmData?.stats || stats || {}

  const STAT_BOXES = [
    { key: 'pending', label: 'Pending', val: st.pending,                cls: 'text-amber-400',   ring: 'ring-amber-500/50' },
    { key: 'sukses',  label: 'Sukses',  val: st.sukses ?? st.success,   cls: 'text-emerald-400', ring: 'ring-emerald-500/50' },
    { key: 'gagal',   label: 'Gagal',   val: st.gagal ?? st.failed,     cls: 'text-red-400',     ring: 'ring-red-500/50' },
    { key: 'all',     label: 'Total',   val: st.total,                  cls: 'text-zinc-300',    ring: 'ring-zinc-500/50' },
  ]

  const handleClick = (key) => {
    setFilter(prev => prev === key ? null : key)
  }

  return (
    <CollapsibleCard
      title="DM Queue"
      subtitle={st.pending > 0 ? `${st.pending} pending` : ''}
      badge={st.pending > 0 ? <Badge variant="pending" dot>{st.pending}</Badge> : null}
    >
      {statusLoading && !dmData ? <PageSpinner /> : (
        <>
          {/* Clickable stat boxes */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
            {STAT_BOXES.map(d => (
              <button
                key={d.key}
                onClick={() => handleClick(d.key)}
                className={`bg-zinc-800/50 rounded-lg p-2.5 text-center transition-all cursor-pointer hover:bg-zinc-700/50 ${
                  filter === d.key ? `ring-2 ${d.ring} bg-zinc-700/60` : ''
                }`}
              >
                <p className={`text-lg font-bold font-mono ${d.cls}`}>{d.val ?? 0}</p>
                <p className="text-[10px] text-zinc-500 mt-0.5">{d.label}</p>
                {filter === d.key && (
                  <p className="text-[9px] text-zinc-500 mt-1">klik untuk tutup</p>
                )}
              </button>
            ))}
          </div>

          {/* Item list - shown when a stat box is clicked */}
          {filter && (
            <div className="max-h-56 overflow-y-auto space-y-1 scrollbar-thin">
              {loadingDM && !dmData ? <PageSpinner /> : filtered.length === 0 ? (
                <p className="text-[11px] text-zinc-600 text-center py-3">
                  Tidak ada item {filter !== 'all' ? STATUS_CFG[filter]?.label?.toLowerCase() : ''}
                </p>
              ) : filtered.map((item, i) => {
                const cfg = STATUS_CFG[item.status] || STATUS_CFG.pending
                return (
                  <div key={i} className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border ${cfg.bg}`}>
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${cfg.dot}`} />
                    <div className="flex-1 min-w-0">
                      <p className={`text-[11px] text-zinc-200 truncate ${blur}`}>{item.nama}</p>
                      <p className={`text-[10px] text-zinc-600 font-mono ${blur}`}>{item.nomorWa}</p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <span className={`text-[10px] font-medium ${cfg.text}`}>{cfg.label}</span>
                      {item.processedAt && (
                        <p className="text-[9px] text-zinc-600 font-mono">
                          {new Date(item.processedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {items.length === 0 && !loadingDM && (
            <p className="text-xs text-zinc-600 text-center py-2">Tidak ada antrian DM saat ini</p>
          )}
        </>
      )}
    </CollapsibleCard>
  )
}

// ─── Main Dashboard ──────────────────────────────────────────────────────────

export default function Dashboard() {
  const { botStatus } = useAuth()
  const privacyOn = usePrivacy()
  const blur = privacyOn ? 'privacy-blur' : ''

  const [extra, setExtra] = useState({ event: null, iuran: null, scheduled: null, aiQueue: null, nextAction: null, antiban: null, loading: true })
  const [incoming, setIncoming] = useState([])
  const seenIds = useRef(new Set())

  // Poll extra data
  const fetchExtra = useCallback(async () => {
    const [eventRes, iuranRes, scheduledRes, aiQueueRes, nextActionRes, incomingRes, antibanRes] = await Promise.allSettled([
      api.getNextEvent(),
      api.getIuranSummary(),
      api.getScheduled(),
      api.getAiQueue(50),
      api.getNextAction(),
      api.getIncomingMessages(20),
      api.getAntiban(),
    ])
    setExtra({
      event:      eventRes.status      === 'fulfilled' ? eventRes.value.data      : null,
      iuran:      iuranRes.status      === 'fulfilled' ? iuranRes.value.data      : null,
      scheduled:  scheduledRes.status  === 'fulfilled' ? scheduledRes.value.data  : null,
      aiQueue:    aiQueueRes.status    === 'fulfilled' ? aiQueueRes.value.data    : null,
      nextAction: nextActionRes.status === 'fulfilled' ? nextActionRes.value.data : null,
      antiban:    antibanRes.status    === 'fulfilled' ? antibanRes.value.data    : null,
      loading: false,
    })
    if (incomingRes.status === 'fulfilled') {
      const items = (incomingRes.value.data.items || []).map((m, i) => ({ ...m, id: `hist-${i}` }))
      setIncoming(items)
      items.forEach(m => seenIds.current.add(m.id))
    }
  }, [])

  useEffect(() => {
    fetchExtra()
    const id = setInterval(fetchExtra, 10000)
    return () => clearInterval(id)
  }, [fetchExtra])

  // SSE — live incoming message notifications
  useSSEMessages(useCallback((msg) => {
    const key = `${msg.from}|${msg.text}`
    if (seenIds.current.has(key)) return
    seenIds.current.add(key)
    msg.id = Date.now() + Math.random()

    setIncoming(prev => {
      const next = [msg, ...prev].slice(0, 30)
      return next
    })

    // In-app toast + notification history
    const preview = msg.text.length > 45 ? msg.text.substring(0, 45) + '…' : msg.text
    const sender = msg.from.split('@')[0]
    const dest = msg.isGroup ? 'Grup' : 'DM'
    toast.info(`${msg.isGroup ? '📣' : '💬'} ${dest} dari ${sender}: "${preview}"`)
    addNotification({ type: 'message', title: `${dest} dari ${sender}`, message: msg.text })

    // Browser notification if permitted
    if (Notification?.permission === 'granted') {
      new Notification(`Pesan Masuk — ${dest}`, {
        body: `${sender}: ${msg.text}`,
        icon: '/favicon.ico',
      })
    }
  }, []), useCallback((log) => {
    // Error & warning log notifications
    const preview = log.message?.length > 80 ? log.message.substring(0, 80) + '…' : log.message
    const isError = log.category === 'error'

    // In-app toast + notification history
    if (isError) {
      toast.error(`Error: ${preview}`)
    } else {
      toast.warning(`Warning: ${preview}`)
    }
    addNotification({
      type: log.category,
      title: isError ? 'Error Log' : 'Warning Log',
      message: log.message || 'Unknown',
    })

    // Browser notification
    if (Notification?.permission === 'granted') {
      new Notification(isError ? 'Error Log' : 'Warning Log', {
        body: log.message || 'Unknown',
        icon: '/favicon.ico',
        tag: `log-${log.category}-${Date.now()}`,
      })
    }
  }, []))

  // Request browser notification permission on mount
  useEffect(() => {
    if (Notification?.permission === 'default') {
      Notification.requestPermission().catch(() => {})
    }
  }, [])

  const s = botStatus || {}
  const loading = !botStatus

  return (
    <div className="flex flex-col gap-3 h-full">

      {/* ── Stat bar ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 flex-shrink-0">
        <StatCard
          title="Status"
          value={s.online ? 'ONLINE' : s.status?.toUpperCase() || '—'}
          sub={s.online ? `up ${s.uptimeHuman || '—'}` : 'tidak aktif'}
          icon={s.online ? '🟢' : '🔴'}
          accent={s.online}
          loading={loading}
        />
        <StatCard
          title="Pesan Hari Ini"
          value={s.messages?.today ?? '—'}
          sub={`DM ${s.messages?.dm ?? 0} · Grup ${s.messages?.group ?? 0}`}
          icon="💬"
          loading={loading}
        />
        <StatCard
          title="Memory / CPU"
          value={s.memory?.mb ? `${s.memory.mb} MB` : '—'}
          sub={`CPU ${s.cpu ?? '—'}%`}
          icon="⚡"
          loading={loading}
        />
        <StatCard
          title="Restarts"
          value={s.restarts ?? '—'}
          sub={s.lastActivity || 'Belum ada aktivitas'}
          icon="🔄"
          loading={loading}
        />
      </div>

      {/* ── Quota bar ── */}
      {s.quotas && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 flex-shrink-0">
          <QuotaCard
            label="Total Harian"
            used={s.quotas.totalMsg?.used}
            max={s.quotas.totalMsg?.max}
            icon="📊"
            loading={loading}
            sub={s.messages?.date ? `Reset: ${s.messages.date}` : null}
          />
          <QuotaCard label="DM Broadcast" used={s.quotas.dmBroadcast?.used} max={null} icon="📨" loading={loading} sub="Pengingat iuran" />
          <QuotaCard
            label="Outbound Init"
            used={s.quotas.outboundInit?.used}
            max={s.quotas.outboundInit?.max}
            icon="🧭"
            loading={loading}
            sub="5 orang/hari"
          />
          <QuotaCard label="AI Response" used={s.quotas.aiResponse?.used} max={s.quotas.aiResponse?.max} icon="🤖" loading={loading} />
          <QuotaCard label="Grup Message" used={s.quotas.groupMsg?.used} max={s.quotas.groupMsg?.max} icon="📣" loading={loading} />
          <QuotaCard label="Autorespond" used={s.quotas.autorespond?.hits ?? 0} max={null} icon="📋" loading={loading}
            sub={`${s.quotas.autorespond?.enabled ? '✅ On' : '❌ Off'} · Miss ${s.quotas.autorespond?.misses ?? 0}`} />
        </div>
      )}

      {/* ── Live countdown banner ── */}
      <NextActionBanner />

      {/* ── Draggable card grid ── */}
      <DraggableGrid items={useMemo(() => [
        {
          id: 'live-feed',
          render: () => (
            <LiveFeedPanel
              incoming={incoming}
              aiQueue={extra.aiQueue}
              scheduled={extra.scheduled}
              nextAction={extra.nextAction}
              loadingExtra={extra.loading}
            />
          ),
        },
        {
          id: 'next-event',
          render: () => (
            <CollapsibleCard title="Event Berikutnya">
              {extra.loading ? <PageSpinner /> : extra.event?.found ? (
                <div className="text-center py-1">
                  <div className="text-3xl mb-2">{extra.event.event?.emoji || '📅'}</div>
                  <p className="text-sm font-semibold text-zinc-100">{extra.event.event?.title}</p>
                  <p className="text-[11px] text-zinc-500 mt-1 font-mono">{extra.event.tanggal}</p>
                  <div className="mt-3 inline-flex items-center gap-1 px-3 py-1.5 bg-amber-950/50 border border-amber-800/40 rounded-lg">
                    <span className="text-xs font-bold text-amber-400 font-mono">H-{extra.event.daysLeft}</span>
                  </div>
                </div>
              ) : <p className="text-xs text-zinc-600 text-center py-4">Tidak ada event mendatang</p>}
            </CollapsibleCard>
          ),
        },
        {
          id: 'antiban',
          render: () => (
            <AntiBanCard
              data={extra.antiban}
              loading={extra.loading}
              onAction={async (action) => {
                try {
                  if (action === 'resume') {
                    await api.antibanResume()
                    toast.info('🛡️ AntiBan resumed')
                  } else if (action === 'reset-warmup') {
                    await api.antibanResetWarmup()
                    toast.info('🛡️ Warm-up reset — 7 hari dimulai')
                  } else if (action === 'reset-risk') {
                    await api.antibanResetRisk()
                    toast.info('🛡️ Risk score direset')
                  }
                  fetchExtra()
                } catch (err) {
                  toast.error(`Gagal: ${err.message}`)
                }
              }}
            />
          ),
        },
        {
          id: 'dm-queue',
          render: () => <DMQueueCard stats={s.dmQueue} loading={loading} />,
        },
        {
          id: 'iuran',
          render: () => <IuranCard data={extra.iuran} loading={extra.loading} />,
        },
        {
          id: 'analytics',
          render: () => <TodayAnalyticsCard />,
        },
        {
          id: 'proses',
          render: () => (
            <CollapsibleCard title="Proses">
              <DataRow label="PM2 Status" value={s.status} />
              <DataRow label="PID"        value={s.pid} />
              <DataRow label="Terakhir Aktif" value={s.lastBotMessage} />
            </CollapsibleCard>
          ),
        },
      ], [incoming, extra, s, loading])} />
    </div>
  )
}
