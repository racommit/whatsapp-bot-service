import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { Layout } from './components/layout/Layout'
import { ToastContainer } from './components/ui/Alert'
import { Spinner } from './components/ui/Spinner'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Analytics from './pages/Analytics'
import Logs from './pages/Logs'
import BotControl from './pages/BotControl'
import Broadcast from './pages/Broadcast'
import Commands from './pages/Commands'
import Iuran from './pages/Iuran'
import Autorespond from './pages/Autorespond'
import Users from './pages/Users'

function ProtectedRoute({ children }) {
  const { isAuthenticated, isVerifying } = useAuth()

  if (isVerifying) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center">
        <div className="text-center">
          <Spinner size="lg" className="mx-auto mb-3 border-zinc-700 border-t-emerald-400" />
          <p className="text-sm text-zinc-500">Memverifikasi sesi...</p>
        </div>
      </div>
    )
  }

  if (!isAuthenticated) return <Navigate to="/login" replace />
  return children
}

function AppRoutes() {
  const { isAuthenticated } = useAuth()

  return (
    <Routes>
      <Route
        path="/login"
        element={isAuthenticated ? <Navigate to="/" replace /> : <Login />}
      />
      <Route
        path="/*"
        element={
          <ProtectedRoute>
            <Layout>
              <Routes>
                <Route index element={<Dashboard />} />
                <Route path="analytics" element={<Analytics />} />
                <Route path="logs"      element={<Logs />} />
                <Route path="bot"       element={<BotControl />} />
                <Route path="broadcast" element={<Broadcast />} />
                <Route path="commands"  element={<Commands />} />
                <Route path="iuran"    element={<Iuran />} />
                <Route path="autorespond" element={<Autorespond />} />
                <Route path="users"     element={<Users />} />
                <Route path="*"         element={<Navigate to="/" replace />} />
              </Routes>
            </Layout>
          </ProtectedRoute>
        }
      />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
        <ToastContainer />
      </AuthProvider>
    </BrowserRouter>
  )
}
