import { useState, useEffect, useCallback, useRef } from 'react'
import { Database, Wrench, Activity, Wifi, WifiOff, Settings as SettingsIcon, LogOut, ShoppingBag, Shield } from 'lucide-react'
import { ErrorBoundary } from './components/ErrorBoundary'
import Discovery from './pages/Discovery'
import Builder from './pages/Builder'
import Operations from './pages/Operations'
import Settings from './pages/Settings'
import Marketplace from './pages/Marketplace'
import Admin from './pages/Admin'
import Login from './pages/Login'
import Signup from './pages/Signup'
import { useAuth } from './hooks/useAuth'
import type { BankInfo, DeployedConnector } from './types'

type Tab = 'discovery' | 'builder' | 'operations' | 'marketplace' | 'settings' | 'admin'

type BackendStatus = 'connected' | 'db-only' | 'offline'

const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: 'discovery', label: 'Discovery', icon: <Database size={18} /> },
  { id: 'builder', label: 'Builder', icon: <Wrench size={18} /> },
  { id: 'operations', label: 'Operations', icon: <Activity size={18} /> },
  { id: 'marketplace', label: 'Marketplace', icon: <ShoppingBag size={18} /> },
  { id: 'settings', label: 'Settings', icon: <SettingsIcon size={18} /> },
  { id: 'admin', label: 'Admin', icon: <Shield size={18} /> },
]

const API_BASE = '/api'

// --- API helpers ---

async function fetchFromAPI<T>(path: string, fallbackKey: string): Promise<T[]> {
  try {
    const res = await fetch(`${API_BASE}${path}`, { signal: AbortSignal.timeout(3000) })
    if (res.ok) {
      const data = await res.json()
      const key = Object.keys(data).find(k => Array.isArray(data[k]))
      const items = key ? data[key] as T[] : []
      // Cache to localStorage for offline fallback
      localStorage.setItem(fallbackKey, JSON.stringify(items))
      return items
    }
  } catch {
    // API not available
  }
  try {
    const stored = localStorage.getItem(fallbackKey)
    return stored ? JSON.parse(stored) as T[] : []
  } catch {
    return []
  }
}

async function postToAPI(path: string, body: unknown): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    })
    return res.ok
  } catch {
    return false
  }
}

async function deleteFromAPI(path: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'DELETE',
      signal: AbortSignal.timeout(3000),
    })
    return res.ok
  } catch {
    return false
  }
}

async function checkBackendStatus(): Promise<BackendStatus> {
  try {
    const res = await fetch(`${API_BASE}/db-health`, { signal: AbortSignal.timeout(2000) })
    if (res.ok) {
      const data = await res.json()
      return data?.database === 'connected' ? 'connected' : 'db-only'
    }
    // Server responds but DB not connected
    return 'db-only'
  } catch {
    return 'offline'
  }
}

