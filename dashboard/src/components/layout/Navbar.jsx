import { useState, useRef, useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { useNotifications, markAllRead, clearNotifications } from '../../stores/notifications'
import { usePrivacy, togglePrivacy } from '../../stores/privacy'

const titles = {
  '/':          { title: 'Dashboard', sub: 'Status & aktivitas bot' },
  '/logs':      { title: 'Activity Logs', sub: 'Log pesan, command, dan error' },
  '/broadcast': { title: 'Broadcast', sub: 'Kirim pesan ke anggota' },
  '/commands':  { title: 'Command Manager', sub: 'Daftar command terdaftar' },
  '/bot':       { title: 'Bot Control', sub: 'Start · Stop · Restart' },
  '/iuran':     { title: 'Iuran', sub: 'Status pembayaran anggota' },
}

const NOTIF_ICON = {
  message: { icon: '💬', cls: 'bg-blue-950/50 border-blue-800/40 text-blue-300' },
  error:   { icon: '🔴', cls: 'bg-red-950/50 border-red-800/40 text-red-300' },
  warning: { icon: '⚠️', cls: 'bg-amber-950/50 border-amber-800/40 text-amber-300' },
}

function NotificationPanel({ open, onClose }) {
  const notifications = useNotifications()
  const panelRef = useRef(null)
  const unread = notifications.filter(n => !n.read).length

  useEffect(() => {
    if (!open) return
    const handler = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open, onClose])

  useEffect(() => {
    if (open && unread > 0) markAllRead()
  }, [open, unread])

  if (!open) return null

  return (
    <div ref={panelRef} className="absolute right-0 top-full mt-1 w-80 max-h-96 bg-zinc-900 border border-zinc-700/80 rounded-xl shadow-2xl z-50 flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-zinc-800">
        <span className="text-xs font-semibold text-zinc-200">Notifikasi</span>
        <div className="flex items-center gap-2">
          {notifications.length > 0 && (
            <button onClick={clearNotifications} className="text-[10px] text-zinc-500 hover:text-red-400 transition-colors">
              Hapus semua
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {notifications.length === 0 ? (
          <p className="text-xs text-zinc-600 text-center py-8">Belum ada notifikasi</p>
        ) : (
          notifications.map(n => {
            const cfg = NOTIF_ICON[n.type] || NOTIF_ICON.message
            return (
              <div key={n.id} className={`flex gap-2.5 px-3.5 py-2.5 border-b border-zinc-800/50 hover:bg-zinc-800/40 transition-colors ${!n.read ? 'bg-zinc-800/20' : ''}`}>
                <span className="text-sm flex-shrink-0 mt-0.5">{cfg.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-zinc-300 truncate">{n.title}</span>
                    {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-blue-400 flex-shrink-0" />}
                  </div>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-0.5">{n.message}</p>
                  <p className="text-[9px] text-zinc-600 font-mono mt-1">
                    {n.time.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </p>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

export function Navbar({ onMenuClick }) {
  const { pathname } = useLocation()
  const { botStatus, refreshStatus } = useAuth()
  const info = titles[pathname] || { title: 'Dashboard', sub: '' }
  const notifications = useNotifications()
  const unreadCount = notifications.filter(n => !n.read).length
  const [panelOpen, setPanelOpen] = useState(false)
  const privacyOn = usePrivacy()

  return (
    <header className="sticky top-0 z-10 flex items-center justify-between h-11 px-4 bg-zinc-950/90 backdrop-blur border-b border-zinc-800/80">
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onMenuClick}
          className="lg:hidden p-1.5 rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors flex-shrink-0"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[10px] font-mono text-emerald-500 hidden sm:block">&gt;_</span>
          <h1 className="text-sm font-semibold text-zinc-100 truncate">{info.title}</h1>
          <span className="text-zinc-700 hidden sm:block">/</span>
          <p className="text-xs text-zinc-500 hidden sm:block truncate">{info.sub}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 flex-shrink-0">
        {botStatus && (
          <div className={`hidden sm:flex items-center gap-1.5 text-xs rounded-full px-2.5 py-1 border font-mono ${
            botStatus.online
              ? 'bg-emerald-950/60 border-emerald-800/50 text-emerald-400'
              : 'bg-red-950/60 border-red-800/50 text-red-400'
          }`}>
            <span className={`w-1.5 h-1.5 rounded-full ${botStatus.online ? 'bg-emerald-400 animate-pulse glow-green' : 'bg-red-500'}`} />
            {botStatus.online ? `ONLINE · ${botStatus.uptimeHuman || '—'}` : 'OFFLINE'}
          </div>
        )}

        {/* Privacy toggle */}
        <button
          onClick={togglePrivacy}
          title={privacyOn ? 'Tampilkan data sensitif' : 'Sembunyikan data sensitif'}
          className={`p-1.5 rounded-md transition-colors ${
            privacyOn
              ? 'text-amber-400 bg-amber-500/10 hover:bg-amber-500/20'
              : 'text-zinc-600 hover:text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          {privacyOn ? (
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L3 3m6.878 6.878L21 21" />
            </svg>
          ) : (
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
            </svg>
          )}
        </button>

        {/* Notification bell */}
        <div className="relative">
          <button
            onClick={() => setPanelOpen(v => !v)}
            title="Notifikasi"
            className="p-1.5 rounded-md text-zinc-600 hover:text-zinc-300 hover:bg-zinc-800 transition-colors relative"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
            </svg>
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] flex items-center justify-center rounded-full bg-red-500 text-[8px] font-bold text-white px-0.5">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
          <NotificationPanel open={panelOpen} onClose={() => setPanelOpen(false)} />
        </div>

        <button
          onClick={refreshStatus}
          title="Refresh"
          className="p-1.5 rounded-md text-zinc-600 hover:text-zinc-300 hover:bg-zinc-800 transition-colors"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        </button>
      </div>
    </header>
  )
}
