import { useState } from 'react'

export function Card({ children, className = '', padding = true }) {
  return (
    <div className={`bg-zinc-900 border border-zinc-800 rounded-xl ${padding ? 'p-4' : ''} ${className}`}>
      {children}
    </div>
  )
}

export function CardHeader({ title, subtitle, action, className = '' }) {
  return (
    <div className={`flex items-start justify-between mb-3 ${className}`}>
      <div>
        <h3 className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">{title}</h3>
        {subtitle && <p className="text-[11px] text-zinc-500 mt-0.5">{subtitle}</p>}
      </div>
      {action && <div className="flex-shrink-0 ml-4">{action}</div>}
    </div>
  )
}

export function CollapsibleCard({ title, subtitle, defaultOpen = true, action, badge, children, className = '' }) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <div className={`bg-zinc-900 border border-zinc-800 rounded-xl ${className}`}>
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-3.5 py-2.5 text-left hover:bg-zinc-800/50 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <svg
            className={`w-3 h-3 text-zinc-600 transition-transform flex-shrink-0 ${open ? 'rotate-90' : ''}`}
            fill="none" stroke="currentColor" viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
          </svg>
          <span className="text-[11px] font-semibold text-zinc-300 uppercase tracking-wider truncate">{title}</span>
          {badge && <span className="flex-shrink-0">{badge}</span>}
          {subtitle && !open && <span className="text-[10px] text-zinc-600 hidden sm:block truncate">{subtitle}</span>}
        </div>
        {action && (
          <span className="flex-shrink-0 ml-2" onClick={e => e.stopPropagation()}>{action}</span>
        )}
      </button>

      {open && (
        <div className="border-t border-zinc-800/60 px-3.5 pb-3.5 pt-3">
          {children}
        </div>
      )}
    </div>
  )
}
