import { useState, useEffect, useCallback } from 'react'
import { api } from '../api/client'
import { toast } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, CardHeader } from '../components/ui/Card'
import { PageSpinner } from '../components/ui/Spinner'
import { usePrivacy } from '../stores/privacy'

function toWIB(ts) {
  if (!ts) return '—'
  return new Date(ts).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', hour12: false })
}

function formatUserId(userId) {
  // Tampilkan nomor bersih tanpa suffix
  return userId.replace(/@.*/, '')
}

function SpamBar({ count, max = 5 }) {
  const pct = Math.min((count / max) * 100, 100)
  const color = count >= max ? 'bg-red-500' : count >= 3 ? 'bg-amber-500' : 'bg-zinc-600'
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-zinc-500 font-mono w-6 text-right">{count}</span>
    </div>
  )
}

export default function Users() {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all') // 'all' | 'banned' | 'warned'
  const [actionLoading, setActionLoading] = useState(null)
  const privacyOn = usePrivacy()
  const blur = privacyOn ? 'privacy-blur' : ''

  const load = useCallback(async () => {
    try {
      const res = await api.getUsers()
      setUsers(res.data.users || [])
    } catch (err) {
      toast.error('Gagal memuat data user')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const handleBan = async (userId) => {
    setActionLoading(userId + ':ban')
    try {
      await api.banUser(userId)
      toast.success(`${formatUserId(userId)} berhasil di-ban`)
      await load()
    } catch {
      toast.error('Gagal ban user')
    } finally {
      setActionLoading(null)
    }
  }

  const handleUnban = async (userId) => {
    setActionLoading(userId + ':unban')
    try {
      await api.unbanUser(userId)
      toast.success(`${formatUserId(userId)} berhasil di-unban`)
      await load()
    } catch {
      toast.error('Gagal unban user')
    } finally {
      setActionLoading(null)
    }
  }

  const handleDelete = async (userId) => {
    if (!confirm(`Hapus tracking untuk ${formatUserId(userId)}?`)) return
    setActionLoading(userId + ':delete')
    try {
      await api.deleteUser(userId)
      toast.success('User dihapus dari tracking')
      await load()
    } catch {
      toast.error('Gagal hapus user')
    } finally {
      setActionLoading(null)
    }
  }

  const filtered = users.filter(u => {
    const q = search.toLowerCase()
    const matchSearch = search === '' || u.userId.includes(q) || (u.name && u.name.toLowerCase().includes(q))
    const matchFilter =
      filter === 'all' ||
      (filter === 'banned' && u.banned) ||
      (filter === 'warned' && u.warningCount > 0 && !u.banned)
    return matchSearch && matchFilter
  })

  const bannedCount = users.filter(u => u.banned).length
  const warnedCount = users.filter(u => u.warningCount > 0 && !u.banned).length

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center">
        <PageSpinner />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-zinc-950">
      <div className="p-6 max-w-6xl mx-auto">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-3xl font-bold text-white mb-1">User Management</h1>
          <p className="text-zinc-400 text-sm">Monitor dan kelola status ban pengguna bot</p>
        </div>

        {/* Stats row */}
        <div className="grid grid-cols-3 gap-4 mb-6">
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
            <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-widest">Total Tracked</p>
            <p className="text-2xl font-bold text-white mt-1">{users.length}</p>
          </div>
          <div className="bg-zinc-900 border border-red-900/30 rounded-xl p-4">
            <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-widest">Dibanned</p>
            <p className="text-2xl font-bold text-red-400 mt-1">{bannedCount}</p>
          </div>
          <div className="bg-zinc-900 border border-amber-900/30 rounded-xl p-4">
            <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-widest">Diperingati</p>
            <p className="text-2xl font-bold text-amber-400 mt-1">{warnedCount}</p>
          </div>
        </div>

        {/* Filter & Search */}
        <Card className="mb-4">
          <div className="p-4 flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              placeholder="Cari nomor / ID..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="flex-1 bg-zinc-800 border border-zinc-700 text-zinc-200 text-sm rounded-lg px-3 py-2 placeholder-zinc-500 focus:outline-none focus:border-zinc-500"
            />
            <div className="flex gap-2">
              {['all', 'banned', 'warned'].map(f => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-3 py-1.5 text-xs rounded-lg font-medium transition-colors ${
                    filter === f
                      ? f === 'banned' ? 'bg-red-500/20 text-red-400 ring-1 ring-red-800/50'
                        : f === 'warned' ? 'bg-amber-500/20 text-amber-400 ring-1 ring-amber-800/50'
                        : 'bg-zinc-700 text-white'
                      : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                  }`}
                >
                  {f === 'all' ? `Semua (${users.length})` : f === 'banned' ? `Banned (${bannedCount})` : `Warning (${warnedCount})`}
                </button>
              ))}
            </div>
            <Button variant="secondary" size="sm" onClick={load}>Refresh</Button>
          </div>
        </Card>

        {/* Table */}
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-zinc-800">
                  <th className="text-left px-4 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-widest">User ID</th>
                  <th className="text-left px-4 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-widest">Status</th>
                  <th className="text-left px-4 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-widest">Spam</th>
                  <th className="text-left px-4 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-widest">Terakhir Aktif</th>
                  <th className="text-right px-4 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-widest">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={5} className="text-center py-10 text-zinc-500 text-sm">
                      Tidak ada data
                    </td>
                  </tr>
                )}
                {filtered.map(u => (
                  <tr key={u.userId} className="border-b border-zinc-800/50 hover:bg-zinc-900/40 transition-colors">
                    <td className="px-4 py-3">
                      <div>
                        {u.name ? (
                          <>
                            <p className={`text-sm font-medium text-zinc-100 ${blur}`}>{u.name}</p>
                            <p className={`text-[10px] text-zinc-500 font-mono mt-0.5 ${blur}`}>{formatUserId(u.userId)}</p>
                          </>
                        ) : (
                          <>
                            <p className={`text-sm font-mono text-zinc-200 ${blur}`}>{formatUserId(u.userId)}</p>
                            <p className="text-[10px] text-zinc-600 mt-0.5 italic">Nama belum tersimpan</p>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {u.banned ? (
                        <div>
                          <Badge variant="error" dot>Banned</Badge>
                          {u.bannedUntil && u.bannedUntil < Date.now() + 50 * 365 * 24 * 60 * 60 * 1000 && (
                            <p className="text-[10px] text-zinc-500 mt-1">s/d {toWIB(u.bannedUntil)}</p>
                          )}
                        </div>
                      ) : u.warningCount > 0 ? (
                        <Badge variant="warning" dot>Warning</Badge>
                      ) : (
                        <Badge variant="neutral">Normal</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 w-36">
                      <SpamBar count={u.spamCount} />
                      {u.warningCount > 0 && (
                        <p className="text-[10px] text-amber-500 mt-1">{u.warningCount}x peringatan</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-xs text-zinc-400">{toWIB(u.lastMessageAt)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        {u.banned ? (
                          <Button
                            variant="success"
                            size="sm"
                            loading={actionLoading === u.userId + ':unban'}
                            onClick={() => handleUnban(u.userId)}
                          >
                            Unban
                          </Button>
                        ) : (
                          <Button
                            variant="danger"
                            size="sm"
                            loading={actionLoading === u.userId + ':ban'}
                            onClick={() => handleBan(u.userId)}
                          >
                            Ban
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          loading={actionLoading === u.userId + ':delete'}
                          onClick={() => handleDelete(u.userId)}
                          title="Hapus dari tracking"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filtered.length > 0 && (
            <div className="px-4 py-2 border-t border-zinc-800 text-xs text-zinc-500">
              Menampilkan {filtered.length} dari {users.length} user
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