// --- App ---

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>('discovery')
  const [banks, setBanks] = useState<BankInfo[]>([])
  const [connectors, setConnectors] = useState<DeployedConnector[]>([])
  const [backendStatus, setBackendStatus] = useState<BackendStatus>('offline')
  const [authPage, setAuthPage] = useState<'login' | 'signup'>('login')
  const auth = useAuth()

  // Show login/signup if not in dev mode and not authenticated
  const requireAuth = !!import.meta.env.VITE_REQUIRE_AUTH
  if (requireAuth && !auth.isAuthenticated && !auth.isLoading) {
    if (authPage === 'signup') {
      return <Signup onSignup={async (name, email, password) => { const res = await auth.signup(name, email, password); return res; }} onSwitchToLogin={() => setAuthPage('login')} />
    }
    return <Login onLogin={auth.login} onSwitchToSignup={() => setAuthPage('signup')} />
  }

  // Track previous banks for diff detection
  const prevBanksRef = useRef<BankInfo[]>([])
  const prevConnectorsRef = useRef<DeployedConnector[]>([])
  const initialLoadDone = useRef(false)

  // Load initial data + check backend status
  useEffect(() => {
    checkBackendStatus().then(setBackendStatus)
    fetchFromAPI<BankInfo>('/banks', 'bankbridge:banks').then(data => {
      setBanks(data)
      prevBanksRef.current = data
      initialLoadDone.current = true
    })
    fetchFromAPI<DeployedConnector>('/connectors', 'bankbridge:connectors').then(data => {
      setConnectors(data)
      prevConnectorsRef.current = data
    })

    // Periodically check backend status
    const interval = setInterval(() => {
      checkBackendStatus().then(setBackendStatus)
    }, 30000)
    return () => clearInterval(interval)
  }, [])

  // Sync banks to API + localStorage on change
  useEffect(() => {
    if (!initialLoadDone.current) return
    // Cache locally
    localStorage.setItem('bankbridge:banks', JSON.stringify(banks))

    // Detect new banks and POST them
    const prevIds = new Set(prevBanksRef.current.map(b => b.id))
    for (const bank of banks) {
      if (!prevIds.has(bank.id)) {
        postToAPI('/banks', bank)
      }
    }

    // Detect deleted banks and DELETE them
    const currentIds = new Set(banks.map(b => b.id))
    for (const prev of prevBanksRef.current) {
      if (!currentIds.has(prev.id)) {
        deleteFromAPI(`/banks/${prev.id}`)
      }
    }

    prevBanksRef.current = banks
  }, [banks])

  // Sync connectors to API + localStorage on change
  useEffect(() => {
    if (!initialLoadDone.current) return
    localStorage.setItem('bankbridge:connectors', JSON.stringify(connectors))

    // Detect new/updated connectors and POST them
    const prevMap = new Map(prevConnectorsRef.current.map(c => [c.id, c]))
    for (const conn of connectors) {
      const prev = prevMap.get(conn.id)
      if (!prev || prev.version !== conn.version || prev.status !== conn.status) {
        postToAPI('/connectors', conn)
      }
    }

    prevConnectorsRef.current = connectors
  }, [connectors])

  const handleDeploy = useCallback((connector: DeployedConnector) => {
    setConnectors(prev => {
      const updated = [...prev.filter(c => c.toolName !== connector.toolName), connector]
      return updated
    })
  }, [])

  const statusConfig = {
    connected: { color: 'bg-emerald-400', label: 'Connected', Icon: Wifi },
    'db-only': { color: 'bg-amber-400', label: 'DB Only', Icon: Wifi },
    offline: { color: 'bg-red-400', label: 'Offline', Icon: WifiOff },
  }
  const status = statusConfig[backendStatus]

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100">
      <header className="border-b border-slate-700 bg-slate-900/95 backdrop-blur sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 flex items-center justify-between h-14">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center font-bold text-sm">
              BB
            </div>
            <span className="text-lg font-semibold">BankBridge</span>
            <span className="text-xs text-slate-400 bg-slate-800 px-2 py-0.5 rounded">Console</span>
          </div>

          <nav className="flex gap-1" role="tablist" aria-label="Console navigation">
            {tabs.map(tab => (
              <button
                key={tab.id}
                role="tab"
                aria-selected={activeTab === tab.id}
                aria-controls={`tabpanel-${tab.id}`}
                id={`tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  activeTab === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`}
              >
                {tab.icon}
                {tab.label}
                {tab.id === 'discovery' && banks.length > 0 && (
                  <span className="ml-1 text-[10px] bg-blue-500/30 text-blue-300 px-1.5 py-0.5 rounded-full" aria-label={`${banks.length} banks discovered`}>{banks.length}</span>
                )}
                {tab.id === 'operations' && connectors.length > 0 && (
                  <span className="ml-1 text-[10px] bg-green-500/30 text-green-300 px-1.5 py-0.5 rounded-full" aria-label={`${connectors.length} connectors deployed`}>{connectors.length}</span>
                )}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3" role="status" aria-live="polite" aria-label="System status">
            <div className="flex items-center gap-1.5" title={`Backend: ${status.label}`}>
              <div className={`w-2 h-2 rounded-full ${status.color}`} aria-hidden="true" />
              <span className="text-xs text-slate-500">{status.label}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className={`w-2 h-2 rounded-full ${banks.length > 0 ? 'bg-green-500' : 'bg-slate-500'}`} aria-hidden="true" />
              <span className="text-xs text-slate-400">
                {banks.length > 0 ? `${banks.length} bank${banks.length > 1 ? 's' : ''}` : 'Ready'}
              </span>
            </div>
            {auth.isAuthenticated && (
              <button onClick={auth.logout} className="text-slate-500 hover:text-slate-300 p-1" title="Sign out" aria-label="Sign out">
                <LogOut size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-6" aria-label="Console main content">
        <ErrorBoundary>
          <div role="tabpanel" id="tabpanel-discovery" aria-labelledby="tab-discovery" style={{ display: activeTab === 'discovery' ? 'block' : 'none' }}>
            <Discovery banks={banks} setBanks={setBanks} />
          </div>
          <div role="tabpanel" id="tabpanel-builder" aria-labelledby="tab-builder" style={{ display: activeTab === 'builder' ? 'block' : 'none' }}>
            <Builder banks={banks} connectors={connectors} onDeploy={handleDeploy} setConnectors={setConnectors} />
          </div>
          <div role="tabpanel" id="tabpanel-operations" aria-labelledby="tab-operations" style={{ display: activeTab === 'operations' ? 'block' : 'none' }}>
            <Operations connectors={connectors} banks={banks} setConnectors={setConnectors} />
          </div>
          <div role="tabpanel" id="tabpanel-marketplace" aria-labelledby="tab-marketplace" style={{ display: activeTab === 'marketplace' ? 'block' : 'none' }}>
            <Marketplace getAuthHeader={auth.getAuthHeader} />
          </div>
          <div role="tabpanel" id="tabpanel-settings" aria-labelledby="tab-settings" style={{ display: activeTab === 'settings' ? 'block' : 'none' }}>
            <Settings user={auth.user} getAuthHeader={auth.getAuthHeader} />
          </div>
          <div role="tabpanel" id="tabpanel-admin" aria-labelledby="tab-admin" style={{ display: activeTab === 'admin' ? 'block' : 'none', height: 'calc(100vh - 9rem)' }}>
            {activeTab === 'admin' && <Admin />}
          </div>
        </ErrorBoundary>
      </main>
    </div>
  )
}
