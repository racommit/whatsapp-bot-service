import { useState, useEffect } from 'react'
import { Modal } from './Modal'
import { api } from '../../api/client'
import { Spinner } from './Spinner'

const TYPE_LABELS = {
  autorespond: { label: 'Autorespond', color: 'text-violet-400 bg-violet-950/50' },
  ai:          { label: 'AI Response', color: 'text-cyan-400 bg-cyan-950/50' },
  'no-reply':  { label: 'No Reply', color: 'text-zinc-400 bg-zinc-800' },
  null:        { label: 'Tidak Diproses', color: 'text-zinc-500 bg-zinc-800/50' },
}

function matchesFilter(msg, filterType) {
  if (!filterType) return true
  if (filterType === 'no-reply') {
    // "Miss" includes both explicit no-reply and unprocessed (null) messages
    return !msg.replyType || msg.replyType === 'no-reply'
  }
  return msg.replyType === filterType
}

function formatPhone(from) {
  if (!from) return 'Unknown'
  const clean = String(from).replace(/@.*$/, '')
  if (clean.length > 10) {
    return `+${clean.slice(0, 2)} ${clean.slice(2, 5)}-${clean.slice(5, 9)}-${clean.slice(9)}`
  }
  return clean
}

function MessageRow({ msg }) {
  const [expanded, setExpanded] = useState(false)
  const typeInfo = TYPE_LABELS[msg.replyType] || TYPE_LABELS['null']

  return (
    <div
      className="px-4 py-2.5 hover:bg-zinc-800/50 cursor-pointer transition-colors"
      onClick={() => setExpanded(e => !e)}
    >
      <div className="flex items-start gap-3">
        <div className="flex-shrink-0 mt-0.5">
          <span className="text-[10px] font-mono text-zinc-500">{msg.time}</span>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <span className="text-xs font-medium text-zinc-300 truncate">{formatPhone(msg.from)}</span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${typeInfo.color}`}>
              {typeInfo.label}
            </span>
          </div>
          <p className="text-xs text-zinc-400 break-words">{msg.text || '(kosong)'}</p>
        </div>
        <span className="text-zinc-600 text-xs flex-shrink-0">{expanded ? '▲' : '▼'}</span>
      </div>
      {expanded && msg.replyText && (
        <div className="mt-2 ml-12 pl-3 border-l-2 border-zinc-700">
          <p className="text-[10px] text-zinc-500 mb-0.5">Balasan bot:</p>
          <p className="text-xs text-zinc-300 whitespace-pre-wrap break-words">{msg.replyText}</p>
        </div>
      )}
      {expanded && !msg.replyText && (
        <div className="mt-2 ml-12">
          <p className="text-[10px] text-zinc-600 italic">Tidak ada balasan</p>
        </div>
      )}
    </div>
  )
}

const EMPTY_MESSAGES = {
  autorespond: 'Belum ada pesan yang match autorespond hari ini',
  ai:          'Belum ada AI response hari ini',
  'no-reply':  'Belum ada pesan yang miss hari ini',
}

export function MessageDetailModal({ open, onClose, filterType, title }) {
  const [messages, setMessages] = useState([])
  const [totalToday, setTotalToday] = useState(0)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    api.getMessagesTodayDetail()
      .then(res => {
        if (cancelled) return
        const grouped = res.data?.grouped || {}
        setTotalToday(res.data?.total || 0)
        const all = []
        for (let h = 0; h < 24; h++) {
          const hourMsgs = grouped[h] || []
          for (const msg of hourMsgs) {
            if (matchesFilter(msg, filterType)) {
              all.push(msg)
            }
          }
        }
        setMessages(all)
      })
      .catch(() => setMessages([]))
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [open, filterType])

  const typeInfo = TYPE_LABELS[filterType]
  const modalTitle = title || (typeInfo ? `Detail ${typeInfo.label} Hari Ini` : 'Detail Pesan Hari Ini')

  return (
    <Modal open={open} onClose={onClose} title={modalTitle} description={`${messages.length} dari ${totalToday} pesan hari ini`} size="xl">
      <div className="max-h-[60vh] overflow-y-auto -mx-5">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Spinner />
          </div>
        ) : messages.length === 0 ? (
          <div className="text-center py-12 px-4">
            <p className="text-sm text-zinc-500">{EMPTY_MESSAGES[filterType] || 'Tidak ada data hari ini'}</p>
            <p className="text-xs text-zinc-600 mt-2">Angka di stat card adalah total kumulatif, detail hanya tersedia untuk hari ini</p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/50">
            {messages.map((msg, i) => (
              <MessageRow key={msg.id || i} msg={msg} />
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
