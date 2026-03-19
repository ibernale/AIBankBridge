import { useLLMCalls } from '../../hooks/useAdmin'
import { MessageSquare } from 'lucide-react'

export default function AdminCallsPage() {
  const { calls, loading } = useLLMCalls()

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-100">Llamadas LLM</h1>
        <p className="text-sm text-slate-500 mt-0.5">Historial de llamadas a modelos de lenguaje (últimas 50)</p>
      </div>

      {loading && <div className="text-slate-500 text-sm text-center py-8">Cargando llamadas…</div>}

      {!loading && calls.length === 0 && (
        <div className="flex flex-col items-center gap-3 py-16 text-slate-500">
          <MessageSquare size={32} className="text-slate-600" />
          <p className="text-sm">Sin llamadas LLM registradas todavía</p>
        </div>
      )}

      {!loading && calls.length > 0 && (
        <div className="rounded-xl border border-slate-700/50 overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-700/50 bg-slate-800/60">
                {['Tool', 'Bank', 'Requests', 'Éxitos', 'Errores', 'Latencia p95'].map(h => (
                  <th key={h} className="text-left text-slate-500 font-medium px-4 py-2.5">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {calls.map((c, i) => (
                <tr key={i} className="border-b border-slate-700/20 hover:bg-slate-700/20 transition-colors">
                  <td className="px-4 py-2.5 font-mono text-slate-300">{String(c['mcp_tool_id'] ?? '—')}</td>
                  <td className="px-4 py-2.5 text-slate-400">{String(c['bank_id'] ?? '—')}</td>
                  <td className="px-4 py-2.5 text-slate-400">{String(c['request_count'] ?? 0)}</td>
                  <td className="px-4 py-2.5 text-emerald-400">{String(c['success_count'] ?? 0)}</td>
                  <td className="px-4 py-2.5 text-red-400">{String(c['error_count'] ?? 0)}</td>
                  <td className="px-4 py-2.5 text-slate-400">
                    {c['latency_p95'] != null ? `${String(c['latency_p95'])}ms` : '—'}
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
