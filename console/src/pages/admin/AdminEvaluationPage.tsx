import { useState } from 'react'
import { useAIEvaluation } from '../../hooks/useAdmin'
import { Bot, DollarSign, Zap, RefreshCw } from 'lucide-react'

export default function AdminEvaluationPage() {
  const [days, setDays] = useState(7)
  const { data, loading, refresh } = useAIEvaluation(days)

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Evaluación LLM</h1>
          <p className="text-sm text-slate-500 mt-0.5">Coste, rendimiento y uso por modelo y agente</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={days}
            onChange={e => setDays(Number(e.target.value))}
            className="text-xs bg-slate-800 border border-slate-700 rounded-lg text-slate-300 px-3 py-1.5 focus:outline-none"
          >
            {[1, 7, 14, 30, 90].map(d => <option key={d} value={d}>Últimos {d}d</option>)}
          </select>
          <button
            onClick={() => void refresh()}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors"
          >
            <RefreshCw size={12} />
          </button>
        </div>
      </div>

      {loading && <div className="text-slate-500 text-sm text-center py-8">Cargando datos de evaluación…</div>}

      {!loading && data && (
        <>
          {/* Totals */}
          <div className="grid grid-cols-3 gap-3">
            {[
              { label: 'Llamadas totales', value: String(data.totals.calls), icon: <Zap size={16} className="text-blue-400" /> },
              { label: 'Coste total', value: `$${Number(data.totals.cost).toFixed(4)}`, icon: <DollarSign size={16} className="text-amber-400" /> },
              { label: 'Latencia promedio', value: `${data.totals.avg_latency ?? 0}ms`, icon: <Bot size={16} className="text-violet-400" /> },
            ].map(s => (
              <div key={s.label} className="rounded-xl border border-slate-700/50 bg-slate-800/40 p-4 flex items-center gap-3">
                {s.icon}
                <div>
                  <div className="text-lg font-bold text-slate-100">{s.value}</div>
                  <div className="text-xs text-slate-500">{s.label}</div>
                </div>
              </div>
            ))}
          </div>

          {/* By Model */}
          <div className="rounded-xl border border-slate-700/50 bg-slate-800/40 p-5">
            <h2 className="text-sm font-semibold text-slate-200 mb-4">Por modelo</h2>
            {data.byModel.length === 0 ? (
              <p className="text-slate-500 text-xs">Sin datos en este periodo</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-700/50">
                    {['Modelo', 'Llamadas', 'Tokens entrada', 'Tokens salida', 'Coste', 'Latencia avg'].map(h => (
                      <th key={h} className="text-left text-slate-500 font-medium pb-2 pr-4">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.byModel.map(m => (
                    <tr key={m.model} className="border-b border-slate-700/20">
                      <td className="py-2 pr-4 font-mono text-slate-300">{m.model}</td>
                      <td className="py-2 pr-4 text-slate-400">{m.calls.toLocaleString()}</td>
                      <td className="py-2 pr-4 text-slate-400">{m.input_tokens.toLocaleString()}</td>
                      <td className="py-2 pr-4 text-slate-400">{m.output_tokens.toLocaleString()}</td>
                      <td className="py-2 pr-4 text-amber-400 font-medium">${Number(m.total_cost_usd).toFixed(4)}</td>
                      <td className="py-2 pr-4 text-slate-400">{m.avg_latency_ms}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* By Agent */}
          <div className="rounded-xl border border-slate-700/50 bg-slate-800/40 p-5">
            <h2 className="text-sm font-semibold text-slate-200 mb-4">Por agente</h2>
            {data.byAgent.length === 0 ? (
              <p className="text-slate-500 text-xs">Sin datos en este periodo</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-700/50">
                    {['Agente', 'Llamadas', 'Coste total', 'Latencia avg'].map(h => (
                      <th key={h} className="text-left text-slate-500 font-medium pb-2 pr-4">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.byAgent.map(a => (
                    <tr key={a.agent_id} className="border-b border-slate-700/20">
                      <td className="py-2 pr-4 font-mono text-slate-300">{a.agent_id}</td>
                      <td className="py-2 pr-4 text-slate-400">{a.calls}</td>
                      <td className="py-2 pr-4 text-amber-400">${Number(a.total_cost_usd).toFixed(4)}</td>
                      <td className="py-2 pr-4 text-slate-400">{a.avg_latency_ms}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  )
}
