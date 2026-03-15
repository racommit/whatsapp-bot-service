import axios from 'axios'

const BASE_URL = import.meta.env.VITE_API_URL || ''

const client = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
})

client.interceptors.request.use((config) => {
  const key = localStorage.getItem('bot_api_key')
  if (key) config.headers.Authorization = `Bearer ${key}`
  return config
})

client.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('bot_api_key')
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)

export const api = {
  // Status
  getStatus: () => client.get('/api/status'),
  getHealth: () => client.get('/health'),

  // Logs
  getLogs: (params = {}) => client.get('/api/logs', { params }),
  getErrors: (params = {}) => client.get('/api/logs/errors', { params }),
  flushLogs: (category) =>
    client.post('/api/logs/flush', null, {
      params: category ? { category } : {},
    }),
  getLogStreamUrl: () => {
    const key = localStorage.getItem('bot_api_key')
    const base = import.meta.env.VITE_API_URL || ''
    return `${base}/api/logs/stream?key=${encodeURIComponent(key || '')}`
  },

  // Bot control
  startBot: () => client.post('/api/bot/start'),
  stopBot: () => client.post('/api/bot/stop'),
  restartBot: () => client.post('/api/bot/restart'),

  // Data
  getNextEvent: () => client.get('/api/events/next'),
  getIuranSummary: () => client.get('/api/iuran/summary'),
  getPendingMessages: () => client.get('/api/messages/pending'),
  getDMQueue: () => client.get('/api/dm/queue'),
  getScheduled: () => client.get('/api/messages/scheduled'),

  // AI Queue
  getAiQueue: (limit = 20) => client.get('/api/ai-queue', { params: { limit } }),
  getNextAction: () => client.get('/api/bot/next-action'),
  getIncomingMessages: (limit = 30) => client.get('/api/messages/incoming', { params: { limit } }),

  // Broadcast & DM
  sendDM: (number, message) => client.post('/api/dm/send', { number, message }),
  broadcast: (message) => client.post('/api/broadcast', { message }),
  clearQueue: () => client.post('/api/dm/clear'),

  // Autorespond
  getAutorespond: () => client.get('/api/autorespond'),
  toggleAutorespond: (enabled) => client.put('/api/autorespond/toggle', { enabled }),
  toggleAIFallback: (enabled) => client.put('/api/autorespond/ai-fallback', { enabled }),
  getAutorespondEntries: () => client.get('/api/autorespond/entries'),
  createAutorespondEntry: (entry) => client.post('/api/autorespond/entries', entry),
  updateAutorespondEntry: (id, data) => client.put(`/api/autorespond/entries/${id}`, data),
  deleteAutorespondEntry: (id) => client.delete(`/api/autorespond/entries/${id}`),
  testAutorespond: (message) => client.post('/api/autorespond/test', { message }),
  resetAutorespondStats: () => client.post('/api/autorespond/stats/reset'),
  reloadAutorespond: () => client.post('/api/autorespond/reload'),

  // Groq AI
  getGroqConfig: () => client.get('/api/groq/config'),
  updateGroqConfig: (config) => client.put('/api/groq/config', config),
  testGroqConnection: (apiKey) => client.post('/api/groq/test', { apiKey }),

  // Self-learn
  getSelflearn: () => client.get('/api/selflearn'),
  deleteLearnedPattern: (id) => client.delete(`/api/selflearn/learned/${id}`),
  promoteLearnedPattern: (id) => client.post(`/api/selflearn/promote/${id}`),

  // Dormant greeting
  getDormantGreeting: () => client.get('/api/dormant-greeting'),

  // Message detail (hourly breakdown)
  getMessagesTodayDetail: () => client.get('/api/messages/today-detail'),

  // Analytics
  getAnalytics: () => client.get('/api/analytics'),
  getIuranTrend: () => client.get('/api/analytics/iuran-trend'),

  // Iuran Cashflow & Leaderboard
  getIuranCashflow: () => client.get('/api/iuran/cashflow'),
  getIuranLeaderboard: () => client.get('/api/iuran/leaderboard'),

  // Pengeluaran
  getPengeluaran: (bulan) => client.get('/api/pengeluaran', { params: bulan ? { bulan } : {} }),
  createPengeluaran: (data) => client.post('/api/pengeluaran', data),
  updatePengeluaran: (id, data) => client.put(`/api/pengeluaran/${id}`, data),
  deletePengeluaran: (id) => client.delete(`/api/pengeluaran/${id}`),

  // Bot Updates
  postBotUpdate: (data) => client.post('/api/bot/update', data),
  getBotUpdates: () => client.get('/api/bot/updates'),

  // AntiBan
  getAntiban: () => client.get('/api/antiban'),
  antibanResume: () => client.post('/api/antiban/resume'),
  antibanResetWarmup: () => client.post('/api/antiban/reset-warmup'),
  antibanResetRisk: () => client.post('/api/antiban/reset-risk'),

  // Users & Ban
  getUsers: () => client.get('/api/users'),
  banUser: (userId) => client.post(`/api/users/${encodeURIComponent(userId)}/ban`),
  unbanUser: (userId) => client.post(`/api/users/${encodeURIComponent(userId)}/unban`),
  deleteUser: (userId) => client.delete(`/api/users/${encodeURIComponent(userId)}`),
}

export default client
