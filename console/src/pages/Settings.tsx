import { useState, useEffect, useCallback } from 'react';
import { Key, Plus, Trash2, Copy, Shield, BarChart3 } from 'lucide-react';
import type { AuthUser } from '../hooks/useAuth';

interface SettingsProps {
  user: AuthUser | null;
  getAuthHeader: () => Record<string, string>;
}

interface ApiKeyInfo {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  last_used_at: string | null;
  created_at: string;
}

interface UsageInfo {
  banks: number;
  connectors: number;
  tasks: number;
  llm: { totalCalls: number; totalCostUsd: number };
}

export default function Settings({ user, getAuthHeader }: SettingsProps) {
  const [apiKeys, setApiKeys] = useState<ApiKeyInfo[]>([]);
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [newKeyName, setNewKeyName] = useState('');
  const [generatedKey, setGeneratedKey] = useState('');

  const fetchData = useCallback(async () => {
    try {
      const [keysRes, usageRes] = await Promise.all([
        fetch('/api/tenants/me/api-keys', { headers: getAuthHeader() }),
        fetch('/api/tenants/me/usage', { headers: getAuthHeader() }),
      ]);
      if (keysRes.ok) { const data = await keysRes.json(); setApiKeys(data.keys ?? []); }
      if (usageRes.ok) { const data = await usageRes.json(); setUsage(data); }
    } catch { /* offline */ }
  }, [getAuthHeader]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const generateKey = async () => {
    if (!newKeyName.trim()) return;
    const res = await fetch('/api/tenants/me/api-keys', {
      method: 'POST',
      headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newKeyName }),
    });
    if (res.ok) {
      const data = await res.json();
      setGeneratedKey(data.apiKey);
      setNewKeyName('');
      fetchData();
    }
  };

  const revokeKey = async (keyId: string) => {
    await fetch(`/api/tenants/me/api-keys/${keyId}`, { method: 'DELETE', headers: getAuthHeader() });
    fetchData();
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-lg font-semibold text-white flex items-center gap-2 mb-4">
          <Shield size={20} aria-hidden="true" />
          Account Settings
        </h2>
        {user && (
          <div className="bg-slate-800 rounded-lg border border-slate-700 p-4 space-y-2">
            <div className="flex justify-between">
              <span className="text-sm text-slate-400">Email</span>
              <span className="text-sm text-white">{user.email}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-sm text-slate-400">Role</span>
              <span className="text-sm text-white capitalize">{user.role}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-sm text-slate-400">Tenant ID</span>
              <span className="text-sm text-slate-300 font-mono text-xs">{user.tenantId}</span>
            </div>
          </div>
        )}
      </div>

      {/* Usage Section */}
      {usage && (
        <section aria-label="Usage statistics">
          <h3 className="text-md font-semibold text-white flex items-center gap-2 mb-3">
            <BarChart3 size={18} aria-hidden="true" />
            Usage
          </h3>
          <div className="grid grid-cols-4 gap-3">
            {[
              { label: 'Banks', value: usage.banks, color: 'text-blue-400' },
              { label: 'Connectors', value: usage.connectors, color: 'text-green-400' },
              { label: 'Tasks', value: usage.tasks, color: 'text-purple-400' },
              { label: 'LLM Calls', value: usage.llm?.totalCalls ?? 0, color: 'text-yellow-400' },
            ].map(s => (
              <div key={s.label} className="bg-slate-800 rounded-lg border border-slate-700 p-3 text-center">
                <div className={`text-xl font-bold ${s.color}`}>{s.value}</div>
                <div className="text-xs text-slate-500">{s.label}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* API Keys Section */}
      <section aria-label="API key management">
        <h3 className="text-md font-semibold text-white flex items-center gap-2 mb-3">
          <Key size={18} aria-hidden="true" />
          API Keys
        </h3>

        {generatedKey && (
          <div className="bg-green-900/20 border border-green-700 rounded-lg p-3 mb-4" role="alert">
            <p className="text-xs text-green-400 mb-2">New API key generated — save it now!</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-green-300 text-xs font-mono break-all">{generatedKey}</code>
              <button onClick={() => navigator.clipboard.writeText(generatedKey)} className="p-1 hover:bg-green-800 rounded" aria-label="Copy API key">
                <Copy size={12} className="text-green-400" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <div className="flex gap-2 mb-4">
          <input
            value={newKeyName} onChange={e => setNewKeyName(e.target.value)}
            placeholder="Key name (e.g. Production)" onKeyDown={e => e.key === 'Enter' && generateKey()}
            className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            aria-label="New API key name"
          />
          <button onClick={generateKey} className="bg-blue-600 hover:bg-blue-700 text-white rounded-lg px-3 py-1.5 text-sm flex items-center gap-1" aria-label="Generate new API key">
            <Plus size={14} aria-hidden="true" /> Generate
          </button>
        </div>

        <div className="space-y-2">
          {apiKeys.map(key => (
            <div key={key.id} className="bg-slate-800 rounded-lg border border-slate-700 p-3 flex items-center justify-between">
              <div>
                <div className="text-sm text-white">{key.name}</div>
                <div className="text-xs text-slate-500 font-mono">{key.key_prefix}...****</div>
                <div className="text-xs text-slate-600 mt-0.5">
                  Created {new Date(key.created_at).toLocaleDateString()}
                  {key.last_used_at ? ` \u00b7 Last used ${new Date(key.last_used_at).toLocaleDateString()}` : ' \u00b7 Never used'}
                </div>
              </div>
              <button onClick={() => revokeKey(key.id)} className="p-1.5 hover:bg-red-900/30 rounded text-red-400" aria-label={`Revoke key ${key.name}`}>
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
          {apiKeys.length === 0 && <p className="text-sm text-slate-500 text-center py-4">No API keys</p>}
        </div>
      </section>
    </div>
  );
}
