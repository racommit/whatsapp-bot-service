import { useState, useEffect } from 'react'

const variants = {
  success: { bar: 'bg-emerald-500', bg: 'bg-emerald-950/40 border-emerald-800/60', icon: 'text-emerald-400', text: 'text-emerald-300' },
  error:   { bar: 'bg-red-500',     bg: 'bg-red-950/40 border-red-800/60',         icon: 'text-red-400',     text: 'text-red-300' },
  warning: { bar: 'bg-amber-500',   bg: 'bg-amber-950/40 border-amber-800/60',     icon: 'text-amber-400',   text: 'text-amber-300' },
  info:    { bar: 'bg-blue-500',    bg: 'bg-blue-950/40 border-blue-800/60',       icon: 'text-blue-400',    text: 'text-blue-300' },
}

const icons = {
  success: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />,
  error:   <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />,
  warning: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />,
  info:    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />,
}

export function Alert({ type = 'info', title, message, onDismiss, className = '' }) {
  const v = variants[type] || variants.info
  return (
    <div className={`flex gap-3 p-3.5 rounded-xl border ${v.bg} ${className}`}>
      <svg className={`w-4 h-4 flex-shrink-0 mt-0.5 ${v.icon}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
        {icons[type]}
      </svg>
      <div className="flex-1 min-w-0">
        {title && <p className={`text-xs font-semibold ${v.text}`}>{title}</p>}
        {message && <p className={`text-xs mt-0.5 ${v.text} opacity-80`}>{message}</p>}
      </div>
      {onDismiss && (
        <button onClick={onDismiss} className={`flex-shrink-0 ${v.icon} hover:opacity-70 transition-opacity`}>
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      )}
    </div>
  )
}

let toastQueue = []
let toastListeners = []

function notifyListeners() { toastListeners.forEach(fn => fn([...toastQueue])) }

export function toast(type, message, duration = 3500) {
  const id = Date.now() + Math.random()
  toastQueue = [...toastQueue, { id, type, message }]
  notifyListeners()
  setTimeout(() => { toastQueue = toastQueue.filter(t => t.id !== id); notifyListeners() }, duration)
}
toast.success = (msg) => toast('success', msg)
toast.error   = (msg) => toast('error', msg)
toast.warning = (msg) => toast('warning', msg)
toast.info    = (msg) => toast('info', msg)

export function ToastContainer() {
  const [toasts, setToasts] = useState([])
  useEffect(() => {
    const fn = (list) => setToasts(list)
    toastListeners.push(fn)
    return () => { toastListeners = toastListeners.filter(l => l !== fn) }
  }, [])

  return (
    <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2 max-w-xs w-full pointer-events-none">
      {toasts.map(t => {
        const v = variants[t.type] || variants.info
        return (
          <div key={t.id} className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border shadow-2xl pointer-events-auto animate-slide-in ${v.bg}`}>
            <div className={`w-0.5 h-5 rounded-full flex-shrink-0 ${v.bar}`} />
            <svg className={`w-3.5 h-3.5 flex-shrink-0 ${v.icon}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              {icons[t.type]}
            </svg>
            <p className={`text-xs ${v.text}`}>{t.message}</p>
          </div>
        )
      })}
    </div>
  )
}
