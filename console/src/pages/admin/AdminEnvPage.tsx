import { useEnvVariables } from '../../hooks/useAdmin'
import { Sliders, Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'

export default function AdminEnvPage() {
  const { env, loading } = useEnvVariables()
  const [reveal, setReveal] = useState(false)
  const entries = Object.entries(env).sort(([a], [b]) => a.localeCompare(b))

  const categorize = (key: string): 'url' | 'flag' | 'system' | 'other' => {
    if (key.toLowerCase().includes('url') || key.toLowerCase().includes('endpoint')) return 'url'
    if (['NODE_ENV', 'LOG_LEVEL', 'PORT'].includes(key)) return 'system'
    if (key.startsWith('VITE_') || key.startsWith('OTEL_')) return 'flag'
    return 'other'
  }

  const tagColor = (cat: ReturnType<typeof categorize>) => ({
    url: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
    flag: 'text-violet-400 bg-violet-500/10 border-violet-500/20',
    system: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    other: 'text-slate-400 bg-slate-700/50 border-slate-600/20',
  }[cat])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Variables de Entorno</h1>
          <p className="text-sm text-slate-500 mt-0.5">Solo se muestran variables seguras (sin secrets)</p>
        </div>
        <button
          onClick={() => setReveal(r => !r)}
          className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors"
        >
          {reveal ? <EyeOff size={12} /> : <Eye size={12} />}
          {reveal ? 'Ocultar valores' : 'Mostrar valores'}
        </button>
      </div>

      {loading ? (
        <div className="text-slate-500 text-sm text-center py-8">Cargando variables…</div>
      ) : entries.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-16 text-slate-500">
          <Sliders size={32} className="text-slate-600" />
          <p className="text-sm">Sin variables de entorno disponibles</p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-700/50 overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-700/50 bg-slate-800/60">
                <th className="text-left text-slate-500 font-medium px-4 py-2.5 w-1/3">Variable</th>
                <th className="text-left text-slate-500 font-medium px-4 py-2.5 w-16">Tipo</th>
                <th className="text-left text-slate-500 font-medium px-4 py-2.5">Valor</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(([key, value]) => {
                const cat = categorize(key)
                return (
                  <tr key={key} className="border-b border-slate-700/20 hover:bg-slate-700/20 transition-colors">
                    <td className="px-4 py-2.5 font-mono text-slate-300">{key}</td>
                    <td className="px-4 py-2.5">
                      <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${tagColor(cat)}`}>
                        {cat}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-400">
                      {reveal ? value : '••••••••'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
