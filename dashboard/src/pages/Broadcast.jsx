import { useState, useEffect, useCallback } from 'react'
import { api } from '../api/client'
import { Card, CardHeader } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { ConfirmModal } from '../components/ui/Modal'
import { Alert, toast } from '../components/ui/Alert'
import { PageSpinner } from '../components/ui/Spinner'
import { usePrivacy } from '../stores/privacy'

const TABS = ['broadcast', 'dm', 'queue']

function QueueRow({ item }) {
  const privacyOn = usePrivacy()
  const blur = privacyOn ? 'privacy-blur' : ''
  return (
    <div className="flex items-center gap-3 px-4 py-3 border-b border-zinc-800/60 last:border-0 hover:bg-zinc-800/40">
      <div className="w-8 h-8 rounded-full bg-zinc-800 flex items-center justify-center text-sm flex-shrink-0">
        {item.nama?.[0]?.toUpperCase() || '?'}
      </div>
      <div className="flex-1 min-w-0">
        <p className={`text-sm font-medium text-zinc-200 truncate ${blur}`}>{item.nama || 'Tidak diketahui'}</p>
        <p className={`text-xs text-zinc-400 ${blur}`}>{item.nomorWa} · {item.attempts || 0}x percobaan</p>
      </div>
      <div className="flex-shrink-0 text-right">
        <Badge variant="pending" dot>Pending</Badge>
        {item.estimatedSend && (
          <p className="text-[10px] text-zinc-400 mt-1">{item.estimatedSend}</p>
        )}
      </div>
    </div>
  )
}

