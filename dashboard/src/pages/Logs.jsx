import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { api } from '../api/client'
import { Card } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { ConfirmModal } from '../components/ui/Modal'
import { PageSpinner } from '../components/ui/Spinner'
import { toast } from '../components/ui/Alert'
import { useAutoRefresh } from '../hooks/useAutoRefresh'

const FILTERS = [
  { key: 'all',     label: 'Semua',   badge: 'neutral' },
  { key: 'error',   label: 'Error',   badge: 'error' },
  { key: 'warning', label: 'Warning', badge: 'warning' },
  { key: 'message', label: 'Pesan',   badge: 'message' },
  { key: 'success', label: 'Sukses',  badge: 'success' },
]

const LINE_OPTIONS = [50, 100, 200, 500]

const logColors = {
  error:   'border-l-2 border-red-700/60 bg-red-950/20 text-red-300',
  warning: 'border-l-2 border-amber-700/60 bg-amber-950/20 text-amber-300',
  success: 'border-l-2 border-emerald-700/60 bg-emerald-950/20 text-emerald-300',
  message: 'border-l-2 border-violet-700/60 bg-violet-950/20 text-violet-300',
  event:   'border-l-2 border-sky-700/60 bg-sky-950/20 text-sky-300',
  info:    'border-l-2 border-zinc-700/40 text-zinc-400',
}

function LogEntry({ log }) {
  const cls = logColors[log.category] || logColors.info
  return (
    <div className={`flex gap-2 px-2.5 py-1.5 rounded-r-lg text-xs font-mono leading-relaxed ${cls}`}>
      <span className="flex-shrink-0 text-[10px] opacity-40 pt-0.5 min-w-[110px]">
        {log.timestamp || '—'}
      </span>
      <span className="break-all opacity-90">{log.message}</span>
    </div>
  )
}

