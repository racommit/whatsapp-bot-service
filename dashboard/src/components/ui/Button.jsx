import { Spinner } from './Spinner'

const variants = {
  primary:   'bg-zinc-100 text-zinc-900 hover:bg-white focus-visible:ring-zinc-400',
  secondary: 'bg-zinc-800 text-zinc-200 ring-1 ring-zinc-700 hover:bg-zinc-700 focus-visible:ring-zinc-600',
  danger:    'bg-red-600 text-white hover:bg-red-500 focus-visible:ring-red-500',
  warning:   'bg-amber-500 text-zinc-900 hover:bg-amber-400 focus-visible:ring-amber-400',
  success:   'bg-emerald-600 text-white hover:bg-emerald-500 focus-visible:ring-emerald-500',
  ghost:     'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 focus-visible:ring-zinc-700',
}

const sizes = {
  sm:  'px-2.5 py-1.5 text-xs gap-1.5',
  md:  'px-3.5 py-2 text-sm gap-2',
  lg:  'px-5 py-2.5 text-sm gap-2',
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon,
  iconRight,
  children,
  className = '',
  ...props
}) {
  return (
    <button
      disabled={disabled || loading}
      className={`
        inline-flex items-center justify-center font-medium rounded-lg
        transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2
        disabled:opacity-40 disabled:cursor-not-allowed
        ${variants[variant] || variants.primary}
        ${sizes[size] || sizes.md}
        ${className}
      `}
      {...props}
    >
      {loading ? (
        <Spinner size={size === 'sm' ? 'xs' : 'sm'} className="flex-shrink-0 border-zinc-600 border-t-zinc-200" />
      ) : icon ? (
        <span className="flex-shrink-0">{icon}</span>
      ) : null}
      {children}
      {iconRight && !loading && (
        <span className="flex-shrink-0">{iconRight}</span>
      )}
    </button>
  )
}
