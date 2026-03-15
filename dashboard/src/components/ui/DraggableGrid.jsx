import { useState, useEffect, useMemo, useCallback } from 'react'

const STORAGE_KEY = 'dashboard_card_order'

export function DraggableGrid({ items }) {
  const defaultOrder = useMemo(() => items.map(i => i.id), [items])

  const [order, setOrder] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        const parsed = JSON.parse(saved)
        const valid = parsed.filter(id => defaultOrder.includes(id))
        const missing = defaultOrder.filter(id => !valid.includes(id))
        return [...valid, ...missing]
      }
    } catch {}
    return defaultOrder
  })

  // Sync new/removed items
  useEffect(() => {
    const missing = defaultOrder.filter(id => !order.includes(id))
    const stale = order.filter(id => !defaultOrder.includes(id))
    if (missing.length > 0 || stale.length > 0) {
      setOrder(prev => [...prev.filter(id => defaultOrder.includes(id)), ...missing])
    }
  }, [defaultOrder])

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(order))
  }, [order])

  // Drag state
  const [dragId, setDragId] = useState(null)
  const [overId, setOverId] = useState(null)

  const itemMap = useMemo(() => new Map(items.map(i => [i.id, i])), [items])
  const orderedItems = order.map(id => itemMap.get(id)).filter(Boolean)

  const handleDragStart = useCallback((id) => {
    setDragId(id)
  }, [])

  const handleDragOver = useCallback((id) => {
    if (dragId && id !== dragId) setOverId(id)
  }, [dragId])

  const handleDrop = useCallback((id) => {
    if (!dragId || dragId === id) {
      setDragId(null)
      setOverId(null)
      return
    }
    setOrder(prev => {
      const next = [...prev]
      const fromIdx = next.indexOf(dragId)
      const toIdx = next.indexOf(id)
      if (fromIdx === -1 || toIdx === -1) return prev
      next.splice(fromIdx, 1)
      next.splice(toIdx, 0, dragId)
      return next
    })
    setDragId(null)
    setOverId(null)
  }, [dragId])

  const handleDragEnd = useCallback(() => {
    setDragId(null)
    setOverId(null)
  }, [])

  // Move up/down buttons
  const moveCard = useCallback((id, dir) => {
    setOrder(prev => {
      const idx = prev.indexOf(id)
      const target = idx + dir
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      ;[next[idx], next[target]] = [next[target], next[idx]]
      return next
    })
  }, [])

  return (
    <div className="columns-1 lg:columns-2 xl:columns-3 gap-3">
      {orderedItems.map((item, idx) => (
        <div
          key={item.id}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move'
            handleDragStart(item.id)
          }}
          onDragOver={(e) => {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            handleDragOver(item.id)
          }}
          onDrop={(e) => {
            e.preventDefault()
            handleDrop(item.id)
          }}
          onDragEnd={handleDragEnd}
          className={`mb-3 break-inside-avoid transition-all duration-150 ${
            dragId === item.id ? 'opacity-40 scale-[0.97]' : ''
          } ${
            overId === item.id && dragId !== item.id
              ? 'ring-2 ring-indigo-500/60 ring-offset-1 ring-offset-zinc-950 rounded-xl'
              : ''
          }`}
        >
          <div className="relative group">
            {/* Drag handle + reorder buttons */}
            <div className="absolute -top-1 left-1/2 -translate-x-1/2 z-10 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5 bg-zinc-700/90 rounded-b-md px-1">
              <button
                onClick={(e) => { e.stopPropagation(); moveCard(item.id, -1) }}
                className="px-1 py-0.5 text-zinc-400 hover:text-white transition-colors"
                title="Move up"
              >
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
                </svg>
              </button>
              <div className="cursor-grab active:cursor-grabbing px-1.5 py-0.5" title="Drag to reorder">
                <svg className="w-4 h-2.5 text-zinc-400" viewBox="0 0 20 12" fill="currentColor">
                  <circle cx="4" cy="2" r="1.5" />
                  <circle cx="10" cy="2" r="1.5" />
                  <circle cx="16" cy="2" r="1.5" />
                  <circle cx="4" cy="8" r="1.5" />
                  <circle cx="10" cy="8" r="1.5" />
                  <circle cx="16" cy="8" r="1.5" />
                </svg>
              </div>
              <button
                onClick={(e) => { e.stopPropagation(); moveCard(item.id, 1) }}
                className="px-1 py-0.5 text-zinc-400 hover:text-white transition-colors"
                title="Move down"
              >
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>
            {item.render()}
          </div>
        </div>
      ))}
    </div>
  )
}
