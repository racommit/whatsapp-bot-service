import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { api } from '../api/client'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('bot_api_key') || '')
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isVerifying, setIsVerifying] = useState(true)
  const [botStatus, setBotStatus] = useState(null)
  const [statusError, setStatusError] = useState(null)
  const pollingRef = useRef(null)

  const fetchStatus = useCallback(async () => {
    try {
      const res = await api.getStatus()
      setBotStatus(res.data)
      setStatusError(null)
    } catch (err) {
      setStatusError(err.message)
    }
  }, [])

  const startPolling = useCallback(() => {
    fetchStatus()
    pollingRef.current = setInterval(fetchStatus, 30000)
  }, [fetchStatus])

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current)
      pollingRef.current = null
    }
  }, [])

  const login = useCallback(async (key) => {
    localStorage.setItem('bot_api_key', key)
    setApiKey(key)

    // Verify key by hitting a protected endpoint
    try {
      const res = await api.getStatus()
      setBotStatus(res.data)
      setIsAuthenticated(true)
      return { success: true }
    } catch (err) {
      localStorage.removeItem('bot_api_key')
      setApiKey('')
      const msg = err.response?.status === 401
        ? 'API key salah. Coba lagi.'
        : 'Tidak dapat terhubung ke server.'
      return { success: false, error: msg }
    }
  }, [])

  const logout = useCallback(() => {
    localStorage.removeItem('bot_api_key')
    setApiKey('')
    setIsAuthenticated(false)
    setBotStatus(null)
    stopPolling()
  }, [stopPolling])

  // Verify stored key on mount
  useEffect(() => {
    const stored = localStorage.getItem('bot_api_key')
    if (!stored) {
      setIsVerifying(false)
      return
    }

    api.getStatus()
      .then((res) => {
        setBotStatus(res.data)
        setIsAuthenticated(true)
      })
      .catch(() => {
        localStorage.removeItem('bot_api_key')
        setApiKey('')
      })
      .finally(() => setIsVerifying(false))
  }, [])

  // Start polling when authenticated
  useEffect(() => {
    if (isAuthenticated) {
      startPolling()
    } else {
      stopPolling()
    }
    return () => stopPolling()
  }, [isAuthenticated, startPolling, stopPolling])

  return (
    <AuthContext.Provider value={{
      apiKey,
      isAuthenticated,
      isVerifying,
      botStatus,
      statusError,
      login,
      logout,
      refreshStatus: fetchStatus,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
