import { ExternalLink, BarChart2 } from 'lucide-react'

const GRAFANA_URL = (typeof window !== 'undefined' && (window as { __ENV__?: { VITE_GRAFANA_URL?: string } }).__ENV__?.VITE_GRAFANA_URL)
  ?? import.meta.env.VITE_GRAFANA_URL
  ?? 'http://localhost:3001'

export default function AdminGrafanaPage() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Grafana</h1>
          <p className="text-sm text-slate-500 mt-0.5">Dashboards de observabilidad embebidos</p>
        </div>
        <a
          href={GRAFANA_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors"
        >
          <ExternalLink size={12} />
          Abrir en nueva pestaña
        </a>
      </div>

      <div className="rounded-xl border border-slate-700/50 bg-slate-800/40 overflow-hidden" style={{ height: '75vh' }}>
        <iframe
          src={GRAFANA_URL}
          className="w-full h-full border-0"
          title="Grafana Dashboard"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
        />
      </div>

      {/* Fallback notice */}
      <div className="flex items-start gap-2 text-xs text-slate-500 bg-slate-800/40 rounded-lg p-3 border border-slate-700/40">
        <BarChart2 size={14} className="text-slate-400 shrink-0 mt-0.5" />
        <span>
          Si Grafana no carga, verifica que la instancia esté corriendo en{' '}
          <code className="text-slate-300 bg-slate-700 px-1 rounded">{GRAFANA_URL}</code>.
          Configura <code className="text-slate-300 bg-slate-700 px-1 rounded">VITE_GRAFANA_URL</code> para apuntar a tu instancia.
        </span>
      </div>
    </div>
  )
}
