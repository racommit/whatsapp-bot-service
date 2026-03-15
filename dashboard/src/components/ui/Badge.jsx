const variants = {
  online:  'bg-emerald-950/70 text-emerald-400 ring-1 ring-emerald-800/60',
  offline: 'bg-red-950/70 text-red-400 ring-1 ring-red-800/60',
  error:   'bg-red-950/70 text-red-400 ring-1 ring-red-800/60',
  warning: 'bg-amber-950/70 text-amber-400 ring-1 ring-amber-800/60',
  success: 'bg-emerald-950/70 text-emerald-400 ring-1 ring-emerald-800/60',
  info:    'bg-blue-950/70 text-blue-400 ring-1 ring-blue-800/60',
  message: 'bg-violet-950/70 text-violet-400 ring-1 ring-violet-800/60',
  event:   'bg-sky-950/70 text-sky-400 ring-1 ring-sky-800/60',
  neutral: 'bg-zinc-800 text-zinc-400 ring-1 ring-zinc-700',
  pending: 'bg-amber-950/70 text-amber-400 ring-1 ring-amber-800/60',
  high:    'bg-red-950/70 text-red-400 ring-1 ring-red-800/60',
  low:     'bg-zinc-800 text-zinc-500 ring-1 ring-zinc-700',
}

export function Badge({ variant = 'neutral', children, dot = false, className = '' }) {
  const cls = variants[variant] || variants.neutral
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium ${cls} ${className}`}>
      {dot && (
        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
          variant === 'online' || variant === 'success' ? 'bg-emerald-400 animate-pulse' :
          variant === 'offline' || variant === 'error' ? 'bg-red-400' :
          variant === 'warning' || variant === 'pending' ? 'bg-amber-400' :
          'bg-current opacity-70'
        }`} />
      )}
      {children}
    </span>
  )
}
