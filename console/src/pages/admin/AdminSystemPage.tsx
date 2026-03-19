import { useSystemConfig } from '../../hooks/useAdmin'
import { Info, CheckCircle, XCircle, Database } from 'lucide-react'

function FeaturePill({ label, enabled }: { label: string; enabled: boolean }) {
  return (
    <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium ${
      enabled ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' : 'border-slate-700/50 bg-slate-800/40 text-slate-500'
    }`}>
      {enabled ? <CheckCircle size={12} /> : <XCircle size={12} />}
      {label}
    </div>
  )
}

function Row({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex justify-between py-2 border-b border-slate-700/30 last:border-0">
      <span className="text-xs text-slate-500">{label}</span>
      <span className="text-xs text-slate-300 font-medium font-mono">{value}</span>
    </div>
  )
}

function fmtUptime(sec: number): string {
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60)
  return d > 0 ? `${d}d ${h}h ${m}m` : h > 0 ? `${h}h ${m}m` : `${m}m ${sec % 60}s`
}

export default function AdminSystemPage() {
  const { data, loading } = useSystemConfig()

  if (loading) return <div className="text-slate-500 text-sm text-center py-8">Cargando información del sistema…</div>
  if (!data) return <div className="text-red-400 text-sm text-center py-8">No se pudo obtener información del sistema</div>

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-slate-100">Sistema</h1>
        <p className="text-sm text-slate-500 mt-0.5">Información del runtime, base de datos y features habilitadas</p>
      </div>

      {/* Features */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-800/40 p-5">
        <div className="flex items-center gap-2 mb-4">
          <Info size={15} className="text-blue-400" />
          <h2 className="text-sm font-semibold text-slate-200">Features</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <FeaturePill label="Redis" enabled={data.features.redis} />
          <FeaturePill label="OpenTelemetry" enabled={data.features.otel} />
          <FeaturePill label="JWT Auth" enabled={data.features.auth} />
          <FeaturePill label="Grafana" enabled={data.features.grafana} />
        </div>
      </div>

      {/* Runtime info */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-800/40 p-5">
        <h2 className="text-sm font-semibold text-slate-200 mb-3">Runtime</h2>
        <Row label="Versión app" value={`v${data.version}`} />
        <Row label="Node.js" value={data.nodeVersion} />
        <Row label="Plataforma" value={`${data.platform} / ${data.arch}`} />
        <Row label="Entorno" value={data.environment} />
        <Row label="Uptime" value={fmtUptime(data.uptime)} />
      </div>

      {/* Database */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-800/40 p-5">
        <div className="flex items-center gap-2 mb-4">
          <Database size={15} className="text-emerald-400" />
          <h2 className="text-sm font-semibold text-slate-200">Base de datos</h2>
          <span className="text-xs text-slate-500">{data.database.tableCount} tablas</span>
        </div>
        <div className="space-y-1">
          {data.database.migrations.map(m => (
            <div key={m.version} className="flex items-center gap-3 text-xs">
              <span className="text-slate-600 w-4 text-right">{m.version}</span>
              <span className="text-emerald-500">✓</span>
              <span className="text-slate-400 flex-1 font-mono">{m.name}</span>
              <span className="text-slate-600">
                {m.applied_at ? new Date(m.applied_at).toLocaleDateString() : ''}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