export default function Logs() {
  const [logs, setLogs]         = useState([])
  const [filter, setFilter]     = useState('all')
  const [search, setSearch]     = useState('')
  const [lines, setLines]       = useState(100)
  const [loading, setLoading]   = useState(true)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [liveMode, setLiveMode] = useState(false)
  const [flushModal, setFlushModal] = useState(null)
  const [flushing, setFlushing] = useState(false)
  const [lastTime, setLastTime] = useState(null)
  const logEndRef = useRef(null)
  const sseRef    = useRef(null)

  const fetchLogs = useCallback(async () => {
    try {
      const res = await api.getLogs({ filter, lines })
      setLogs(res.data.logs || [])
      setLastTime(new Date())
    } catch (err) {
      if (err.response?.status !== 401) toast.error('Gagal mengambil log')
    } finally {
      setLoading(false)
    }
  }, [filter, lines])

  useAutoRefresh(fetchLogs, 10000, autoRefresh && !liveMode)

  // Immediately re-fetch when filter or lines change (skip first render — handled by useAutoRefresh)
  const isFirstRender = useRef(true)
  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return }
    if (liveMode) return
    setLoading(true)
    fetchLogs()
  }, [filter, lines]) // eslint-disable-line react-hooks/exhaustive-deps

  // SSE live mode
  useEffect(() => {
    if (!liveMode) {
      sseRef.current?.close()
      return
    }

    const url = api.getLogStreamUrl()
    const sse = new EventSource(url)
    sseRef.current = sse

    setLogs([])
    setLoading(false)

    sse.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        setLogs(prev => [...prev.slice(-499), data])
      } catch {}
    }
    sse.onerror = () => {
      toast.error('SSE koneksi terputus')
      setLiveMode(false)
    }

    return () => sse.close()
  }, [liveMode])

  // Scroll to bottom when live mode
  useEffect(() => {
    if (liveMode) logEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [logs, liveMode])

  async function handleFlush(category) {
    setFlushing(true)
    try {
      const res = await api.flushLogs(category)
      toast.success(res.data.message || 'Log berhasil dihapus')
      fetchLogs()
    } catch {
      toast.error('Gagal flush log')
    } finally {
      setFlushing(false)
      setFlushModal(null)
    }
  }

  const displayed = logs.filter(l =>
    !search || l.message?.toLowerCase().includes(search.toLowerCase())
  )

  const counts = {
    all:     logs.length,
    error:   logs.filter(l => l.category === 'error').length,
    warning: logs.filter(l => l.category === 'warning').length,
    message: logs.filter(l => l.category === 'message').length,
    success: logs.filter(l => l.category === 'success').length,
  }

  return (
    <div className="flex flex-col gap-3 h-full">
      {/* Controls */}
      <Card className="flex-shrink-0">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map(f => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                filter === f.key
                  ? 'bg-zinc-100 text-zinc-900'
                  : 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200'
              }`}
            >
              {f.label}
              {counts[f.key] > 0 && (
                <span className={`ml-1 text-[10px] font-mono ${filter === f.key ? 'text-zinc-500' : 'text-zinc-600'}`}>
                  {counts[f.key]}
                </span>
              )}
            </button>
          ))}

          <select
            value={lines}
            onChange={e => setLines(Number(e.target.value))}
            className="px-2 py-1 text-xs border border-zinc-700 rounded-lg bg-zinc-800 text-zinc-300 focus:outline-none"
          >
            {LINE_OPTIONS.map(n => <option key={n} value={n}>{n} baris</option>)}
          </select>

          <div className="flex-1" />

          <button
            onClick={() => { setLiveMode(!liveMode); if (!liveMode) setAutoRefresh(false) }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
              liveMode ? 'bg-red-950/60 text-red-400 border border-red-800/50' : 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${liveMode ? 'bg-red-400 animate-pulse' : 'bg-zinc-600'}`} />
            {liveMode ? 'LIVE' : 'Live'}
          </button>

          <button
            onClick={() => { setAutoRefresh(!autoRefresh); if (!autoRefresh) setLiveMode(false) }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
              autoRefresh && !liveMode ? 'bg-blue-950/60 text-blue-400 border border-blue-800/50' : 'text-zinc-500 hover:bg-zinc-800'
            }`}
          >
            Auto
          </button>

          <Button variant="ghost" size="sm" onClick={fetchLogs}>↺</Button>
        </div>

        <div className="relative mt-2">
          <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="text"
            placeholder="Cari log..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-8 pr-4 py-1.5 text-xs border border-zinc-700 rounded-lg bg-zinc-800 text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 font-mono"
          />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-600 hover:text-zinc-400">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        {lastTime && !liveMode && (
          <p className="text-[10px] text-zinc-600 mt-1.5 font-mono">
            refreshed {lastTime.toLocaleTimeString('id-ID')}
          </p>
        )}
      </Card>

      {/* Log list */}
      <div className="flex-1 min-h-0 bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-4 py-2 border-b border-zinc-800 flex-shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono text-zinc-500">
              {liveMode ? '● STREAMING' : `${displayed.length} entries`}
            </span>
            {liveMode && <Badge variant="error" dot>Live</Badge>}
          </div>
          <Button size="sm" variant="ghost" onClick={() => setFlushModal('all')} className="text-zinc-600 hover:text-red-500 text-xs">
            Flush
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-0.5 font-mono">
          {loading ? (
            <PageSpinner />
          ) : displayed.length === 0 ? (
            <p className="text-xs text-zinc-600 text-center py-12">
              {search ? 'Tidak ada hasil.' : 'Log kosong.'}
            </p>
          ) : (
            displayed.map((log, i) => <LogEntry key={i} log={log} />)
          )}
          <div ref={logEndRef} />
        </div>
      </div>

      {/* Flush confirm */}
      <ConfirmModal
        open={!!flushModal}
        onClose={() => setFlushModal(null)}
        onConfirm={() => handleFlush(flushModal === 'all' ? undefined : flushModal)}
        title="Hapus Log"
        description={flushModal === 'all' ? 'Semua log akan dihapus permanen. Yakin?' : `Log kategori "${flushModal}" akan dihapus.`}
        confirmLabel="Hapus"
        confirmVariant="danger"
        loading={flushing}
      />
    </div>
  )
}
