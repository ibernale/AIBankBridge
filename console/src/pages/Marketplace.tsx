import { useState, useEffect, useCallback } from 'react';
import { Search, Filter, ShoppingBag, CheckCircle } from 'lucide-react';
import ConnectorCard from '../components/ConnectorCard';

interface MarketplaceConnector {
  id: string;
  name: string;
  description: string;
  category: string;
  bankCoverage: string[];
  downloads: number;
  ratingAvg: number;
  ratingCount: number;
  tags: string[];
  version: string;
  readme: string;
}

interface MarketplaceProps {
  getAuthHeader: () => Record<string, string>;
}

const CATEGORIES = ['all', 'accounts', 'payments', 'cards', 'loans', 'customer'];

export default function Marketplace({ getAuthHeader }: MarketplaceProps) {
  const [connectors, setConnectors] = useState<MarketplaceConnector[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [sortBy, setSortBy] = useState<'rating' | 'downloads' | 'newest'>('rating');
  const [loading, setLoading] = useState(true);
  const [installed, setInstalled] = useState<Set<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const fetchConnectors = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (category !== 'all') params.set('category', category);
      if (search) params.set('search', search);
      params.set('sort', sortBy);
      const res = await fetch(`/api/marketplace?${params}`, { headers: getAuthHeader() });
      if (res.ok) {
        const data = await res.json();
        setConnectors(data.connectors ?? []);
        setTotal(data.total ?? 0);
      }
    } catch { /* offline */ }
    setLoading(false);
  }, [category, search, sortBy, getAuthHeader]);

  useEffect(() => { fetchConnectors(); }, [fetchConnectors]);

  const handleInstall = async (connectorId: string) => {
    try {
      const res = await fetch(`/api/marketplace/${connectorId}/install`, {
        method: 'POST', headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
      });
      if (res.ok) {
        setInstalled(prev => new Set([...prev, connectorId]));
      }
    } catch { /* error */ }
  };

  const selected = connectors.find(c => c.id === selectedId);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <ShoppingBag size={20} aria-hidden="true" />
            Connector Marketplace
          </h2>
          <p className="text-sm text-slate-400 mt-1">{total} pre-built connectors available</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <input
            value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search connectors..."
            className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-9 pr-3 py-1.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            aria-label="Search connectors"
          />
        </div>

        <div className="flex gap-1" role="group" aria-label="Filter by category">
          {CATEGORIES.map(cat => (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`text-xs px-2.5 py-1 rounded-lg capitalize ${category === cat ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}
              aria-pressed={category === cat}
            >
              {cat}
            </button>
          ))}
        </div>

        <select
          value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)}
          className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-300"
          aria-label="Sort connectors by"
        >
          <option value="rating">Top Rated</option>
          <option value="downloads">Most Installed</option>
          <option value="newest">Newest</option>
        </select>
      </div>

      {/* Detail panel */}
      {selected && (
        <div className="bg-slate-800 border border-slate-700 rounded-lg p-5" role="dialog" aria-label={`${selected.name} details`}>
          <div className="flex justify-between items-start mb-4">
            <div>
              <h3 className="text-lg font-semibold text-white">{selected.name}</h3>
              <p className="text-sm text-slate-400">{selected.description}</p>
              <div className="flex gap-2 mt-2">
                <span className="text-xs bg-slate-700 text-slate-300 px-2 py-0.5 rounded">v{selected.version}</span>
                <span className="text-xs text-slate-500">{selected.bankCoverage.length} banks supported</span>
              </div>
            </div>
            <button onClick={() => setSelectedId(null)} className="text-slate-500 hover:text-white text-sm" aria-label="Close details">Close</button>
          </div>
          {selected.readme && (
            <div className="bg-slate-900 rounded p-3 text-xs text-slate-400 whitespace-pre-wrap mb-4">{selected.readme}</div>
          )}
          <div className="flex gap-2">
            <span className="text-xs text-slate-500">Supported banks:</span>
            {selected.bankCoverage.map(b => (
              <span key={b} className="text-xs bg-slate-700 text-slate-300 px-1.5 py-0.5 rounded">{b}</span>
            ))}
          </div>
        </div>
      )}

      {/* Connector Grid */}
      {loading ? (
        <div className="text-center py-12 text-slate-500">Loading marketplace...</div>
      ) : connectors.length === 0 ? (
        <div className="text-center py-12">
          <Filter size={32} className="text-slate-600 mx-auto mb-3" aria-hidden="true" />
          <p className="text-slate-500">No connectors found</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {connectors.map(c => (
            installed.has(c.id) ? (
              <div key={c.id} className="bg-slate-800 border border-green-700 rounded-lg p-4 opacity-80">
                <div className="flex items-center gap-2 text-green-400 mb-2">
                  <CheckCircle size={16} aria-hidden="true" />
                  <span className="text-sm font-medium">{c.name}</span>
                </div>
                <p className="text-xs text-slate-500">Installed</p>
              </div>
            ) : (
              <ConnectorCard
                key={c.id} {...c}
                onInstall={handleInstall}
                onView={setSelectedId}
              />
            )
          ))}
        </div>
      )}
    </div>
  );
}
