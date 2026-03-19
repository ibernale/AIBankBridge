import { usePlatformMetrics, usePlatformPipelines, useAIEvaluation } from '../../hooks/useAdmin'
import { Activity, Server, Bot, DollarSign, CheckCircle, XCircle, Clock } from 'lucide-react'

function fmt(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`
  return `${(bytes / 1024).toFixed(0)} KB`
}

function fmtUptime(sec: number): string {
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (d > 0) return `${d}d ${h}h ${m}m`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m ${sec % 60}s`
}

export default function AdminDashboardPage() {
  const { data: metrics } = usePlatformMetrics()
  const { summary } = usePlatformPipelines(10)
  const { data: eval_ } = useAIEvaluation(7)

  const statCards = [
    {
      label: 'Uptime',
      value: metrics ? fmtUptime(metrics.uptime) : '—',
      sub: metrics ? `PID ${metrics.pid}` : '',
      icon: <Clock size={18} className="text-blue-400" />,
      color: 'border-blue-500/30 bg-blue-500/5',
    },
    {
      label: 'Heap usado',
      value: metrics ? fmt(metrics.memory.heapUsed) : '—',
      sub: metrics ? `de ${fmt(metrics.memory.heapTotal)}` : '',
      icon: <Server size={18} className="text-emerald-400" />,
      color: 'border-emerald-500/30 bg-emerald-500/5',
    },
    {
      label: 'Pipelines (24h)',
      value: summary ? String(summary.total) : '—',
      sub: summary ? `${summary.success} ok · ${summary.failed} err · ${summary.running} activos` : '',
      icon: <Activity size={18} className="text-violet-400" />,
      color: 'border-violet-500/30 bg-violet-500/5',
    },
    {
      label: 'Coste LLM (7d)',
      value: eval_ ? `$${Number(eval_.totals.cost).toFixed(4)}` : '—',
      sub: eval_ ? `${eval_.totals.calls} llamadas · ${eval_.totals.avg_latency}ms avg` : '',
      icon: <DollarSign size={18} className="text-amber-400" />,
      color: 'border-amber-500/30 bg-amber-500/5',
    },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-100">Dashboard Admin</h1>
        <p className="text-sm text-slate-500 mt-0.5">Resumen del estado de la plataforma en tiempo real</p>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {statCards.map(card => (
          <div key={card.label} className={`rounded-xl border p-4 ${card.color}`}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-slate-500 font-medium">{card.label}</span>
              {card.icon}
            </div>
            <div className="text-2xl font-bold text-slate-100">{card.value}</div>
            <div className="text-xs text-slate-500 mt-1">{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Throughput */}
      {metrics && (
        <div className="rounded-xl border border-slate-700/50 bg-slate-800/40 p-5">
          <div className="flex items-center gap-2 mb-4">
            <Activity size={16} className="text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-200">Throughput — última hora</h2>
          </div>
          <div className="flex gap-8">
            <div>
              <div className="text-2xl font-bold text-slate-100">{metrics.throughput.requestsLastHour}</div>
              <div className="text-xs text-slate-500">requests totales</div>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle size={14} className="text-emerald-400" />
              <div>
                <div className="text-lg font-semibold text-emerald-400">{metrics.throughput.successLastHour}</div>
                <div className="text-xs text-slate-500">éxitos</div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <XCircle size={14} className="text-red-400" />
              <div>
                <div className="text-lg font-semibold text-red-400">{metrics.throughput.errorsLastHour}</div>
                <div className="text-xs text-slate-500">errores</div>
              </div>
            </div>
            <div>
              <div className="text-lg font-semibold text-slate-100">{metrics.throughput.successRate}%</div>
              <div className="text-xs text-slate-500">tasa de éxito</div>
            </div>
          </div>
        </div>
      )}

      {/* Top models */}
      {eval_ && eval_.byModel.length > 0 && (
        <div className="rounded-xl border border-slate-700/50 bg-slate-800/40 p-5">
          <div className="flex items-center gap-2 mb-4">
            <Bot size={16} className="text-violet-400" />
            <h2 className="text-sm font-semibold text-slate-200">Top modelos LLM (7 días)</h2>
          </div>
          <div className="space-y-2">
            {eval_.byModel.slice(0, 5).map(m => (
              <div key={m.model} className="flex items-center gap-3">
                <div className="w-32 text-xs text-slate-400 truncate">{m.model}</div>
                <div className="flex-1 h-1.5 bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-violet-500 rounded-full"
                    style={{ width: `${Math.min(100, (m.calls / (eval_.totals.calls || 1)) * 100)}%` }}
                  />
                </div>
                <div className="text-xs text-slate-400 w-16 text-right">{m.calls} calls</div>
                <div className="text-xs text-amber-400 w-16 text-right">${Number(m.total_cost_usd).toFixed(4)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