export default function Broadcast() {
  const [tab, setTab]           = useState('broadcast')
  const [message, setMessage]   = useState('')
  const [dmNumber, setDmNumber] = useState('')
  const [dmMsg, setDmMsg]       = useState('')
  const [queue, setQueue]       = useState(null)
  const [loading, setLoading]   = useState(false)
  const [queueLoading, setQueueLoading] = useState(true)
  const [clearConfirm, setClearConfirm] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [sentInfo, setSentInfo] = useState(null)

  const fetchQueue = useCallback(async () => {
    setQueueLoading(true)
    try {
      const res = await api.getPendingMessages()
      setQueue(res.data)
    } catch {
      // silent
    } finally {
      setQueueLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchQueue()
  }, [fetchQueue])

  async function handleBroadcast() {
    if (!message.trim()) return
    setLoading(true)
    setSentInfo(null)
    try {
      const res = await api.broadcast(message.trim())
      toast.success(`Broadcast dijadwalkan untuk ${res.data.totalRecipients} penerima`)
      setSentInfo({ type: 'broadcast', count: res.data.totalRecipients })
      setMessage('')
      setTimeout(fetchQueue, 1000)
    } catch (err) {
      toast.error(err.response?.data?.error || 'Gagal mengirim broadcast')
    } finally {
      setLoading(false)
    }
  }

  async function handleDM() {
    if (!dmNumber.trim() || !dmMsg.trim()) return
    setLoading(true)
    try {
      await api.sendDM(dmNumber.trim(), dmMsg.trim())
      toast.success('DM berhasil dijadwalkan')
      setDmNumber('')
      setDmMsg('')
      setTimeout(fetchQueue, 1000)
    } catch (err) {
      const errMsg = err.response?.data?.error || 'Gagal mengirim DM'
      toast.error(errMsg)
    } finally {
      setLoading(false)
    }
  }

  async function handleClear() {
    setClearing(true)
    try {
      const res = await api.clearQueue()
      toast.success(`${res.data.clearedCount} item dihapus dari queue`)
      fetchQueue()
    } catch {
      toast.error('Gagal menghapus queue')
    } finally {
      setClearing(false)
      setClearConfirm(false)
    }
  }

  const charCount = message.length
  const isOverLimit = charCount > 4096

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Tab selector */}
      <div className="flex gap-1 bg-zinc-800 rounded-xl p-1 w-fit">
        {[
          { key: 'broadcast', label: 'Broadcast Massal' },
          { key: 'dm',        label: 'Kirim DM' },
          { key: 'queue',     label: `Queue (${queue?.count ?? '…'})` },
        ].map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
              tab === t.key ? 'bg-zinc-600 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Broadcast tab */}
      {tab === 'broadcast' && (
        <Card>
          <CardHeader
            title="Broadcast ke Semua Anggota"
            subtitle="Pesan akan dikirim via DM ke semua anggota yang punya nomor WA terdaftar"
          />

          <Alert
            type="info"
            message="Pesan akan masuk ke DM queue dan dikirim otomatis setiap ~20 menit antara jam 08.00–22.00 WIB."
            className="mb-4"
          />

          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-zinc-400">Isi Pesan</label>
                <span className={`text-xs ${isOverLimit ? 'text-red-500 font-medium' : 'text-zinc-400'}`}>
                  {charCount} / 4096
                </span>
              </div>
              <textarea
                value={message}
                onChange={e => setMessage(e.target.value)}
                placeholder="Tulis pesan broadcast di sini...&#10;&#10;Mendukung format WhatsApp:&#10;*bold* _italic_ ~strikethrough~"
                rows={8}
                className={`w-full px-3.5 py-2.5 text-sm border rounded-xl bg-zinc-800 text-zinc-100 placeholder:text-zinc-600 resize-none focus:outline-none font-mono ${
                  isOverLimit ? 'border-red-700' : 'border-zinc-700 focus:border-zinc-500'
                }`}
              />
            </div>

            {sentInfo?.type === 'broadcast' && (
              <Alert
                type="success"
                title="Broadcast dijadwalkan"
                message={`Pesan akan dikirim ke ${sentInfo.count} penerima secara bertahap.`}
                onDismiss={() => setSentInfo(null)}
              />
            )}

            <div className="flex items-center justify-end gap-2">
              <Button
                variant="secondary"
                onClick={() => setMessage('')}
                disabled={!message || loading}
              >
                Bersihkan
              </Button>
              <Button
                variant="primary"
                onClick={handleBroadcast}
                loading={loading}
                disabled={!message.trim() || isOverLimit}
                icon={
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                  </svg>
                }
              >
                Kirim Broadcast
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* DM tab */}
      {tab === 'dm' && (
        <Card>
          <CardHeader
            title="Kirim DM ke Nomor Spesifik"
            subtitle="Masukkan nomor WA dan pesan yang akan dikirim"
          />

          <div className="space-y-3">
            <div>
              <label className="text-xs font-medium text-zinc-400 mb-1.5 block">Nomor WhatsApp</label>
              <input
                type="text"
                value={dmNumber}
                onChange={e => setDmNumber(e.target.value)}
                placeholder="628xxxxxxxxxxxx"
                className="w-full px-3.5 py-2.5 text-sm border border-zinc-700 bg-zinc-800 text-zinc-100 placeholder:text-zinc-600 rounded-xl focus:outline-none focus:border-zinc-500 font-mono"
              />
              <p className="text-xs text-zinc-400 mt-1">Format: 628xxx (tanpa +, spasi, atau tanda kurung)</p>
            </div>

            <div>
              <label className="text-xs font-medium text-zinc-400 mb-1.5 block">Pesan</label>
              <textarea
                value={dmMsg}
                onChange={e => setDmMsg(e.target.value)}
                placeholder="Isi pesan DM..."
                rows={6}
                className="w-full px-3.5 py-2.5 text-sm border border-zinc-700 bg-zinc-800 text-zinc-100 placeholder:text-zinc-600 rounded-xl resize-none focus:outline-none focus:border-zinc-500"
              />
            </div>

            <div className="flex justify-end">
              <Button
                variant="primary"
                onClick={handleDM}
                loading={loading}
                disabled={!dmNumber.trim() || !dmMsg.trim()}
              >
                Kirim DM
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Queue tab */}
      {tab === 'queue' && (
        <Card padding={false}>
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-800">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">DM Queue</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                {queue?.count ?? 0} pesan pending
                {queue?.meta?.bulan ? ` · Bulan: ${queue.meta.bulan}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={fetchQueue}>Refresh</Button>
              {queue?.count > 0 && (
                <Button variant="danger" size="sm" onClick={() => setClearConfirm(true)}>
                  Hapus Queue
                </Button>
              )}
            </div>
          </div>

          {queueLoading ? (
            <PageSpinner />
          ) : !queue?.items?.length ? (
            <p className="text-sm text-zinc-400 text-center py-12">Queue kosong</p>
          ) : (
            <>
              {queue.items.map((item, i) => <QueueRow key={i} item={item} />)}
              {queue.hasMore && (
                <p className="text-xs text-center text-zinc-400 py-3">
                  Menampilkan 20 dari {queue.count} item
                </p>
              )}
            </>
          )}
        </Card>
      )}

      <ConfirmModal
        open={clearConfirm}
        onClose={() => setClearConfirm(false)}
        onConfirm={handleClear}
        title="Hapus DM Queue"
        description={`Semua ${queue?.count} pesan pending akan dihapus. Tindakan ini tidak bisa dibatalkan.`}
        confirmLabel="Hapus Queue"
        confirmVariant="danger"
        loading={clearing}
      />
    </div>
  )
}
