import { useState, useEffect, useCallback } from 'react'
import { api } from '../api/client'
import { Card, CardHeader } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { StatCard } from '../components/ui/StatCard'
import { ConfirmModal } from '../components/ui/Modal'
import { MessageDetailModal } from '../components/ui/MessageDetailModal'
import { Alert, toast } from '../components/ui/Alert'
import { PageSpinner } from '../components/ui/Spinner'

// ── Category color mapping ──
const catColors = {
  greeting:  'bg-emerald-950/50 text-emerald-400',
  iuran:     'bg-blue-950/50 text-blue-400',
  help:      'bg-amber-950/50 text-amber-400',
  gratitude: 'bg-violet-950/50 text-violet-400',
  identity:  'bg-sky-950/50 text-sky-400',
  info:      'bg-teal-950/50 text-teal-400',
  casual:    'bg-zinc-800 text-zinc-400',
  fallback:  'bg-red-950/50 text-red-400',
  media:     'bg-purple-950/50 text-purple-400',
  general:   'bg-zinc-800 text-zinc-400',
}

const TABS = [
  { id: 'overview',  label: 'Overview' },
  { id: 'patterns',  label: 'Patterns' },
  { id: 'add',       label: 'Tambah' },
  { id: 'test',      label: 'Test Match' },
  { id: 'selflearn', label: 'Self-Learn' },
  { id: 'dormant', label: 'Dormant Greeting' },
]

