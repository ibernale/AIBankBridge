import { useState } from 'react';
import { UserPlus, AlertCircle, CheckCircle, Copy } from 'lucide-react';

interface SignupProps {
  onSignup: (name: string, email: string, password: string) => Promise<{ apiKey: string }>;
  onSwitchToLogin: () => void;
}

export default function Signup({ onSignup, onSwitchToLogin }: SignupProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [apiKey, setApiKey] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) { setError('Password must be at least 8 characters'); return; }
    setLoading(true);
    try {
      const result = await onSignup(name, email, password);
      setApiKey(result.apiKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signup failed');
    } finally {
      setLoading(false);
    }
  };

  const copyKey = () => {
    navigator.clipboard.writeText(apiKey);
  };

  if (apiKey) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center px-4">
        <div className="w-full max-w-md text-center">
          <CheckCircle size={48} className="text-green-400 mx-auto mb-4" aria-hidden="true" />
          <h2 className="text-xl font-bold text-white mb-2">Account Created!</h2>
          <p className="text-slate-400 text-sm mb-6">Save your API key now — it will not be shown again.</p>
          <div className="bg-slate-800 border border-slate-700 rounded-lg p-4 mb-6">
            <label className="block text-xs text-slate-500 mb-2">Your API Key</label>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-green-400 text-xs font-mono break-all">{apiKey}</code>
              <button onClick={copyKey} className="p-1.5 hover:bg-slate-700 rounded" aria-label="Copy API key">
                <Copy size={14} className="text-slate-400" aria-hidden="true" />
              </button>
            </div>
          </div>
          <button
            onClick={onSwitchToLogin}
            className="bg-blue-600 hover:bg-blue-700 text-white rounded-lg px-6 py-2 text-sm font-medium"
          >
            Continue to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="w-12 h-12 rounded-xl bg-blue-600 flex items-center justify-center font-bold text-lg mx-auto mb-3">BB</div>
          <h1 className="text-2xl font-bold text-white">Create Account</h1>
          <p className="text-slate-400 text-sm mt-1">Start connecting to banking APIs</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" aria-label="Signup form">
          {error && (
            <div className="flex items-center gap-2 text-red-400 text-sm bg-red-400/10 px-3 py-2 rounded-lg" role="alert">
              <AlertCircle size={14} aria-hidden="true" />
              {error}
            </div>
          )}

          <div>
            <label htmlFor="org-name" className="block text-sm text-slate-400 mb-1">Organization Name</label>
            <input
              id="org-name" type="text" required autoFocus
              value={name} onChange={e => setName(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Acme Corp"
            />
          </div>

          <div>
            <label htmlFor="signup-email" className="block text-sm text-slate-400 mb-1">Email</label>
            <input
              id="signup-email" type="email" required autoComplete="email"
              value={email} onChange={e => setEmail(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="you@company.com"
            />
          </div>

          <div>
            <label htmlFor="signup-password" className="block text-sm text-slate-400 mb-1">Password</label>
            <input
              id="signup-password" type="password" required autoComplete="new-password" minLength={8}
              value={password} onChange={e => setPassword(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Min 8 characters"
            />
          </div>

          <button
            type="submit" disabled={loading}
            className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-800 text-white rounded-lg py-2 text-sm font-medium flex items-center justify-center gap-2 transition-colors"
          >
            <UserPlus size={16} aria-hidden="true" />
            {loading ? 'Creating account...' : 'Create Account'}
          </button>
        </form>

        <p className="text-center text-sm text-slate-500 mt-6">
          Already have an account?{' '}
          <button onClick={onSwitchToLogin} className="text-blue-400 hover:text-blue-300">Sign in</button>
        </p>
      </div>
    </div>
  );
}
