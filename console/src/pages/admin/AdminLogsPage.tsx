import { useState } from 'react'
import { usePlatformLogs } from '../../hooks/useAdmin'
import type { LogFilters } from '../../hooks/useAdmin'
import { Search, RefreshCw, ChevronDown, ChevronRight } from 'lucide-react'

function timeAgo(iso: string): string {
  const d = new Date(iso)
  const diff = Date.now() - d.getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return d.toLocaleTimeString()
  if (m < 60) return `${m}m`
  if (m < 1440) return `${Math.floor(m / 60)}h`
  return d.toLocaleDateString()
}

function EventBadge({ type }: { type: string }) {
  const t = type.toLowerCase()
  const cls = t.includes('error') || t.includes('fail')
    ? 'text-red-400 bg-red-500/10 border-red-500/20'
    : t.includes('warn')
      ? 'text-amber-400 bg-amber-500/10 border-amber-500/20'
      : t.includes('alert')
        ? 'text-orange-400 bg-orange-500/10 border-orange-500/20'
        : 'text-blue-400 bg-blue-500/10 border-blue-500/20'
  return (
    <span className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded border ${cls}`}>{type}</span>
  )
}

function LogRow({ log }: { log: import('../../hooks/useAdmin').LogEntry }) {
  const [open, setOpen] = useState(false)
  const hasDetails = log.details && Object.keys(log.details).length > 0

  return (
    <>
      <tr
        className="border-b border-slate-700/20 hover:bg-slate-700/20 transition-colors cursor-pointer"
        onClick={() => hasDetails && setOpen(o => !o)}
      >
        <td className="px-4 py-2 text-slate-500 text-[10px] whitespace-nowrap">{timeAgo(log.created_at)}</td>
        <td className="px-4 py-2"><EventBadge type={log.event_type} /></td>
        <td className="px-4 py-2 text-slate-400 text-xs">{log.entity_type ?? '—'}</td>
        <td className="px-4 py-2 font-mono text-slate-300 text-xs truncate max-w-[160px]" title={log.entity_id ?? ''}>
          {log.entity_id ?? '—'}
        </td>
        <td className="px-4 py-2 text-slate-500 text-xs">{log.actor ?? '—'}</td>
        <td className="px-4 py-2 text-slate-600">
          {hasDetails ? (open ? <ChevronDown size={12} /> : <ChevronRight size={12} />) : null}
        </td>
      </tr>
      {open && hasDetails && (
        <tr className="border-b border-slate-700/20 bg-slate-900/40">
          <td colSpan={6} className="px-4 py-3">
            <pre className="text-[10px] text-slate-400 font-mono whitespace-pre-wrap break-all max-h-40 overflow-y-auto">
              {JSON.stringify(log.details, null, 2)}
            </pre>
          </td>
        </tr>
      )}
    </>
  )
}

export default function AdminLogsPage() {
  const [search, setSearch] = useState('')
  const [level, setLevel] = useState('')
  const [applied, setApplied] = useState<LogFilters>({ limit: 100 })
  const { logs, loading, refresh } = usePlatformLogs(applied)

  const applyFilters = () => {
    setApplied({ search: search || undefined, level: level || undefined, limit: 100 })
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Audit Logs</h1>
          <p className="text-sm text-slate-500 mt-0.5">Registro de eventos del sistema (últimos 100)</p>
        </div>
        <button
          onClick={() => void refresh()}
          className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors"
        >
          <RefreshCw size={12} />
          Refrescar
        </button>
      </div>

      {/* Filters */}
      <div className="flex gap-2">
        <div className="relative flex-1 max-w-xs">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            placeholder="Buscar en logs…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && applyFilters()}
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-800 border border-slate-700 rounded-lg text-slate-300 placeholder-slate-600 focus:outline-none focus:border-slate-500"
          />
        </div>
        <select
          value={level}
          onChange={e => setLevel(e.target.value)}
          className="text-xs bg-slate-800 border border-slate-700 rounded-lg text-slate-300 px-3 py-1.5 focus:outline-none focus:border-slate-500"
        >
          <option value="">Todos los tipos</option>
          <option value="error">Error</option>
          <option value="warn">Warning</option>
          <option value="alert">Alert</option>
          <option value="connector">Connector</option>
          <option value="auth">Auth</option>
        </select>
        <button
          onClick={applyFilters}
          className="text-xs px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors"
        >
          Filtrar
        </button>
      </div>

      {loading ? (
        <div className="text-slate-500 text-sm text-center py-8">Cargando logs…</div>
      ) : logs.length === 0 ? (
        <div className="text-slate-500 text-sm text-center py-8">Sin registros</div>
      ) : (
        <div className="rounded-xl border border-slate-700/50 overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-700/50 bg-slate-800/60">
                {['Tiempo', 'Tipo', 'Entidad', 'ID', 'Actor', ''].map((h, i) => (
                  <th key={i} className="text-left text-slate-500 font-medium px-4 py-2.5">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {logs.map(log => <LogRow key={log.id} log={log} />)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
