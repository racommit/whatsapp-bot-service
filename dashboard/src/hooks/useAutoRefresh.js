import { useEffect, useRef, useState } from 'react'

export function useAutoRefresh(callback, intervalMs = 10000, enabled = true) {
  const [lastRefresh, setLastRefresh] = useState(null)
  const timerRef = useRef(null)
  const callbackRef = useRef(callback)

  useEffect(() => {
    callbackRef.current = callback
  })

  useEffect(() => {
    if (!enabled) {
      if (timerRef.current) clearInterval(timerRef.current)
      return
    }

    callbackRef.current()
    setLastRefresh(new Date())

    timerRef.current = setInterval(() => {
      callbackRef.current()
      setLastRefresh(new Date())
    }, intervalMs)

    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [enabled, intervalMs])

  return { lastRefresh }
}
