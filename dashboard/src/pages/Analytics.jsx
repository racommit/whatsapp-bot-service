import { useState, useEffect } from 'react'
import { api } from '../api/client'
import { toast } from '../components/ui/Alert'
import { PageSpinner } from '../components/ui/Spinner'
import { Card, CardHeader } from '../components/ui/Card'
import { StatCard } from '../components/ui/StatCard'
import { Badge } from '../components/ui/Badge'
import { MessageDetailModal } from '../components/ui/MessageDetailModal'
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts'

// ─── Color palette for charts ───────────────────────────────────────────────

const COLORS = {
  dm: '#3b82f6',      // blue
  group: '#10b981',   // emerald
  ai: '#06b6d4',      // cyan
  autorespond: '#8b5cf6', // violet
  miss: '#6b7280',    // gray
  bar: '#10b981',     // emerald for bars
}

const HOUR_LABELS = Array.from({ length: 24 }, (_, i) => `${i}:00`)

// ─── Hooks ──────────────────────────────────────────────────────────────────

function useAnalytics() {
  const [data, setData] = useState(null)
  const [iuranTrend, setIuranTrend] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true)
        setError(null)
        const [analyticsRes, trendRes] = await Promise.all([
          api.getAnalytics(),
          api.getIuranTrend(),
        ])
        setData(analyticsRes.data)
        setIuranTrend(trendRes.data)
      } catch (err) {
        console.error('Error fetching analytics:', err)
        setError(err.message || 'Gagal mengambil data analytics')
        toast.error('Gagal memuat data analytics')
      } finally {
        setLoading(false)
      }
    }

    fetchData()
  }, [])

  return { data, iuranTrend, loading, error }
}

// ─── Section 1: Messages Per Day (Line Chart) ───────────────────────────────

function MessagesPerDaySection({ data }) {
  const [dayFilter, setDayFilter] = useState(30) // 7, 30, atau null untuk semua

  if (!data?.daily || data.daily.length === 0) {
    return (
      <Card>
        <CardHeader title="Pesan per Hari" subtitle="Tren pengiriman pesan harian" />
        <div className="p-6 text-center text-zinc-500 text-sm">
          Belum ada data historis
        </div>
      </Card>
    )
  }

  // Filter data based on dayFilter
  let filteredData = data.daily
  if (dayFilter) {
    const cutoffDate = new Date()
    cutoffDate.setDate(cutoffDate.getDate() - dayFilter)
    filteredData = data.daily.filter(d => {
      const [year, month, day] = d.date.split('-').map(Number)
      const dataDate = new Date(year, month - 1, day)
      return dataDate >= cutoffDate
    })
  }

  // Reverse untuk tampil chronological (lama ke baru)
  filteredData = [...filteredData].reverse()

  return (
    <Card>
      <CardHeader title="Pesan per Hari" subtitle="Tren pengiriman pesan harian">
        <div className="flex gap-2">
          <button
            onClick={() => setDayFilter(7)}
            className={`px-3 py-1 text-xs rounded ${
              dayFilter === 7
                ? 'bg-emerald-500/20 text-emerald-400'
                : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
            }`}
          >
            7 hari
          </button>
          <button
            onClick={() => setDayFilter(30)}
            className={`px-3 py-1 text-xs rounded ${
              dayFilter === 30
                ? 'bg-emerald-500/20 text-emerald-400'
                : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
            }`}
          >
            30 hari
          </button>
          <button
            onClick={() => setDayFilter(null)}
            className={`px-3 py-1 text-xs rounded ${
              dayFilter === null
                ? 'bg-emerald-500/20 text-emerald-400'
                : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
            }`}
          >
            Semua
          </button>
        </div>
      </CardHeader>
      <div className="p-6 bg-zinc-900/50 rounded-lg overflow-x-auto">
        <ResponsiveContainer width="100%" height={300} minWidth={600}>
          <LineChart data={filteredData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
            <XAxis
              dataKey="date"
              stroke="#71717a"
              style={{ fontSize: '12px' }}
              tick={{ fill: '#a1a1aa' }}
            />
            <YAxis
              stroke="#71717a"
              style={{ fontSize: '12px' }}
              tick={{ fill: '#a1a1aa' }}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#1f2937',
                border: '1px solid #374151',
                borderRadius: '8px',
              }}
              labelStyle={{ color: '#f1f5f9' }}
              formatter={(value) => [String(value), '']}
              cursor={{ stroke: '#52525b', strokeWidth: 1 }}
            />
            <Legend
              wrapperStyle={{ paddingTop: '16px' }}
              iconType="line"
            />
            <Line
              type="monotone"
              dataKey="dm"
              stroke={COLORS.dm}
              name="DM"
              dot={false}
              strokeWidth={2}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="group"
              stroke={COLORS.group}
              name="Group"
              dot={false}
              strokeWidth={2}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}

