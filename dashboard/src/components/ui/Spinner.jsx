const sizes = {
  xs: 'w-3 h-3 border-[1.5px]',
  sm: 'w-4 h-4 border-2',
  md: 'w-6 h-6 border-2',
  lg: 'w-8 h-8 border-[3px]',
  xl: 'w-12 h-12 border-4',
}

export function Spinner({ size = 'md', className = '' }) {
  return (
    <span
      className={`
        inline-block rounded-full border-zinc-200 border-t-zinc-700
        animate-spin flex-shrink-0
        ${sizes[size] || sizes.md}
        ${className}
      `}
    />
  )
}

export function PageSpinner() {
  return (
    <div className="flex items-center justify-center h-64">
      <div className="text-center">
        <Spinner size="lg" className="mx-auto mb-3 border-zinc-200 border-t-emerald-600" />
        <p className="text-sm text-zinc-400">Memuat data...</p>
      </div>
    </div>
  )
}
