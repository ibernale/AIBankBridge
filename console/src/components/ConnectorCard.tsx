import { Star, Download, ArrowRight } from 'lucide-react';

interface ConnectorCardProps {
  id: string;
  name: string;
  description: string;
  category: string;
  bankCoverage: string[];
  downloads: number;
  ratingAvg: number;
  ratingCount: number;
  tags: string[];
  onInstall: (id: string) => void;
  onView: (id: string) => void;
}

const CATEGORY_COLORS: Record<string, string> = {
  accounts: 'bg-blue-500/20 text-blue-300',
  payments: 'bg-green-500/20 text-green-300',
  cards: 'bg-purple-500/20 text-purple-300',
  loans: 'bg-yellow-500/20 text-yellow-300',
  customer: 'bg-cyan-500/20 text-cyan-300',
  multi: 'bg-pink-500/20 text-pink-300',
};

export default function ConnectorCard({ id, name, description, category, bankCoverage, downloads, ratingAvg, ratingCount, tags, onInstall, onView }: ConnectorCardProps) {
  return (
    <div className="bg-slate-800 border border-slate-700 rounded-lg p-4 hover:border-slate-600 transition-colors" role="article" aria-label={`${name} connector`}>
      <div className="flex items-start justify-between mb-2">
        <div>
          <h3 className="text-sm font-semibold text-white">{name}</h3>
          <span className={`inline-block text-[10px] px-1.5 py-0.5 rounded mt-1 ${CATEGORY_COLORS[category] ?? 'bg-slate-700 text-slate-300'}`}>
            {category}
          </span>
        </div>
        <div className="flex items-center gap-1 text-yellow-400" aria-label={`Rating: ${ratingAvg.toFixed(1)} out of 5`}>
          <Star size={12} fill="currentColor" aria-hidden="true" />
          <span className="text-xs">{ratingAvg.toFixed(1)}</span>
          <span className="text-xs text-slate-500">({ratingCount})</span>
        </div>
      </div>

      <p className="text-xs text-slate-400 mb-3 line-clamp-2">{description}</p>

      <div className="flex flex-wrap gap-1 mb-3">
        {bankCoverage.slice(0, 3).map(bank => (
          <span key={bank} className="text-[10px] bg-slate-700 text-slate-400 px-1.5 py-0.5 rounded">{bank}</span>
        ))}
        {bankCoverage.length > 3 && (
          <span className="text-[10px] text-slate-500">+{bankCoverage.length - 3} more</span>
        )}
      </div>

      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-3">
          {tags.slice(0, 3).map(tag => (
            <span key={tag} className="text-[10px] text-slate-500">#{tag}</span>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between pt-2 border-t border-slate-700">
        <div className="flex items-center gap-1 text-slate-500">
          <Download size={10} aria-hidden="true" />
          <span className="text-[10px]">{downloads} installs</span>
        </div>
        <div className="flex gap-2">
          <button onClick={() => onView(id)} className="text-xs text-slate-400 hover:text-white" aria-label={`View details for ${name}`}>
            Details <ArrowRight size={10} className="inline" aria-hidden="true" />
          </button>
          <button onClick={() => onInstall(id)} className="text-xs bg-blue-600 hover:bg-blue-700 text-white px-2 py-0.5 rounded" aria-label={`Install ${name}`}>
            Install
          </button>
        </div>
      </div>
    </div>
  );
}
