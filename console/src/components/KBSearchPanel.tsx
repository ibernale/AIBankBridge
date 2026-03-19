import { useState } from 'react'
import { Search, Database, X } from 'lucide-react'

interface KBSearchResult {
  document: { title: string; content: string; sourceType: string; metadata: Record<string, unknown> }
  score: number
  matchType: string
}

interface KBSearchPanelProps {
  onClose?: () => void
}

export default function KBSearchPanel({ onClose }: KBSearchPanelProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<KBSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)

  const handleSearch = async () => {
    if (!query.trim()) return
    setSearching(true)
    setSearched(true)
    try {
      const res = await fetch(`/api/knowledge/search?q=${encodeURIComponent(query)}&topK=10`, {
        signal: AbortSignal.timeout(5000),
      })
      if (res.ok) {
        const data = await res.json()
        setResults(data.results ?? [])
      }
    } catch {
      setResults([])
    }
    setSearching(false)
  }

  return (
    <div className="bg-slate-800 rounded-lg border border-slate-700 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-medium flex items-center gap-2">
          <Database size={14} className="text-cyan-400" />
          Knowledge Base Search
        </h4>
        {onClose && (
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300">
            <X size={14} />
          </button>
        )}
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleSearch()}
          placeholder="Search endpoints across all banks..."
          className="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
        />
        <button
          onClick={handleSearch}
          disabled={searching || !query.trim()}
          className="flex items-center gap-1 px-3 py-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 rounded-lg text-sm text-white transition-colors"
        >
          <Search size={14} />
        </button>
      </div>

      {results.length > 0 && (
        <div className="space-y-1.5 max-h-60 overflow-y-auto">
          {results.map((r, i) => (
            <div key={i} className="bg-slate-700/30 rounded p-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-200 text-xs">{r.document.title}</span>
                <span className="text-[10px] text-cyan-400">{(r.score * 100).toFixed(0)}%</span>
              </div>
              <div className="flex gap-2 mt-1">
                <span className="text-[10px] text-slate-500">{(r.document.metadata['bankName'] as string) ?? ''}</span>
                <span className="text-[10px] text-slate-600">{r.document.sourceType}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {searched && results.length === 0 && !searching && (
        <p className="text-xs text-slate-500 text-center py-2">No results found. Try a different query.</p>
      )}
    </div>
  )
}
