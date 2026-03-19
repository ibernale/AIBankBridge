import { usePlatformMetrics } from '../../hooks/useAdmin'
import { RefreshCw, Server, Cpu, Activity } from 'lucide-react'

function fmt(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024).toFixed(0)} KB`
}

function fmtUptime(sec: number): string {
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  if (d > 0) return `${d}d ${h}h ${m}m`
  if (h > 0) return `${h}h ${m}m ${s}s`
  return `${m}m ${s}s`
}

export default function AdminMetricsPage() {
  const { data, loading, refresh } = usePlatformMetrics(15000)

  if (loading) return <div className="text-slate-500 text-sm py-8 text-center">Cargando métricas…</div>
  if (!data) return <div className="text-red-400 text-sm py-8 text-center">No se pudo conectar con el runtime</div>

  const heapPct = Math.round((data.memory.heapUsed / data.memory.heapTotal) * 100)
  const rssPct = Math.round((data.memory.rss / (512 * 1024 * 1024)) * 100) // vs 512 MB baseline

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Métricas de Plataforma</h1>
          <p className="text-sm text-slate-500 mt-0.5">Actualiza cada 15 segundos</p>
        </div>
        <button
          onClick={() => void refresh()}
          className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors"
        >
          <RefreshCw size={12} />
          Refrescar
        </button>
      </div>

      <div className="grid grid-cols-2 gap-4">
        {/* Uptime */}
        <div className="rounded-xl border border-slate-700/50 bg-slate-800/40 p-5">
          <div className="flex items-center gap-2 mb-3">
            <Activity size={15} className="text-blue-400" />
            <span className="text-sm font-medium text-slate-300">Runtime</span>
          </div>
          <div className="space-y-2 text-sm">
            <Row label="Uptime" value={fmtUptime(data.uptime)} />
            <Row label="Node.js" value={data.nodeVersion} />
            <Row label="PID" value={String(data.pid)} />
          </div>
        </div>

        {/* Throughput */}
        <div className="rounded-xl border border-slate-700/50 bg-slate-800/40 p-5">
          <div className="flex items-center gap-2 mb-3">
            <Cpu size={15} className="text-emerald-400" />
            <span className="text-sm font-medium text-slate-300">Throughput (última hora)</span>
          </div>
          <div className="space-y-2 text-sm">
            <Row label="Requests" value={String(data.throughput.requestsLastHour)} />
            <Row label="Éxitos" value={String(data.throughput.successLastHour)} highlight="emerald" />
            <Row label="Errores" value={String(data.throughput.errorsLastHour)} highlight="red" />
            <Row label="Tasa de éxito" value={`${data.throughput.successRate}%`} highlight={data.throughput.successRate >= 99 ? 'emerald' : data.throughput.successRate >= 95 ? 'amber' : 'red'} />
          </div>
        </div>
      </div>

      {/* Memory */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-800/40 p-5">
        <div className="flex items-center gap-2 mb-4">
          <Server size={15} className="text-violet-400" />
          <span className="text-sm font-medium text-slate-300">Memoria</span>
        </div>
        <div className="space-y-4">
          <MemBar label="Heap usado" value={data.memory.heapUsed} max={data.memory.heapTotal} pct={heapPct} color="blue" />
          <MemBar label="Heap total" value={data.memory.heapTotal} max={data.memory.heapTotal} pct={100} color="slate" />
          <MemBar label="RSS (proceso)" value={data.memory.rss} max={512 * 1024 * 1024} pct={Math.min(rssPct, 100)} color="violet" />
          <MemBar label="External" value={data.memory.external} max={data.memory.rss} pct={Math.min(Math.round((data.memory.external / data.memory.rss) * 100), 100)} color="amber" />
        </div>
      </div>
    </div>
  )
}

function Row({ label, value, highlight }: { label: string; value: string; highlight?: 'emerald' | 'red' | 'amber' }) {
  const cls = highlight === 'emerald' ? 'text-emerald-400' : highlight === 'red' ? 'text-red-400' : highlight === 'amber' ? 'text-amber-400' : 'text-slate-200'
  return (
    <div className="flex justify-between">
      <span className="text-slate-500">{label}</span>
      <span className={`font-medium ${cls}`}>{value}</span>
    </div>
  )
}

function MemBar({ label, value, pct, color }: { label: string; value: number; max: number; pct: number; color: string }) {
  const barColor = color === 'blue' ? 'bg-blue-500' : color === 'violet' ? 'bg-violet-500' : color === 'amber' ? 'bg-amber-500' : 'bg-slate-500'
  return (
    <div>
      <div className="flex justify-between text-xs mb-1">
        <span className="text-slate-400">{label}</span>
        <span className="text-slate-300 font-medium">{fmt(value)} <span className="text-slate-600">({pct}%)</span></span>
      </div>
      <div className="h-1.5 bg-slate-700 rounded-full overflow-hidden">
        <div className={`h-full ${barColor} rounded-full transition-all duration-500`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
