import { useState, useEffect } from 'react'
import { Users, KeyRound, RefreshCw, Trash2, Plus } from 'lucide-react'

interface ApiKey {
  id: string
  name: string
  key_prefix: string
  scopes: string[]
  last_used_at: string | null
  expires_at: string | null
  created_at: string
}

interface TenantUser {
  id: string
  email: string
  name: string
  role: string
  last_login_at: string | null
  created_at: string
}

async function apiFetch<T>(path: string, opts?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(path, { ...opts, signal: AbortSignal.timeout(5000) })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

function relTime(iso: string | null): string {
  if (!iso) return 'nunca'
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'ahora'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<TenantUser[]>([])
  const [keys, setKeys] = useState<ApiKey[]>([])
  const [tab, setTab] = useState<'users' | 'keys'>('users')
  const [loading, setLoading] = useState(true)
  const [newKeyName, setNewKeyName] = useState('')
  const [newKey, setNewKey] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    const [profile, keysRes] = await Promise.all([
      apiFetch<{ user: TenantUser }>('/api/tenants/me'),
      apiFetch<{ keys: ApiKey[] }>('/api/tenants/me/api-keys'),
    ])
    if (profile?.user) setUsers([profile.user])
    if (keysRes?.keys) setKeys(keysRes.keys)
    setLoading(false)
  }

  useEffect(() => { void load() }, [])

  const generateKey = async () => {
    if (!newKeyName.trim()) return
    const res = await apiFetch<{ apiKey: string; keyId: string }>('/api/tenants/me/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newKeyName }),
    })
    if (res?.apiKey) {
      setNewKey(res.apiKey)
      setNewKeyName('')
      void load()
    }
  }

  const revokeKey = async (keyId: string) => {
    await apiFetch(`/api/tenants/me/api-keys/${keyId}`, { method: 'DELETE' })
    void load()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Usuarios & API Keys</h1>
          <p className="text-sm text-slate-500 mt-0.5">Gestión de acceso al tenant</p>
        </div>
        <button onClick={() => void load()} className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors">
          <RefreshCw size={12} />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-700/50">
        {(['users', 'keys'] as const).map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`flex items-center gap-1.5 px-4 py-2 text-xs font-medium border-b-2 transition-colors ${
              tab === t ? 'border-blue-500 text-blue-400' : 'border-transparent text-slate-500 hover:text-slate-300'
            }`}
          >
            {t === 'users' ? <Users size={13} /> : <KeyRound size={13} />}
            {t === 'users' ? 'Usuarios' : 'API Keys'}
          </button>
        ))}
      </div>

      {loading && <div className="text-slate-500 text-sm text-center py-8">Cargando…</div>}

      {/* Users */}
      {!loading && tab === 'users' && (
        <div className="rounded-xl border border-slate-700/50 overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-700/50 bg-slate-800/60">
                {['Email', 'Nombre', 'Rol', 'Último acceso'].map(h => (
                  <th key={h} className="text-left text-slate-500 font-medium px-4 py-2.5">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id} className="border-b border-slate-700/20 hover:bg-slate-700/20">
                  <td className="px-4 py-2.5 text-slate-300">{u.email}</td>
                  <td className="px-4 py-2.5 text-slate-400">{u.name}</td>
                  <td className="px-4 py-2.5">
                    <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${u.role === 'admin' ? 'text-amber-400 bg-amber-500/10 border-amber-500/20' : 'text-slate-400 bg-slate-700/50 border-slate-600/20'}`}>
                      {u.role}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-500">{relTime(u.last_login_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* API Keys */}
      {!loading && tab === 'keys' && (
        <div className="space-y-3">
          {newKey && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
              <p className="text-xs text-amber-300 font-medium mb-1">⚠️ Copia esta clave ahora — no se mostrará de nuevo</p>
              <code className="text-xs font-mono text-amber-200 break-all">{newKey}</code>
              <button onClick={() => setNewKey(null)} className="mt-2 text-xs text-amber-500 hover:text-amber-300 block">Cerrar</button>
            </div>
          )}
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Nombre de la nueva clave…"
              value={newKeyName}
              onChange={e => setNewKeyName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && void generateKey()}
              className="flex-1 px-3 py-1.5 text-xs bg-slate-800 border border-slate-700 rounded-lg text-slate-300 placeholder-slate-600 focus:outline-none focus:border-slate-500"
            />
            <button
              onClick={() => void generateKey()}
              disabled={!newKeyName.trim()}
              className="flex items-center gap-1.5 text-xs px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg transition-colors"
            >
              <Plus size={12} />
              Generar
            </button>
          </div>
          <div className="rounded-xl border border-slate-700/50 overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-700/50 bg-slate-800/60">
                  {['Nombre', 'Prefijo', 'Scopes', 'Último uso', ''].map(h => (
                    <th key={h} className="text-left text-slate-500 font-medium px-4 py-2.5">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {keys.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">Sin claves activas</td></tr>
                ) : keys.map(k => (
                  <tr key={k.id} className="border-b border-slate-700/20 hover:bg-slate-700/20">
                    <td className="px-4 py-2.5 text-slate-300">{k.name}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-400">{k.key_prefix}…</td>
                    <td className="px-4 py-2.5 text-slate-500">{(k.scopes ?? []).join(', ')}</td>
                    <td className="px-4 py-2.5 text-slate-500">{relTime(k.last_used_at)}</td>
                    <td className="px-4 py-2.5">
                      <button
                        onClick={() => void revokeKey(k.id)}
                        className="text-red-500 hover:text-red-400 transition-colors"
                        title="Revocar clave"
                      >
                        <Trash2 size={12} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