// ─── Section 2: Peak Hours (Bar Chart) ──────────────────────────────────────

function PeakHoursSection({ data }) {
  const [hourMode, setHourMode] = useState('today') // 'today' atau 'average'

  if (!data) {
    return (
      <Card>
        <CardHeader title="Peak Hours" subtitle="Distribusi pesan per jam (WIB)" />
        <div className="p-6 text-center text-zinc-500 text-sm">
          Belum ada data jam</div>
      </Card>
    )
  }

  // Prepare hourly data
  const hourlyData =
    hourMode === 'today'
      ? data.todayHourly
      : data.hourlyAvg || new Array(24).fill(0)

  const chartData = HOUR_LABELS.map((label, i) => ({
    hour: label,
    messages: hourlyData[i] || 0,
  }))

  const maxValue = Math.max(...chartData.map(d => d.messages), 1)
  const getBarColor = (value) => {
    const ratio = value / maxValue
    if (ratio > 0.7) return COLORS.bar
    if (ratio > 0.4) return '#10b98155'
    return '#52525b'
  }

  return (
    <Card>
      <CardHeader title="Peak Hours" subtitle="Distribusi pesan per jam (WIB)">
        <div className="flex gap-2">
          <button
            onClick={() => setHourMode('today')}
            className={`px-3 py-1 text-xs rounded ${
              hourMode === 'today'
                ? 'bg-emerald-500/20 text-emerald-400'
                : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
            }`}
          >
            Hari ini
          </button>
          <button
            onClick={() => setHourMode('average')}
            className={`px-3 py-1 text-xs rounded ${
              hourMode === 'average'
                ? 'bg-emerald-500/20 text-emerald-400'
                : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
            }`}
          >
            Rata-rata
          </button>
        </div>
      </CardHeader>
      <div className="p-6 bg-zinc-900/50 rounded-lg overflow-x-auto">
        <ResponsiveContainer width="100%" height={300} minWidth={600}>
          <BarChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
            <XAxis
              dataKey="hour"
              stroke="#71717a"
              style={{ fontSize: '11px' }}
              tick={{ fill: '#a1a1aa' }}
            />
            <YAxis
              stroke="#71717a"
              style={{ fontSize: '12px' }}
              tick={{ fill: '#a1a1aa' }}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#1f2937',
                border: '1px solid #374151',
                borderRadius: '8px',
              }}
              labelStyle={{ color: '#f1f5f9' }}
              cursor={{ fill: '#52525b22' }}
            />
            <Bar dataKey="messages" name="Pesan" radius={[4, 4, 0, 0]}>
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={getBarColor(entry.messages)} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}

// ─── Section 3: AI vs Autorespond (Pie Chart + Stats) ────────────────────────

