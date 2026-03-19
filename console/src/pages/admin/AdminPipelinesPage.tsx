import { usePlatformPipelines } from '../../hooks/useAdmin'
import type { Pipeline } from '../../hooks/useAdmin'
import { RefreshCw, CheckCircle, XCircle, Clock, Loader2 } from 'lucide-react'

function StatusBadge({ status }: { status: Pipeline['status'] }) {
  const config = {
    completed: { icon: <CheckCircle size={12} />, cls: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20', label: 'OK' },
    failed: { icon: <XCircle size={12} />, cls: 'text-red-400 bg-red-500/10 border-red-500/20', label: 'Error' },
    running: { icon: <Loader2 size={12} className="animate-spin" />, cls: 'text-blue-400 bg-blue-500/10 border-blue-500/20', label: 'Running' },
    pending: { icon: <Clock size={12} />, cls: 'text-slate-400 bg-slate-700/50 border-slate-600/30', label: 'Pending' },
  }
  const { icon, cls, label } = config[status] ?? config.pending
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border ${cls}`}>
      {icon}{label}
    </span>
  )
}

function relTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'hace <1m'
  if (m < 60) return `hace ${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `hace ${h}h`
  return `hace ${Math.floor(h / 24)}d`
}

export default function AdminPipelinesPage() {
  const { pipelines, summary, loading, refresh } = usePlatformPipelines(50)

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Pipelines</h1>
          <p className="text-sm text-slate-500 mt-0.5">Ejecuciones de agentes y llamadas LLM (últimas 50)</p>
        </div>
        <button
          onClick={() => void refresh()}
          className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors"
        >
          <RefreshCw size={12} />
          Refrescar
        </button>
      </div>

      {/* Summary */}
      {summary && (
        <div className="grid grid-cols-4 gap-3">
          {[
            { label: 'Total (24h)', value: summary.total, color: 'text-slate-200' },
            { label: 'Activos', value: summary.running, color: 'text-blue-400' },
            { label: 'Completados', value: summary.success, color: 'text-emerald-400' },
            { label: 'Fallidos', value: summary.failed, color: 'text-red-400' },
          ].map(s => (
            <div key={s.label} className="rounded-lg border border-slate-700/50 bg-slate-800/40 px-4 py-3">
              <div className={`text-xl font-bold ${s.color}`}>{s.value}</div>
              <div className="text-xs text-slate-500 mt-0.5">{s.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* Table */}
      {loading ? (
        <div className="text-slate-500 text-sm text-center py-8">Cargando pipelines…</div>
      ) : pipelines.length === 0 ? (
        <div className="text-slate-500 text-sm text-center py-8">Sin ejecuciones recientes</div>
      ) : (
        <div className="rounded-xl border border-slate-700/50 overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-700/50 bg-slate-800/60">
                {['Agente', 'Estado', 'Iniciado', 'Duración', 'LLM calls', 'Coste'].map(h => (
                  <th key={h} className="text-left text-slate-500 font-medium px-4 py-2.5">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pipelines.map(p => (
                <tr key={p.id} className="border-b border-slate-700/20 hover:bg-slate-700/20 transition-colors">
                  <td className="px-4 py-2.5 font-mono text-slate-300 truncate max-w-[140px]" title={p.agent_id}>
                    {p.agent_id ?? '—'}
                  </td>
                  <td className="px-4 py-2.5"><StatusBadge status={p.status} /></td>
                  <td className="px-4 py-2.5 text-slate-500">{relTime(p.started_at)}</td>
                  <td className="px-4 py-2.5 text-slate-400">
                    {p.duration_sec != null ? `${p.duration_sec}s` : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-slate-400">{p.llm_calls}</td>
                  <td className="px-4 py-2.5 text-amber-400">
                    {p.cost_usd > 0 ? `$${Number(p.cost_usd).toFixed(5)}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