export default function Autorespond() {
  // ── Global state ──
  const [tab, setTab] = useState('overview')
  const [loading, setLoading] = useState(true)
  const [config, setConfig] = useState(null)
  const [entries, setEntries] = useState([])

  // ── Overview ──
  const [toggling, setToggling] = useState(false)

  // ── Patterns ──
  const [search, setSearch] = useState('')
  const [catFilter, setCatFilter] = useState('Semua')
  const [expandedId, setExpandedId] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleteLoading, setDeleteLoading] = useState(false)

  // ── Form (add/edit) ──
  const [formData, setFormData] = useState({ id: '', category: '', customCat: '', keywords: '', phrases: '', replies: '' })
  const [formMode, setFormMode] = useState('create')
  const [editId, setEditId] = useState(null)
  const [formLoading, setFormLoading] = useState(false)
  const [formErrors, setFormErrors] = useState({})

  // ── Test ──
  const [testMsg, setTestMsg] = useState('')
  const [testResult, setTestResult] = useState(null)
  const [testLoading, setTestLoading] = useState(false)

  // ── Self-learn ──
  const [slData, setSlData] = useState(null)
  const [slLoading, setSlLoading] = useState(false)
  const [slTab, setSlTab] = useState('learned')
  const [slExpandedId, setSlExpandedId] = useState(null)
  const [slDeleteTarget, setSlDeleteTarget] = useState(null)
  const [slDeleteLoading, setSlDeleteLoading] = useState(false)
  const [slPromoteTarget, setSlPromoteTarget] = useState(null)
  const [slPromoteLoading, setSlPromoteLoading] = useState(false)

  // ── Dormant greeting ──
  const [dgData, setDgData] = useState(null)
  const [dgLoading, setDgLoading] = useState(false)
  const [dgFilter, setDgFilter] = useState('all') // all, replied, noReply, tagih

  // ── Groq AI ──
  const [groqConfig, setGroqConfig] = useState(null)
  const [groqApiKey, setGroqApiKey] = useState('')
  const [groqShowKey, setGroqShowKey] = useState(false)
  const [groqModel, setGroqModel] = useState('llama-3.3-70b-versatile')
  const [groqSaving, setGroqSaving] = useState(false)
  const [groqTesting, setGroqTesting] = useState(false)
  const [groqTestResult, setGroqTestResult] = useState(null)

  // ── Detail modal ──
  const [detailType, setDetailType] = useState(null)

  // ── Confirm modals ──
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetLoading, setResetLoading] = useState(false)

  // ── Fetch data ──
  const fetchData = useCallback(async () => {
    try {
      const [cfgRes, entRes] = await Promise.all([
        api.getAutorespond(),
        api.getAutorespondEntries(),
      ])
      setConfig(cfgRes.data)
      setEntries(entRes.data.entries || [])
    } catch {
      toast.error('Gagal memuat data autorespond')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // ── Self-learn fetch ──
  const fetchSelflearn = useCallback(async () => {
    setSlLoading(true)
    try {
      const res = await api.getSelflearn()
      setSlData(res.data)
    } catch {
      // silent - tab just shows empty
    } finally {
      setSlLoading(false)
    }
  }, [])

  useEffect(() => {
    if (tab === 'selflearn' && !slData) fetchSelflearn()
  }, [tab, slData, fetchSelflearn])

  // ── Dormant greeting fetch ──
  const fetchDormant = useCallback(async () => {
    setDgLoading(true)
    try {
      const res = await api.getDormantGreeting()
      setDgData(res.data)
    } catch {
      // silent
    } finally {
      setDgLoading(false)
    }
  }, [])

  useEffect(() => {
    if (tab === 'dormant' && !dgData) fetchDormant()
  }, [tab, dgData, fetchDormant])

  async function handleSlDelete() {
    if (!slDeleteTarget) return
    setSlDeleteLoading(true)
    try {
      await api.deleteLearnedPattern(slDeleteTarget.id)
      toast.success(`Pattern "${slDeleteTarget.trigger}" dihapus`)
      setSlDeleteTarget(null)
      fetchSelflearn()
    } catch {
      toast.error('Gagal menghapus pattern')
    } finally {
      setSlDeleteLoading(false)
    }
  }

  async function handleSlPromote() {
    if (!slPromoteTarget) return
    setSlPromoteLoading(true)
    try {
      await api.promoteLearnedPattern(slPromoteTarget.id)
      toast.success(`Pattern "${slPromoteTarget.trigger}" dipromote ke autorespond`)
      setSlPromoteTarget(null)
      fetchSelflearn()
      fetchData()
    } catch {
      toast.error('Gagal mempromote pattern')
    } finally {
      setSlPromoteLoading(false)
    }
  }

  // ── Groq fetch ──
  const fetchGroqConfig = useCallback(async () => {
    try {
      const res = await api.getGroqConfig()
      setGroqConfig(res.data)
      setGroqModel(res.data.model || 'llama-3.3-70b-versatile')
    } catch {}
  }, [])

  useEffect(() => {
    fetchGroqConfig()
  }, [fetchGroqConfig])

  async function handleGroqSave() {
    setGroqSaving(true)
    try {
      const updates = { model: groqModel }
      if (groqApiKey && !groqApiKey.includes('****')) updates.apiKey = groqApiKey
      await api.updateGroqConfig(updates)
      toast.success('Groq config disimpan!')
      setGroqApiKey('')
      fetchGroqConfig()
    } catch {
      toast.error('Gagal menyimpan Groq config')
    } finally {
      setGroqSaving(false)
    }
  }

  async function handleGroqTest() {
    setGroqTesting(true)
    setGroqTestResult(null)
    try {
      const keyToTest = groqApiKey && !groqApiKey.includes('****') ? groqApiKey : undefined
      const res = await api.testGroqConnection(keyToTest)
      setGroqTestResult(res.data)
    } catch (err) {
      setGroqTestResult({ success: false, error: err.response?.data?.error || err.message })
    } finally {
      setGroqTesting(false)
    }
  }

  // ── Handlers ──
  async function handleToggle(field) {
    setToggling(true)
    try {
      if (field === 'enabled') {
        await api.toggleAutorespond(!config.enabled)
        setConfig(prev => ({ ...prev, enabled: !prev.enabled }))
        toast.success(`Autorespond ${!config.enabled ? 'diaktifkan' : 'dinonaktifkan'}`)
      } else {
        await api.toggleAIFallback(!config.fallbackToAI)
        setConfig(prev => ({ ...prev, fallbackToAI: !prev.fallbackToAI }))
        toast.success(`AI Fallback ${!config.fallbackToAI ? 'diaktifkan' : 'dinonaktifkan'}`)
      }
    } catch {
      toast.error('Gagal mengubah pengaturan')
    } finally {
      setToggling(false)
    }
  }

  async function handleResetStats() {
    setResetLoading(true)
    try {
      await api.resetAutorespondStats()
      toast.success('Stats di-reset')
      setConfirmReset(false)
      fetchData()
    } catch {
      toast.error('Gagal reset stats')
    } finally {
      setResetLoading(false)
    }
  }

  function handleEditClick(entry) {
    setFormData({
      id: entry.id,
      category: entry.category,
      customCat: '',
      keywords: (entry.keywords || []).join(', '),
      phrases: (entry.phrases || []).join(', '),
      replies: (entry.replies || []).join('\n'),
    })
    setFormMode('edit')
    setEditId(entry.id)
    setFormErrors({})
    setTab('add')
  }

  function resetForm() {
    setFormData({ id: '', category: '', customCat: '', keywords: '', phrases: '', replies: '' })
    setFormMode('create')
    setEditId(null)
    setFormErrors({})
  }

  async function handleFormSubmit() {
    const errors = {}
    if (!formData.id.trim() && formMode === 'create') errors.id = 'ID wajib diisi'

    const cat = formData.category === '__custom' ? formData.customCat.trim() : formData.category
    if (!cat) errors.category = 'Kategori wajib dipilih'

    const keywords = formData.keywords.split(',').map(k => k.trim()).filter(Boolean)
    const phrases = formData.phrases.split(',').map(p => p.trim()).filter(Boolean)
    const replies = formData.replies.split('\n').map(r => r.trim()).filter(Boolean)

    if (keywords.length === 0 && phrases.length === 0) errors.keywords = 'Minimal 1 keyword atau phrase'
    if (replies.length === 0) errors.replies = 'Minimal 1 reply'

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors)
      return
    }

    setFormLoading(true)
    setFormErrors({})
    try {
      const payload = { id: formData.id.trim(), category: cat, keywords, phrases, replies }
      if (formMode === 'edit') {
        await api.updateAutorespondEntry(editId, payload)
        toast.success(`Pattern '${editId}' berhasil diupdate`)
      } else {
        await api.createAutorespondEntry(payload)
        toast.success(`Pattern '${payload.id}' berhasil ditambahkan`)
      }
      resetForm()
      fetchData()
      setTab('patterns')
    } catch (err) {
      toast.error(err.response?.data?.error || 'Gagal menyimpan')
    } finally {
      setFormLoading(false)
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return
    setDeleteLoading(true)
    try {
      await api.deleteAutorespondEntry(deleteTarget.id)
      toast.success(`Pattern '${deleteTarget.id}' dihapus`)
      setDeleteTarget(null)
      setExpandedId(null)
      fetchData()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Gagal menghapus')
    } finally {
      setDeleteLoading(false)
    }
  }

  async function handleTest() {
    if (!testMsg.trim()) return
    setTestLoading(true)
    setTestResult(null)
    try {
      const res = await api.testAutorespond(testMsg)
      setTestResult(res.data)
    } catch {
      toast.error('Gagal menguji pesan')
    } finally {
      setTestLoading(false)
    }
  }

  // ── Loading ──
  if (loading) return <PageSpinner />
  if (!config) return (
    <div className="flex items-center justify-center h-64">
      <p className="text-sm text-zinc-500">Data autorespond tidak tersedia</p>
    </div>
  )

  const stats = config.stats || {}
  const categories = ['Semua', ...new Set(entries.map(e => e.category))]
  const filteredEntries = entries.filter(e => {
    const matchSearch = !search ||
      e.id.toLowerCase().includes(search.toLowerCase()) ||
      e.category.toLowerCase().includes(search.toLowerCase()) ||
      (e.keywords || []).some(k => k.toLowerCase().includes(search.toLowerCase()))
    const matchCat = catFilter === 'Semua' || e.category === catFilter
    return matchSearch && matchCat
  })

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-zinc-100">Autorespond Manager</h1>
          <p className="text-xs text-zinc-500 mt-0.5">Kelola pattern & reply otomatis</p>
        </div>
        <Button variant="ghost" size="sm" onClick={fetchData}>Refresh</Button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-1 w-fit">
        {TABS.map(t => (
          <button
            key={t.id}
            onClick={() => { setTab(t.id); if (t.id === 'add' && formMode === 'create') resetForm() }}
            className={`px-4 py-2 rounded-md text-xs font-medium transition-colors ${
              tab === t.id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {t.id === 'patterns' ? `Patterns (${entries.length})` : t.id === 'add' && formMode === 'edit' ? 'Edit' : t.label}
          </button>
        ))}
      </div>

      {/* ── TAB: OVERVIEW ── */}
      {tab === 'overview' && (
        <div className="space-y-4">
          {/* Toggles */}
          <Card>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-zinc-200">Autorespond</p>
                  <p className="text-xs text-zinc-500">Aktifkan/nonaktifkan auto-reply dari list</p>
                </div>
                <Button
                  variant={config.enabled ? 'success' : 'secondary'}
                  size="sm"
                  loading={toggling}
                  onClick={() => handleToggle('enabled')}
                >
                  {config.enabled ? 'Aktif' : 'Nonaktif'}
                </Button>
              </div>
              <div className="border-t border-zinc-800" />
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-zinc-200">Groq AI Fallback</p>
                  <p className="text-xs text-zinc-500">Jika tidak match, fallback ke Groq AI (gratis)</p>
                </div>
                <Button
                  variant={config.fallbackToAI ? 'success' : 'secondary'}
                  size="sm"
                  loading={toggling}
                  onClick={() => handleToggle('fallback')}
                >
                  {config.fallbackToAI ? 'Aktif' : 'Nonaktif'}
                </Button>
              </div>

              {/* Groq Settings (expandable when AI active) */}
              {config.fallbackToAI && (
                <>
                  <div className="border-t border-zinc-800" />
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Groq Settings</p>

                    {/* API Key */}
                    <div>
                      <label className="text-xs text-zinc-500 mb-1 block">API Key</label>
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <input
                            type={groqShowKey ? 'text' : 'password'}
                            className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-200 focus:outline-none focus:border-emerald-500"
                            placeholder={groqConfig?.hasApiKey ? 'API key sudah diset (kosongkan jika tidak ingin mengubah)' : 'Masukkan Groq API key (gsk_...)'}
                            value={groqApiKey}
                            onChange={e => setGroqApiKey(e.target.value)}
                          />
                          <button
                            type="button"
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 text-xs"
                            onClick={() => setGroqShowKey(!groqShowKey)}
                          >
                            {groqShowKey ? '🙈' : '👁️'}
                          </button>
                        </div>
                      </div>
                      {groqConfig?.hasApiKey && (
                        <p className="text-xs text-emerald-500 mt-1">✅ API key sudah tersimpan</p>
                      )}
                    </div>

                    {/* Model */}
                    <div>
                      <label className="text-xs text-zinc-500 mb-1 block">Model</label>
                      <select
                        className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-200 focus:outline-none focus:border-emerald-500"
                        value={groqModel}
                        onChange={e => setGroqModel(e.target.value)}
                      >
                        <option value="llama-3.3-70b-versatile">Llama 3.3 70B (Recommended)</option>
                        <option value="llama-3.1-8b-instant">Llama 3.1 8B (Fastest)</option>
                        <option value="gemma2-9b-it">Gemma 2 9B</option>
                        <option value="meta-llama/llama-4-scout-17b-16e-instruct">Llama 4 Scout 17B</option>
                      </select>
                    </div>

                    {/* Buttons */}
                    <div className="flex gap-2">
                      <Button size="sm" loading={groqSaving} onClick={handleGroqSave}>
                        💾 Simpan
                      </Button>
                      <Button size="sm" variant="secondary" loading={groqTesting} onClick={handleGroqTest}>
                        🧪 Test Connection
                      </Button>
                    </div>

                    {/* Test Result */}
                    {groqTestResult && (
                      <div className={`rounded-lg p-3 text-sm ${groqTestResult.success ? 'bg-emerald-950/50 text-emerald-300' : 'bg-red-950/50 text-red-300'}`}>
                        {groqTestResult.success ? (
                          <>
                            <p className="font-medium mb-1">✅ Connected!</p>
                            <p className="text-xs opacity-80">{groqTestResult.response}</p>
                          </>
                        ) : (
                          <>
                            <p className="font-medium mb-1">❌ Gagal</p>
                            <p className="text-xs opacity-80">{groqTestResult.error}</p>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </Card>

          {/* Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatCard title="Total Patterns" value={stats.totalEntries} icon="📋" />
            <div className="cursor-pointer hover:ring-1 hover:ring-emerald-500/30 rounded-xl transition-all" onClick={() => setDetailType('autorespond')}>
              <StatCard title="Total Hits" value={stats.totalHits} icon="🎯" accent={stats.totalHits > 0} sub="klik — lihat detail hari ini" />
            </div>
            <div className="cursor-pointer hover:ring-1 hover:ring-zinc-500/30 rounded-xl transition-all" onClick={() => setDetailType('no-reply')}>
              <StatCard title="Total Misses" value={stats.totalMisses} icon="❌" sub="klik — lihat detail hari ini" />
            </div>
            <StatCard title="Hit Rate" value={stats.hitRate || 'N/A'} icon="📊" />
          </div>

          <MessageDetailModal
            open={!!detailType}
            onClose={() => setDetailType(null)}
            filterType={detailType}
          />

          {/* Top matches */}
          <Card padding={false}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">Top Matched Patterns</h3>
                <p className="text-xs text-zinc-500 mt-0.5">Pattern paling sering match</p>
              </div>
              <Button variant="danger" size="sm" onClick={() => setConfirmReset(true)}>Reset Stats</Button>
            </div>
            {(stats.topMatches || []).length === 0 ? (
              <p className="text-sm text-zinc-500 text-center py-6">Belum ada data</p>
            ) : (
              <div className="divide-y divide-zinc-800">
                {stats.topMatches.map((m, i) => (
                  <div key={m.id} className="flex items-center justify-between px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="text-xs text-zinc-600 w-5">{i + 1}.</span>
                      <span className="text-sm font-mono text-emerald-400">{m.id}</span>
                    </div>
                    <Badge variant="neutral">{m.count}x</Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ── TAB: PATTERNS ── */}
      {tab === 'patterns' && (
        <div className="space-y-3">
          {/* Search + category filter */}
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Cari pattern..."
              className="flex-1 px-3 py-2 bg-zinc-900 border border-zinc-800 rounded-lg text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-600"
            />
            <div className="flex gap-1 flex-wrap">
              {categories.map(cat => (
                <button
                  key={cat}
                  onClick={() => setCatFilter(cat)}
                  className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-colors ${
                    catFilter === cat
                      ? 'bg-zinc-700 text-zinc-100'
                      : 'bg-zinc-900 text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Entry list */}
          <Card padding={false}>
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
              <p className="text-xs text-zinc-400">{filteredEntries.length} pattern ditemukan</p>
              <Button variant="primary" size="sm" onClick={() => { resetForm(); setTab('add') }}>+ Tambah</Button>
            </div>
            {filteredEntries.length === 0 ? (
              <p className="text-sm text-zinc-500 text-center py-8">Tidak ada pattern</p>
            ) : (
              <div>
                {filteredEntries.map(entry => (
                  <div key={entry.id} className="border-b border-zinc-800/60 last:border-0">
                    {/* Summary row */}
                    <button
                      onClick={() => setExpandedId(expandedId === entry.id ? null : entry.id)}
                      className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-zinc-800/40 transition-colors"
                    >
                      <span className="text-sm font-mono font-semibold text-emerald-400 min-w-0 truncate">{entry.id}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium flex-shrink-0 ${catColors[entry.category] || catColors.general}`}>
                        {entry.category}
                      </span>
                      <div className="flex items-center gap-2 ml-auto flex-shrink-0 text-[10px] text-zinc-600">
                        <span>{(entry.keywords || []).length} kw</span>
                        <span>{(entry.phrases || []).length} phr</span>
                        <span>{(entry.replies || []).length} rpl</span>
                      </div>
                      <svg className={`w-3 h-3 text-zinc-600 transition-transform flex-shrink-0 ${expandedId === entry.id ? 'rotate-90' : ''}`}
                        fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                      </svg>
                    </button>

                    {/* Expanded detail */}
                    {expandedId === entry.id && (
                      <div className="px-4 pb-4 pt-1 border-t border-zinc-800/60 space-y-3">
                        {entry.keywords?.length > 0 && (
                          <div>
                            <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-widest mb-1.5">Keywords</p>
                            <div className="flex flex-wrap gap-1">
                              {entry.keywords.map((kw, i) => (
                                <span key={i} className="px-2 py-0.5 bg-zinc-800 rounded text-[11px] text-zinc-300">{kw}</span>
                              ))}
                            </div>
                          </div>
                        )}
                        {entry.phrases?.length > 0 && (
                          <div>
                            <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-widest mb-1.5">Phrases</p>
                            <div className="flex flex-wrap gap-1">
                              {entry.phrases.map((ph, i) => (
                                <span key={i} className="px-2 py-0.5 bg-blue-950/40 rounded text-[11px] text-blue-300">{ph}</span>
                              ))}
                            </div>
                          </div>
                        )}
                        <div>
                          <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-widest mb-1.5">Replies ({entry.replies?.length})</p>
                          <div className="space-y-1">
                            {entry.replies?.map((r, i) => (
                              <p key={i} className="text-xs text-zinc-400 bg-zinc-800/60 rounded-lg px-3 py-2">{r}</p>
                            ))}
                          </div>
                        </div>
                        <div className="flex gap-2 pt-2">
                          <Button variant="secondary" size="sm" onClick={() => handleEditClick(entry)}>Edit</Button>
                          <Button variant="danger" size="sm" onClick={() => setDeleteTarget(entry)}>Hapus</Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ── TAB: ADD/EDIT ── */}
      {tab === 'add' && (
        <Card>
          <CardHeader
            title={formMode === 'edit' ? `Edit: ${editId}` : 'Tambah Pattern Baru'}
            action={formMode === 'edit' && (
              <Button variant="ghost" size="sm" onClick={() => { resetForm(); setTab('patterns') }}>Batal Edit</Button>
            )}
          />
          <div className="space-y-4">
            {/* ID */}
            <div>
              <label className="text-xs font-medium text-zinc-400 block mb-1">ID</label>
              <input
                type="text"
                value={formData.id}
                onChange={e => setFormData(p => ({ ...p, id: e.target.value }))}
                disabled={formMode === 'edit'}
                placeholder="contoh: salam_pagi"
                className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-500 disabled:opacity-50"
              />
              <p className="text-[10px] text-zinc-600 mt-1">Huruf kecil, tanpa spasi (gunakan underscore)</p>
              {formErrors.id && <p className="text-[11px] text-red-400 mt-1">{formErrors.id}</p>}
            </div>

            {/* Category */}
            <div>
              <label className="text-xs font-medium text-zinc-400 block mb-1">Kategori</label>
              <select
                value={formData.category}
                onChange={e => setFormData(p => ({ ...p, category: e.target.value }))}
                className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 focus:outline-none focus:border-zinc-500"
              >
                <option value="">Pilih kategori...</option>
                {[...new Set(entries.map(e => e.category))].map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
                <option value="__custom">+ Kategori baru</option>
              </select>
              {formData.category === '__custom' && (
                <input
                  type="text"
                  value={formData.customCat}
                  onChange={e => setFormData(p => ({ ...p, customCat: e.target.value }))}
                  placeholder="Nama kategori baru"
                  className="w-full mt-2 px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
                />
              )}
              {formErrors.category && <p className="text-[11px] text-red-400 mt-1">{formErrors.category}</p>}
            </div>

            {/* Keywords */}
            <div>
              <label className="text-xs font-medium text-zinc-400 block mb-1">
                Keywords <span className="text-zinc-600">(pisahkan dengan koma)</span>
              </label>
              <textarea
                value={formData.keywords}
                onChange={e => setFormData(p => ({ ...p, keywords: e.target.value }))}
                rows={2}
                placeholder="halo, hai, hey, hello"
                className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-500 resize-none"
              />
              {formErrors.keywords && <p className="text-[11px] text-red-400 mt-1">{formErrors.keywords}</p>}
            </div>

            {/* Phrases */}
            <div>
              <label className="text-xs font-medium text-zinc-400 block mb-1">
                Phrases <span className="text-zinc-600">(pisahkan dengan koma)</span>
              </label>
              <textarea
                value={formData.phrases}
                onChange={e => setFormData(p => ({ ...p, phrases: e.target.value }))}
                rows={2}
                placeholder="apa kabar, gimana kabar"
                className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-500 resize-none"
              />
            </div>

            {/* Replies */}
            <div>
              <label className="text-xs font-medium text-zinc-400 block mb-1">
                Replies <span className="text-zinc-600">(satu per baris)</span>
              </label>
              <textarea
                value={formData.replies}
                onChange={e => setFormData(p => ({ ...p, replies: e.target.value }))}
                rows={5}
                placeholder={"Halo juga!\nHai bro!\nHey, ada apa?"}
                className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-500 resize-none"
              />
              {formErrors.replies && <p className="text-[11px] text-red-400 mt-1">{formErrors.replies}</p>}
            </div>

            {/* Submit */}
            <div className="flex gap-2 pt-1">
              <Button variant="primary" loading={formLoading} onClick={handleFormSubmit}>
                {formMode === 'edit' ? 'Simpan Perubahan' : 'Tambah Pattern'}
              </Button>
              {formMode === 'edit' && (
                <Button variant="ghost" onClick={() => { resetForm(); setTab('patterns') }}>Batal</Button>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* ── TAB: TEST MATCH ── */}
      {tab === 'test' && (
        <Card>
          <CardHeader title="Test Match" subtitle="Uji pesan terhadap semua pattern" />
          <div className="space-y-4">
            <div className="flex gap-2">
              <input
                type="text"
                value={testMsg}
                onChange={e => setTestMsg(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleTest()}
                placeholder="Ketik pesan untuk diuji..."
                className="flex-1 px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
              />
              <Button variant="primary" loading={testLoading} onClick={handleTest} disabled={!testMsg.trim()}>
                Test
              </Button>
            </div>

            {testResult && (
              testResult.matched ? (
                <div className="bg-emerald-950/30 border border-emerald-800/50 rounded-xl p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Badge variant="success" dot>Match!</Badge>
                    <span className="text-sm font-mono text-emerald-400">{testResult.id}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${catColors[testResult.category] || catColors.general}`}>
                      {testResult.category}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div><span className="text-zinc-500">Score:</span> <span className="text-amber-400 font-mono">{(testResult.score * 100).toFixed(0)}%</span></div>
                    <div><span className="text-zinc-500">Type:</span> <span className="text-zinc-300">{testResult.matchType}</span></div>
                  </div>
                  <div className="border-t border-emerald-800/30 pt-3">
                    <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-widest mb-1.5">Reply yang akan dikirim</p>
                    <p className="text-sm text-zinc-200 bg-zinc-800/60 rounded-lg px-3 py-2.5">{testResult.reply}</p>
                  </div>
                </div>
              ) : (
                <Alert type="warning" title="Tidak ada match" message="Pesan ini tidak cocok dengan pattern manapun. AI fallback akan digunakan jika diaktifkan." />
              )
            )}
          </div>
        </Card>
      )}

      {/* ── TAB: SELF-LEARN ── */}
      {tab === 'selflearn' && (
        <div className="space-y-4">
          {/* Header + refresh */}
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-zinc-100">Self-Learning Engine</h2>
              <p className="text-xs text-zinc-500 mt-0.5">Bot belajar otomatis dari percakapan</p>
            </div>
            <Button variant="ghost" size="sm" onClick={fetchSelflearn} loading={slLoading}>Refresh</Button>
          </div>

          {/* Stats cards */}
          {slData?.stats && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard title="Learned Patterns" value={slData.stats.learnedCount} icon="🧠" accent={slData.stats.learnedCount > 0} />
              <StatCard title="Missed Messages" value={slData.stats.missedCount} icon="📝" />
              <StatCard title="Pending Admin" value={slData.stats.pendingAdminCount} icon="⏳" />
              <StatCard title="Top Learned" value={slData.stats.topLearned?.length || 0} icon="🏆" />
            </div>
          )}

          {/* Sub-tabs */}
          <div className="flex gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-1 w-fit">
            {[
              { id: 'learned', label: `Learned (${slData?.learned?.length || 0})` },
              { id: 'missed', label: `Missed (${slData?.missed?.length || 0})` },
              { id: 'profanity', label: 'Kata Kasar' },
            ].map(t => (
              <button
                key={t.id}
                onClick={() => setSlTab(t.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  slTab === t.id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Sub-tab: Learned patterns */}
          {slTab === 'learned' && (
            <Card padding={false}>
              <div className="px-4 py-3 border-b border-zinc-800">
                <p className="text-xs text-zinc-400">Pattern yang dipelajari bot dari admin feedback & auto-learn</p>
              </div>
              {(!slData?.learned || slData.learned.length === 0) ? (
                <p className="text-sm text-zinc-500 text-center py-8">Belum ada pattern yang dipelajari</p>
              ) : (
                <div className="divide-y divide-zinc-800/60">
                  {slData.learned.map(p => (
                    <div key={p.id} className="border-b border-zinc-800/60 last:border-0">
                      <button
                        onClick={() => setSlExpandedId(slExpandedId === p.id ? null : p.id)}
                        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-zinc-800/40 transition-colors"
                      >
                        <span className="text-sm text-amber-400 font-medium min-w-0 truncate">"{p.trigger}"</span>
                        <Badge variant={p.learnedFrom === 'admin_feedback' ? 'success' : 'neutral'}>
                          {p.learnedFrom === 'admin_feedback' ? 'Admin' : 'Auto'}
                        </Badge>
                        <span className="text-[10px] text-zinc-600 ml-auto">{p.usageCount || 0}x used</span>
                        <svg className={`w-3 h-3 text-zinc-600 transition-transform flex-shrink-0 ${slExpandedId === p.id ? 'rotate-90' : ''}`}
                          fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                        </svg>
                      </button>
                      {slExpandedId === p.id && (
                        <div className="px-4 pb-4 pt-1 border-t border-zinc-800/60 space-y-3">
                          <div>
                            <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-widest mb-1">Response</p>
                            <p className="text-sm text-zinc-200 bg-zinc-800/60 rounded-lg px-3 py-2.5">{p.response}</p>
                          </div>
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div><span className="text-zinc-500">Source:</span> <span className="text-zinc-300">{p.learnedFrom}</span></div>
                            <div><span className="text-zinc-500">Created:</span> <span className="text-zinc-300">{new Date(p.createdAt).toLocaleDateString('id-ID')}</span></div>
                            <div><span className="text-zinc-500">Usage:</span> <span className="text-emerald-400">{p.usageCount || 0}x</span></div>
                            {p.taughtBy && <div><span className="text-zinc-500">Taught by:</span> <span className="text-zinc-300">{p.taughtBy}</span></div>}
                          </div>
                          <div className="flex gap-2 pt-2">
                            <Button variant="primary" size="sm" onClick={() => setSlPromoteTarget(p)}>Promote ke Autorespond</Button>
                            <Button variant="danger" size="sm" onClick={() => setSlDeleteTarget(p)}>Hapus</Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {/* Sub-tab: Missed messages */}
          {slTab === 'missed' && (
            <Card padding={false}>
              <div className="px-4 py-3 border-b border-zinc-800">
                <p className="text-xs text-zinc-400">Pesan yang tidak match pattern manapun (terakhir 50)</p>
              </div>
              {(!slData?.missed || slData.missed.length === 0) ? (
                <p className="text-sm text-zinc-500 text-center py-8">Belum ada missed messages</p>
              ) : (
                <div className="divide-y divide-zinc-800/60 max-h-96 overflow-y-auto">
                  {[...slData.missed].reverse().map((m, i) => (
                    <div key={i} className="px-4 py-2.5 flex items-start gap-3">
                      <span className="text-[10px] text-zinc-600 mt-0.5 flex-shrink-0 w-6">{slData.missed.length - i}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-zinc-300 break-words">"{m.text}"</p>
                        <div className="flex items-center gap-3 mt-1 text-[10px] text-zinc-600">
                          <span>{m.userId}</span>
                          <span>{new Date(m.timestamp).toLocaleString('id-ID', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' })}</span>
                          {m.similarCount > 1 && <Badge variant="warning">{m.similarCount}x mirip</Badge>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {/* Sub-tab: Profanity / Kata Kasar */}
          {slTab === 'profanity' && (
            <div className="space-y-4">
              <Card>
                <CardHeader title="Daftar Kata Kasar" subtitle="Bot akan roasting balik kalau detect kata-kata ini" />
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'anjing','anjg','anjir','anjrit','anj','ajg','ajig',
                    'bangsat','bgst','bngst','bangsad',
                    'kontol','kntl','kontl','kontel',
                    'memek','mmk','memex',
                    'ngentot','ngewe','entot','ngntot',
                    'babi','tolol','tol',
                    'goblok','goblog','gblk','goblg',
                    'bodoh','bodo','bdoh',
                    'bego','begok','bgo',
                    'tai','taik','tae','taek',
                    'kampret','kmprt','kamprt',
                    'setan','setn','iblis',
                    'bajingan','bjngn','keparat','kprt',
                    'monyet','mnyet','monyed',
                    'idiot','dungu',
                    'perek','pelacur','lonte','lont',
                    'jancok','jancuk','jnck','cok','cuk','cug',
                    'asu','asuu','kimak','pukimak','puki',
                    'pantek','pntk',
                    'bacot','bacod','bacott','bct',
                    'ndasmu','ndas','diamput','diancuk',
                    'geblek','somplak','songong','kampang',
                    'sialan','sial','brengsek','brngsk',
                    'laknat','bedebah','kunyuk','tengik',
                  ].map((w, i) => (
                    <span key={i} className="px-2 py-0.5 bg-red-950/40 border border-red-900/30 rounded text-[11px] text-red-400 font-mono">{w}</span>
                  ))}
                </div>
              </Card>

              <Card>
                <CardHeader title="Contoh Response Roasting" subtitle="Bot pilih random dari 40 variasi" />
                <div className="space-y-1.5 max-h-64 overflow-y-auto">
                  {[
                    'Woi mulut dijaga dong bro, emang gua temen SD lo? 😂',
                    'Ngomong kasar mah gampang, coba bayar iuran dulu sana 😂',
                    'Bro gua robot, ga punya perasaan. Tapi tetep ga sopan tuh 😂',
                    'Lo ngomong kasar gitu, iuran lo udah lunas belum? 🤔',
                    'Gua bot aja ga pernah ngomong kasar, masa lo kalah sama bot? 😅',
                    'Wkwk emosi banget, coba makan snickers dulu bro 🍫',
                    'Lo marah-marah gini, jangan-jangan belum bayar iuran ya? 🤣',
                    'Gua tetep baik kok sama lo, walaupun lo kasar 😇',
                  ].map((r, i) => (
                    <p key={i} className="text-xs text-zinc-400 bg-zinc-800/60 rounded-lg px-3 py-2">{r}</p>
                  ))}
                  <p className="text-[10px] text-zinc-600 text-center pt-2">...dan 32 variasi lainnya</p>
                </div>
              </Card>
            </div>
          )}

          {/* How it works */}
          <Card>
            <CardHeader title="Cara Kerja Self-Learn" />
            <div className="space-y-3 text-xs text-zinc-400">
              <div className="flex gap-3">
                <span className="text-emerald-400 font-bold flex-shrink-0">1.</span>
                <p>User kirim pesan yang ga match autorespond → bot bales <span className="text-amber-400">fallback gaul</span> + forward ke grup testing</p>
              </div>
              <div className="flex gap-3">
                <span className="text-emerald-400 font-bold flex-shrink-0">2.</span>
                <p>Admin <span className="text-amber-400">reply</span> pesan di grup testing → bot kirim jawaban ke user + <span className="text-emerald-400">belajar pattern baru</span></p>
              </div>
              <div className="flex gap-3">
                <span className="text-emerald-400 font-bold flex-shrink-0">3.</span>
                <p>Next time pesan mirip masuk → bot <span className="text-emerald-400">jawab otomatis</span> dari learned pattern</p>
              </div>
              <div className="flex gap-3">
                <span className="text-emerald-400 font-bold flex-shrink-0">4.</span>
                <p>Pesan mirip muncul <span className="text-amber-400">2x+</span> → bot auto-tambah keyword ke entry autorespond yang paling mirip</p>
              </div>
              <div className="flex gap-3">
                <span className="text-red-400 font-bold flex-shrink-0">!</span>
                <p>Kata kasar terdeteksi → bot <span className="text-red-400">roasting balik</span> dengan response gaul</p>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* ── Dormant Greeting Tab ── */}
      {tab === 'dormant' && (
        <div className="space-y-4">
          {dgLoading ? (
            <Card><div className="p-4 text-center text-zinc-500">Loading...</div></Card>
          ) : !dgData ? (
            <Card><div className="p-4 text-center text-zinc-500">Belum ada data sapaan</div></Card>
          ) : (
            <>
              {/* Stats cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Card>
                  <div className="p-3 text-center">
                    <p className="text-2xl font-bold text-zinc-100">{dgData.totalMembers}</p>
                    <p className="text-xs text-zinc-500">Total Member</p>
                  </div>
                </Card>
                <Card>
                  <div className="p-3 text-center">
                    <p className="text-2xl font-bold text-green-400">{dgData.totalReplied}</p>
                    <p className="text-xs text-zinc-500">Bales</p>
                  </div>
                </Card>
                <Card>
                  <div className="p-3 text-center">
                    <p className="text-2xl font-bold text-zinc-400">{dgData.totalNoReply}</p>
                    <p className="text-xs text-zinc-500">Ga Bales</p>
                  </div>
                </Card>
                <Card>
                  <div className="p-3 text-center">
                    <p className="text-2xl font-bold text-amber-400">{dgData.shouldTagih}</p>
                    <p className="text-xs text-zinc-500">Siap Ditagih</p>
                  </div>
                </Card>
              </div>

              {/* Progress bar */}
              <Card>
                <div className="p-3">
                  <div className="flex justify-between text-xs text-zinc-400 mb-1">
                    <span>Reply Rate</span>
                    <span>{dgData.replyRate}%</span>
                  </div>
                  <div className="h-2 bg-zinc-800 rounded-full overflow-hidden">
                    <div className="h-full bg-green-500 rounded-full transition-all" style={{ width: `${dgData.replyRate}%` }} />
                  </div>
                  <p className="text-xs text-zinc-500 mt-1">Bulan: {dgData.currentMonth} · Disapa bulan ini: {dgData.greetedThisMonth}</p>
                </div>
              </Card>

              {/* Filter */}
              <div className="flex gap-2">
                {[
                  { id: 'all', label: 'Semua', count: dgData.details?.length || 0 },
                  { id: 'replied', label: '✅ Bales', count: dgData.details?.filter(d => d.lastReplied).length || 0 },
                  { id: 'noReply', label: '😶 Ga Bales', count: dgData.details?.filter(d => !d.lastReplied && !d.shouldTagih).length || 0 },
                  { id: 'tagih', label: '🏷️ Siap Tagih', count: dgData.details?.filter(d => d.shouldTagih).length || 0 },
                ].map(f => (
                  <button
                    key={f.id}
                    onClick={() => setDgFilter(f.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      dgFilter === f.id ? 'bg-zinc-700 text-zinc-100' : 'bg-zinc-800/50 text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    {f.label} ({f.count})
                  </button>
                ))}
              </div>

              {/* Member list */}
              <Card>
                <div className="divide-y divide-zinc-800">
                  {(dgData.details || [])
                    .filter(d => {
                      if (dgFilter === 'replied') return d.lastReplied
                      if (dgFilter === 'noReply') return !d.lastReplied && !d.shouldTagih
                      if (dgFilter === 'tagih') return d.shouldTagih
                      return true
                    })
                    .map((d, i) => (
                      <div key={i} className="p-3 flex items-center justify-between">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-zinc-200">{d.nama}</span>
                            {d.shouldTagih && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/20 text-amber-400">TAGIH</span>
                            )}
                            {d.lastReplied && !d.shouldTagih && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-green-500/20 text-green-400">BALES</span>
                            )}
                            {!d.lastReplied && !d.shouldTagih && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-500/20 text-zinc-400">BELUM BALES</span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-500 mt-0.5 truncate">"{d.lastGreeting}"</p>
                          <div className="flex gap-3 mt-0.5">
                            <span className="text-[10px] text-zinc-600">Disapa {d.totalSapaan}x</span>
                            <span className="text-[10px] text-zinc-600">Bales {d.totalBales}x</span>
                            {d.lastSentAt && (
                              <span className="text-[10px] text-zinc-600">Terakhir: {new Date(d.lastSentAt).toLocaleDateString('id-ID')}</span>
                            )}
                          </div>
                        </div>
                        <div className="flex-shrink-0 ml-2">
                          {d.shouldTagih ? (
                            <span className="text-amber-400 text-lg">🏷️</span>
                          ) : d.lastReplied ? (
                            <span className="text-green-400 text-lg">✅</span>
                          ) : (
                            <span className="text-zinc-500 text-lg">😶</span>
                          )}
                        </div>
                      </div>
                    ))
                  }
                  {(!dgData.details || dgData.details.length === 0) && (
                    <div className="p-4 text-center text-zinc-500 text-sm">
                      Belum ada member yang disapa. Ketik <code className="bg-zinc-800 px-1 rounded">/sapa-dormant</code> di grup testing.
                    </div>
                  )}
                </div>
              </Card>

              {/* Aksi berikutnya */}
              <Card>
                <CardHeader title="📋 Aksi Berikutnya" />
                <div className="p-3 space-y-2">
                  {dgData.shouldTagih > 0 && (
                    <div className="flex items-start gap-2 text-sm">
                      <span className="text-amber-400 mt-0.5">🏷️</span>
                      <p className="text-zinc-300">
                        <span className="font-medium text-amber-400">{dgData.shouldTagih} member</span> bales sapaan → masukkan ke queue tagihan bulan depan
                      </p>
                    </div>
                  )}
                  {dgData.totalNoReply > 0 && (
                    <div className="flex items-start gap-2 text-sm">
                      <span className="text-zinc-400 mt-0.5">😶</span>
                      <p className="text-zinc-300">
                        <span className="font-medium text-zinc-300">{dgData.totalNoReply} member</span> belum bales → akan disapa lagi bulan depan (beda sapaan)
                      </p>
                    </div>
                  )}
                  {dgData.totalMembers === 0 && (
                    <div className="flex items-start gap-2 text-sm">
                      <span className="text-blue-400 mt-0.5">💡</span>
                      <p className="text-zinc-300">Ketik <code className="bg-zinc-800 px-1 rounded">/sapa-dormant</code> di grup testing untuk mulai sapa member dormant</p>
                    </div>
                  )}
                  <div className="flex items-start gap-2 text-sm">
                    <span className="text-blue-400 mt-0.5">📊</span>
                    <p className="text-zinc-300">Ketik <code className="bg-zinc-800 px-1 rounded">/sapa-stats</code> untuk lihat stats lengkap di WhatsApp</p>
                  </div>
                </div>
              </Card>

              {/* Cara kerja */}
              <Card>
                <CardHeader title="Cara Kerja Dormant Greeting" />
                <div className="p-3 space-y-2 text-xs text-zinc-400">
                  <div className="flex items-start gap-2">
                    <span className="text-blue-400 font-bold flex-shrink-0">1</span>
                    <p><code className="bg-zinc-800 px-1 rounded">/sapa-dormant</code> → bot kirim sapaan casual ke member yang belum bayar</p>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-green-400 font-bold flex-shrink-0">2</span>
                    <p>Member <span className="text-green-400">bales</span> → ditandai responsive, bulan depan masuk queue tagihan</p>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-zinc-300 font-bold flex-shrink-0">3</span>
                    <p>Member <span className="text-zinc-300">ga bales</span> → bulan depan disapa lagi pakai sapaan beda</p>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-amber-400 font-bold flex-shrink-0">4</span>
                    <p>Sapaan masuk queue dengan delay 5-10 menit antar pesan, aman dari spam filter</p>
                  </div>
                </div>
              </Card>
            </>
          )}
        </div>
      )}

      {/* ── Modals ── */}
      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Hapus Pattern?"
        description={`Pattern '${deleteTarget?.id}' akan dihapus permanen.`}
        confirmLabel="Hapus"
        confirmVariant="danger"
        loading={deleteLoading}
      />
      <ConfirmModal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        onConfirm={handleResetStats}
        title="Reset Stats?"
        description="Semua data statistik autorespond akan dihapus."
        confirmLabel="Reset"
        confirmVariant="danger"
        loading={resetLoading}
      />
      {/* Self-learn modals */}
      <ConfirmModal
        open={!!slDeleteTarget}
        onClose={() => setSlDeleteTarget(null)}
        onConfirm={handleSlDelete}
        title="Hapus Learned Pattern?"
        description={`Pattern "${slDeleteTarget?.trigger}" akan dihapus. Bot tidak akan bisa jawab pesan ini lagi.`}
        confirmLabel="Hapus"
        confirmVariant="danger"
        loading={slDeleteLoading}
      />
      <ConfirmModal
        open={!!slPromoteTarget}
        onClose={() => setSlPromoteTarget(null)}
        onConfirm={handleSlPromote}
        title="Promote ke Autorespond?"
        description={`Pattern "${slPromoteTarget?.trigger}" akan dipindahkan ke autorespond.json sebagai pattern permanent.`}
        confirmLabel="Promote"
        confirmVariant="primary"
        loading={slPromoteLoading}
      />
    </div>
  )
}