function AIVsAutorespondSection({ data }) {
  const [detailType, setDetailType] = useState(null)

  // Calculate aggregate stats from daily data
  let totalAI = 0,
    totalAutorespond = 0,
    totalMisses = 0

  if (data?.daily) {
    data.daily.forEach(d => {
      totalAI += d.ai || 0
      totalAutorespond += d.autorespond || 0
      totalMisses += d.arMisses || 0
    })
  }

  const total = totalAI + totalAutorespond + totalMisses || 1
  const hitRate = ((totalAutorespond / (totalAutorespond + totalMisses)) * 100).toFixed(1)

  const chartData = [
    { name: 'Autorespond Hit', value: totalAutorespond },
    { name: 'AI Response', value: totalAI },
    { name: 'Miss', value: totalMisses },
  ]

  return (
    <Card>
      <CardHeader title="AI vs Autorespond" subtitle="Perbandingan tipe response — klik angka untuk detail" />
      <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Pie Chart */}
        <div className="bg-zinc-900/50 rounded-lg p-4">
          <ResponsiveContainer width="100%" height={280}>
            <PieChart>
              <Pie
                data={chartData}
                cx="50%"
                cy="50%"
                innerRadius={60}
                outerRadius={100}
                paddingAngle={2}
                dataKey="value"
                label={({ name, percent }) => `${(percent * 100).toFixed(0)}%`}
                labelLine={false}
              >
                <Cell fill={COLORS.autorespond} />
                <Cell fill={COLORS.ai} />
                <Cell fill={COLORS.miss} />
              </Pie>
              <Tooltip
                contentStyle={{
                  backgroundColor: '#1f2937',
                  border: '1px solid #374151',
                  borderRadius: '8px',
                }}
                labelStyle={{ color: '#f1f5f9' }}
                formatter={(value) => [String(value), '']}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="mt-4 space-y-2 text-xs">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS.autorespond }} />
              <span className="text-zinc-400">Autorespond Hit</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS.ai }} />
              <span className="text-zinc-400">AI Response</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS.miss }} />
              <span className="text-zinc-400">Miss</span>
            </div>
          </div>
        </div>

        {/* Stats Cards — clickable, shows today's detail */}
        <div className="space-y-3">
          <div className="cursor-pointer hover:ring-1 hover:ring-violet-500/30 rounded-xl transition-all" onClick={() => setDetailType('autorespond')}>
            <StatCard title="Total Autorespond" value={totalAutorespond} icon="🤖" sub="klik — lihat detail hari ini" />
          </div>
          <div className="cursor-pointer hover:ring-1 hover:ring-cyan-500/30 rounded-xl transition-all" onClick={() => setDetailType('ai')}>
            <StatCard title="Total AI Response" value={totalAI} icon="⚡" sub="klik — lihat detail hari ini" />
          </div>
          <div className="cursor-pointer hover:ring-1 hover:ring-zinc-500/30 rounded-xl transition-all" onClick={() => setDetailType('no-reply')}>
            <StatCard title="Total Miss" value={totalMisses} icon="❌" sub="klik — lihat detail hari ini" />
          </div>
          <StatCard
            title="Hit Rate"
            value={`${hitRate}%`}
            sub={`${totalAutorespond}/${totalAutorespond + totalMisses}`}
            icon="🎯"
            accent
          />
        </div>
      </div>

      <MessageDetailModal
        open={!!detailType}
        onClose={() => setDetailType(null)}
        filterType={detailType}
      />
    </Card>
  )
}

// ─── Section 4: Iuran Trend (Bar Chart) ─────────────────────────────────────

function IuranTrendSection({ data }) {
  if (!data || data.labels?.length === 0) {
    return (
      <Card>
        <CardHeader title="Tren Iuran Bulanan" subtitle="Member yang bayar per bulan" />
        <div className="p-6 text-center text-zinc-500 text-sm">
          Belum ada data iuran trend
        </div>
      </Card>
    )
  }

  const chartData = (data.labels || []).map((label, i) => ({
    month: label,
    paid: data.paid?.[i] || 0,
  }))

  return (
    <Card>
      <CardHeader title="Tren Iuran Bulanan" subtitle="Member yang bayar per bulan" />
      <div className="p-6 bg-zinc-900/50 rounded-lg overflow-x-auto">
        <ResponsiveContainer width="100%" height={300} minWidth={600}>
          <BarChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
            <XAxis
              dataKey="month"
              stroke="#71717a"
              style={{ fontSize: '12px' }}
              tick={{ fill: '#a1a1aa' }}
            />
            <YAxis
              stroke="#71717a"
              style={{ fontSize: '12px' }}
              tick={{ fill: '#a1a1aa' }}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#1f2937',
                border: '1px solid #374151',
                borderRadius: '8px',
              }}
              labelStyle={{ color: '#f1f5f9' }}
              cursor={{ fill: '#52525b22' }}
            />
            <Bar
              dataKey="paid"
              fill={COLORS.bar}
              name="Jumlah Pembayar"
              radius={[4, 4, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}

// ─── Main Analytics Page ────────────────────────────────────────────────────

export default function Analytics() {
  const { data, iuranTrend, loading, error } = useAnalytics()

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center">
        <PageSpinner />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-zinc-950">
      <div className="p-6 max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-white mb-2">Analytics</h1>
          <p className="text-zinc-400 text-sm">
            Visualisasi data pesan dan iuran dengan 90 hari history
          </p>
        </div>

        {error && (
          <div className="mb-6 p-4 bg-red-500/10 border border-red-500/30 rounded-lg">
            <p className="text-sm text-red-400">⚠️ Error: {error}</p>
          </div>
        )}

        {/* Charts */}
        <div className="space-y-6">
          {data && <MessagesPerDaySection data={data} />}
          {data && <PeakHoursSection data={data} />}
          {data && <AIVsAutorespondSection data={data} />}
          {iuranTrend && <IuranTrendSection data={iuranTrend} />}
        </div>

        {!data && !error && (
          <Card>
            <div className="p-8 text-center text-zinc-500">
              <p className="text-sm mb-2">📊 Belum ada data tersedia</p>
              <p className="text-xs">
                Data akan muncul setelah beberapa hari penggunaan
              </p>
            </div>
          </Card>
        )}
      </div>
    </div>
  )
}
