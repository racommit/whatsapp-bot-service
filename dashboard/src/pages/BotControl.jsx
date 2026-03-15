import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext'
import { api } from '../api/client'
import { CollapsibleCard } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { ConfirmModal } from '../components/ui/Modal'
import { Badge } from '../components/ui/Badge'
import { toast } from '../components/ui/Alert'

function InfoRow({ label, value }) {
  if (!value && value !== 0) return null
  return (
    <div className="flex items-center justify-between py-1.5 border-b border-zinc-800/60 last:border-0">
      <span className="text-xs text-zinc-500">{label}</span>
      <span className="text-xs font-medium text-zinc-200 font-mono">{value}</span>
    </div>
  )
}

function ResourceBar({ label, value, max = 100, unit = '' }) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100))
  const color = pct > 80 ? 'bg-red-500' : pct > 60 ? 'bg-amber-500' : 'bg-emerald-500'
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[11px] text-zinc-500">{label}</span>
        <span className="text-[11px] font-medium text-zinc-300 font-mono">{value}{unit}</span>
      </div>
      <div className="h-1 bg-zinc-800 rounded-full overflow-hidden">
        <div className={`h-full rounded-full transition-all duration-700 ${color}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

const TYPE_OPTIONS = [
  { value: 'patch', label: 'Patch', desc: 'Bug fix kecil' },
  { value: 'minor', label: 'Minor', desc: 'Fitur baru' },
  { value: 'major', label: 'Major', desc: 'Breaking change' },
  { value: 'hotfix', label: 'Hotfix', desc: 'Fix darurat' },
]

const TYPE_BADGE = { patch: 'neutral', minor: 'info', major: 'warning', hotfix: 'error' }

export default function BotControl() {
  const { botStatus, refreshStatus } = useAuth()
  const [confirm, setConfirm] = useState(null)
  const [loading, setLoading] = useState(null)

  // Bot update form — matches updateLogger format
  const [updateForm, setUpdateForm] = useState({ description: '', changes: '', type: 'patch' })
  const [submitting, setSubmitting] = useState(false)
  const [updates, setUpdates] = useState([])
  const [loadingUpdates, setLoadingUpdates] = useState(false)

  useEffect(() => { fetchUpdates() }, [])

  async function fetchUpdates() {
    setLoadingUpdates(true)
    try {
      const res = await api.getBotUpdates()
      setUpdates(res.data?.data || [])
    } catch (_) {}
    setLoadingUpdates(false)
  }

  async function handleAction(action) {
    setLoading(action)
    setConfirm(null)
    try {
      if (action === 'start')   await api.startBot()
      if (action === 'stop')    await api.stopBot()
      if (action === 'restart') await api.restartBot()
      toast.success(action === 'start' ? 'Bot dijalankan' : action === 'stop' ? 'Bot dihentikan' : 'Bot restart...')
      setTimeout(refreshStatus, 2000)
    } catch (err) {
      toast.error(err.response?.data?.error || 'Gagal')
    } finally {
      setLoading(null)
    }
  }

  async function handleSubmitUpdate(e) {
    e.preventDefault()
    if (!updateForm.description.trim()) {
      toast.error('Deskripsi wajib diisi')
      return
    }
    setSubmitting(true)
    try {
      const res = await api.postBotUpdate(updateForm)
      const d = res.data?.data
      toast.success(`Update v${d?.newVersion} berhasil dikirim`)
      setUpdateForm({ description: '', changes: '', type: 'patch' })
      fetchUpdates()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Gagal mengirim update')
    }
    setSubmitting(false)
  }

  const online = botStatus?.online
  const s = botStatus || {}

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 h-full">

      {/* Left column — Bot Control */}
      <div className="flex flex-col gap-3">
        {/* Status + Controls */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
          <div className="flex items-center gap-5">
            <div className={`relative flex-shrink-0 w-16 h-16 rounded-2xl flex items-center justify-center text-3xl ${
              online ? 'bg-emerald-950/50 ring-2 ring-emerald-700/40' : 'bg-zinc-800 ring-2 ring-zinc-700'
            }`}>
              🤖
              {online && (
                <span className="absolute -top-1 -right-1 w-4 h-4 bg-emerald-500 rounded-full border-2 border-zinc-900 glow-green" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-base font-bold text-zinc-100 font-mono">wa-bot</span>
                <Badge variant={online ? 'online' : 'offline'} dot>
                  {online ? 'RUNNING' : s.status?.toUpperCase() || 'OFFLINE'}
                </Badge>
              </div>
              {s.uptimeHuman && <p className="text-xs text-zinc-500 font-mono">uptime {s.uptimeHuman}</p>}
              {s.uptime && <p className="text-[11px] text-zinc-600 mt-0.5">sejak {new Date(s.uptime).toLocaleString('id-ID')}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t border-zinc-800">
            <Button variant="success" size="sm" onClick={() => handleAction('start')}
              loading={loading === 'start'} disabled={!!loading || online}>
              ▶ Start
            </Button>
            <Button variant="danger" size="sm" onClick={() => setConfirm('stop')}
              loading={loading === 'stop'} disabled={!!loading || !online}>
              ■ Stop
            </Button>
            <Button variant="warning" size="sm" onClick={() => setConfirm('restart')}
              loading={loading === 'restart'} disabled={!!loading}>
              ↺ Restart
            </Button>
            <Button variant="secondary" size="sm" onClick={refreshStatus} disabled={!!loading}>
              Refresh
            </Button>
          </div>
        </div>

        {/* Resource monitor */}
        {botStatus?.memory && (
          <CollapsibleCard title="Resource Monitor">
            <div className="space-y-3 mb-4">
              <ResourceBar label="CPU Usage" value={s.cpu || 0} max={100} unit="%" />
              <ResourceBar label="Memory"    value={parseFloat(s.memory?.mb || 0)} max={512} unit=" MB" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-zinc-800/50 rounded-lg p-3 text-center">
                <p className="text-2xl font-bold text-zinc-100 font-mono">{s.cpu ?? '—'}<span className="text-sm">%</span></p>
                <p className="text-[10px] text-zinc-500 mt-1 uppercase tracking-wide">CPU</p>
              </div>
              <div className="bg-zinc-800/50 rounded-lg p-3 text-center">
                <p className="text-2xl font-bold text-zinc-100 font-mono">{s.memory?.mb ?? '—'}<span className="text-sm"> MB</span></p>
                <p className="text-[10px] text-zinc-500 mt-1 uppercase tracking-wide">Memory</p>
              </div>
            </div>
          </CollapsibleCard>
        )}

        {/* Process info */}
        {botStatus && (
          <CollapsibleCard title="Informasi Proses">
            <InfoRow label="PM2 Status"        value={s.status} />
            <InfoRow label="Uptime"            value={s.uptimeHuman} />
            <InfoRow label="Total Restart"     value={s.restarts} />
            <InfoRow label="Pesan Hari Ini"    value={s.messages?.today} />
            <InfoRow label="Aktivitas Terakhir" value={s.lastActivity} />
            <InfoRow label="Pesan Bot Terakhir" value={s.lastBotMessage} />
          </CollapsibleCard>
        )}
      </div>

      {/* Right column — Bot Update */}
      <div className="flex flex-col gap-3">
        <CollapsibleCard title="Bot Update">
          <form onSubmit={handleSubmitUpdate} className="space-y-3">
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Tipe Update</label>
              <div className="grid grid-cols-4 gap-2">
                {TYPE_OPTIONS.map(t => (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setUpdateForm(f => ({ ...f, type: t.value }))}
                    className={`px-2 py-2 rounded-lg text-center transition-all ${
                      updateForm.type === t.value
                        ? 'bg-blue-600/20 ring-1 ring-blue-500 text-blue-400'
                        : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-750'
                    }`}
                  >
                    <span className="block text-xs font-medium">{t.label}</span>
                    <span className="block text-[10px] text-zinc-500 mt-0.5">{t.desc}</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Deskripsi *</label>
              <textarea
                value={updateForm.description}
                onChange={e => setUpdateForm(f => ({ ...f, description: e.target.value }))}
                placeholder="Jelaskan perubahan yang dilakukan..."
                rows={3}
                className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Perubahan <span className="text-zinc-600">(pisahkan dengan koma)</span></label>
              <input
                type="text"
                value={updateForm.changes}
                onChange={e => setUpdateForm(f => ({ ...f, changes: e.target.value }))}
                placeholder="Fix bug login, Tambah validasi, Update UI"
                className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>
            <Button type="submit" variant="primary" size="sm" loading={submitting} disabled={submitting}>
              Bump & Kirim Update
            </Button>
          </form>
        </CollapsibleCard>

        {/* Riwayat update dari update_log.json */}
        <CollapsibleCard title="Riwayat Update" defaultOpen={true}>
          {loadingUpdates && <p className="text-[11px] text-zinc-500">Memuat riwayat...</p>}
          {!loadingUpdates && updates.length === 0 && (
            <p className="text-[11px] text-zinc-500">Belum ada riwayat update.</p>
          )}
          {updates.length > 0 && (
            <div className="space-y-2">
              {updates.slice(0, 8).map((u, i) => (
                <div key={u.id || i} className="bg-zinc-800/50 rounded-lg p-3">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-medium text-zinc-200 font-mono">v{u.version}</span>
                    <div className="flex items-center gap-2">
                      <Badge variant={TYPE_BADGE[u.type] || 'neutral'}>{u.type}</Badge>
                    </div>
                  </div>
                  <p className="text-[11px] text-zinc-300">{u.description}</p>
                  {u.changes?.length > 0 && (
                    <ul className="mt-1 space-y-0.5">
                      {u.changes.map((c, j) => (
                        <li key={j} className="text-[10px] text-zinc-500">• {c}</li>
                      ))}
                    </ul>
                  )}
                  <p className="text-[10px] text-zinc-600 mt-1">{u.date} — {u.author}</p>
                </div>
              ))}
            </div>
          )}
        </CollapsibleCard>
      </div>

      <ConfirmModal open={confirm === 'stop'} onClose={() => setConfirm(null)}
        onConfirm={() => handleAction('stop')} title="Stop Bot"
        description="Bot akan berhenti menerima pesan. Yakin?" confirmLabel="Stop" confirmVariant="danger" loading={loading === 'stop'} />
      <ConfirmModal open={confirm === 'restart'} onClose={() => setConfirm(null)}
        onConfirm={() => handleAction('restart')} title="Restart Bot"
        description="Koneksi WhatsApp akan terputus sementara." confirmLabel="Restart" confirmVariant="warning" loading={loading === 'restart'} />
    </div>
  )
}
