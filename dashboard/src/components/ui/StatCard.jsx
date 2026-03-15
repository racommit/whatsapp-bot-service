import { Spinner } from './Spinner'

export function StatCard({ title, value, sub, icon, loading = false, accent = false, className = '' }) {
  return (
    <div className={`
      relative bg-zinc-900 border rounded-xl p-3.5 overflow-hidden
      ${accent ? 'border-emerald-800/50 bg-emerald-950/30' : 'border-zinc-800'}
      ${className}
    `}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-widest truncate">{title}</p>
          {loading ? (
            <Spinner size="sm" className="mt-2 border-zinc-700 border-t-zinc-400" />
          ) : (
            <p className={`text-xl font-bold mt-1 leading-none truncate font-mono ${accent ? 'text-emerald-400' : 'text-zinc-100'}`}>
              {value ?? '—'}
            </p>
          )}
          {sub && !loading && (
            <p className="text-[11px] text-zinc-500 mt-1 truncate">{sub}</p>
          )}
        </div>
        {icon && (
          <span className="text-base flex-shrink-0 opacity-60">{icon}</span>
        )}
      </div>
    </div>
  )
}
