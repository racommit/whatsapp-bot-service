import { useState, useEffect } from 'react'

let notifications = []
let listeners = []
let idCounter = 0
const recentKeys = new Map() // dedup: key -> timestamp

function notify() { listeners.forEach(fn => fn([...notifications])) }

export function addNotification({ type, title, message }) {
  // Dedup: skip if same type+message was added in the last 60 seconds
  const dedupKey = `${type}:${(message || '').substring(0, 120)}`
  const now = Date.now()
  const lastSeen = recentKeys.get(dedupKey)
  if (lastSeen && now - lastSeen < 60_000) return
  recentKeys.set(dedupKey, now)
  // Cleanup old dedup entries every 50 additions
  if (recentKeys.size > 200) {
    for (const [k, t] of recentKeys) {
      if (now - t > 60_000) recentKeys.delete(k)
    }
  }

  idCounter++
  notifications = [
    { id: idCounter, type, title, message, read: false, time: new Date() },
    ...notifications,
  ].slice(0, 100)
  notify()
}

export function markAllRead() {
  notifications = notifications.map(n => ({ ...n, read: true }))
  notify()
}

export function clearNotifications() {
  notifications = []
  idCounter = 0
  notify()
}

export function useNotifications() {
  const [state, setState] = useState(notifications)
  useEffect(() => {
    const fn = (list) => setState(list)
    listeners.push(fn)
    setState([...notifications])
    return () => { listeners = listeners.filter(l => l !== fn) }
  }, [])
  return state
}
