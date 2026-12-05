import { useState, useEffect } from 'react'

let privacyMode = localStorage.getItem('privacyMode') === 'true'
let listeners = []

function notify() { listeners.forEach(fn => fn(privacyMode)) }

export function togglePrivacy() {
  privacyMode = !privacyMode
  localStorage.setItem('privacyMode', privacyMode)
  notify()
}

export function usePrivacy() {
  const [state, setState] = useState(privacyMode)
  useEffect(() => {
    listeners.push(setState)
    setState(privacyMode)
    return () => { listeners = listeners.filter(l => l !== setState) }
  }, [])
  return state
}
