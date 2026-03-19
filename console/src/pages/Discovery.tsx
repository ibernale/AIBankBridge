import { useState, useCallback, useEffect } from 'react'
import { Plus, Search, Shield, Globe, CheckCircle, AlertCircle, Loader2, ChevronDown, ChevronRight, RefreshCw, Server, Cpu, Database } from 'lucide-react'
import type { BankInfo, EndpointInfo, EndpointParam } from '../types'
import { useTaskProgress, submitTask } from '../hooks/useTaskProgress'
import KBSearchPanel from '../components/KBSearchPanel'

interface ProgressEvent {
  bank: string
  phase: string
  message: string
  timestamp: string
}

const SECURITY_COLORS: Record<string, string> = {
  oauth2_client_credentials: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
  oauth2_password: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
  api_key: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  jwt_bearer: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  mtls: 'bg-red-500/20 text-red-300 border-red-500/30',
  basic: 'bg-gray-500/20 text-gray-300 border-gray-500/30',
  hmac_sha256: 'bg-green-500/20 text-green-300 border-green-500/30',
}

const METHOD_COLORS: Record<string, string> = {
  GET: 'bg-green-500/20 text-green-300',
  POST: 'bg-blue-500/20 text-blue-300',
  PUT: 'bg-amber-500/20 text-amber-300',
  PATCH: 'bg-orange-500/20 text-orange-300',
  DELETE: 'bg-red-500/20 text-red-300',
}

const CATEGORY_COLORS: Record<string, string> = {
  accounts: 'bg-cyan-500/20 text-cyan-300',
  payments: 'bg-emerald-500/20 text-emerald-300',
  cards: 'bg-violet-500/20 text-violet-300',
  loans: 'bg-amber-500/20 text-amber-300',
  customer: 'bg-pink-500/20 text-pink-300',
  other: 'bg-gray-500/20 text-gray-300',
}

const MOCK_BANKS: BankInfo[] = [
  { id: '1', name: 'NordicBank', url: 'http://localhost:3101', status: 'discovered', endpointCount: 17, securityType: 'oauth2_client_credentials', categories: ['accounts', 'payments', 'cards', 'loans', 'customer'],
    endpoints: [
      { method: 'POST', path: '/oauth/token', summary: 'Get access token', category: 'other', security: 'oauth2' },
      { method: 'GET', path: '/api/v1/accounts', summary: 'List all accounts', category: 'accounts', security: 'oauth2' },
      { method: 'GET', path: '/api/v1/accounts/{accountId}', summary: 'Get account details', category: 'accounts', security: 'oauth2' },
      { method: 'GET', path: '/api/v1/accounts/{accountId}/balance', summary: 'Get account balance', category: 'accounts', security: 'oauth2' },
      { method: 'POST', path: '/api/v1/payments', summary: 'Initiate a payment', category: 'payments', security: 'oauth2' },
      { method: 'GET', path: '/api/v1/payments/{paymentId}', summary: 'Get payment status', category: 'payments', security: 'oauth2' },
      { method: 'GET', path: '/api/v1/cards', summary: 'List cards', category: 'cards', security: 'oauth2' },
      { method: 'POST', path: '/api/v1/cards/{cardId}/block', summary: 'Block a card', category: 'cards', security: 'oauth2' },
    ]},
  { id: '2', name: 'MediterraneoBank', url: 'http://localhost:3102', status: 'discovered', endpointCount: 16, securityType: 'api_key', categories: ['accounts', 'payments', 'cards', 'loans', 'customer'],
    endpoints: [
      { method: 'GET', path: '/api/v1/accounts', summary: 'List accounts (cents)', category: 'accounts', security: 'api_key' },
      { method: 'POST', path: '/api/v1/payments', summary: 'Initiate payment (cents)', category: 'payments', security: 'api_key' },
      { method: 'GET', path: '/api/v1/cards', summary: 'List cards', category: 'cards', security: 'api_key' },
    ]},
  { id: '3', name: 'AtlanticFinance', url: 'http://localhost:3103', status: 'discovered', endpointCount: 18, securityType: 'jwt_bearer', categories: ['accounts', 'payments', 'cards', 'loans', 'customer'],
    endpoints: [
      { method: 'POST', path: '/auth/token', summary: 'Get JWT token', category: 'other', security: 'jwt' },
      { method: 'POST', path: '/api/v1/payments/initiate', summary: 'Initiate payment (step 1)', category: 'payments', security: 'jwt' },
      { method: 'POST', path: '/api/v1/payments/{id}/confirm', summary: 'Confirm payment (step 2)', category: 'payments', security: 'jwt' },
    ]},
  { id: '4', name: 'CentralEuroBank', url: 'http://localhost:3104', status: 'discovered', endpointCount: 17, securityType: 'oauth2_password', categories: ['accounts', 'payments', 'cards', 'loans', 'customer'],
    endpoints: [
      { method: 'POST', path: '/rpc/getAccounts', summary: 'Get accounts (XML/RPC)', category: 'accounts', security: 'oauth2' },
      { method: 'POST', path: '/rpc/initiatePayment', summary: 'Initiate payment (XML)', category: 'payments', security: 'oauth2' },
    ]},
  { id: '5', name: 'IslandTrust', url: 'http://localhost:3105', status: 'discovered', endpointCount: 12, securityType: 'mtls', categories: ['accounts', 'payments', 'cards', 'loans', 'customer'],
    endpoints: [
      { method: 'GET', path: '/api/v1/accounts', summary: 'List accounts (paginated only)', category: 'accounts', security: 'mtls' },
    ]},
  { id: '6', name: 'PacificLedger', url: 'http://localhost:3106', status: 'discovered', endpointCount: 1, securityType: 'api_key', categories: ['other'],
    endpoints: [
      { method: 'POST', path: '/graphql', summary: 'GraphQL endpoint', category: 'other', security: 'api_key' },
    ]},
  { id: '7', name: 'UrbanCredit', url: 'http://localhost:3107', status: 'discovered', endpointCount: 16, securityType: 'basic', categories: ['accounts', 'payments', 'cards', 'loans', 'customer'],
    endpoints: [
      { method: 'GET', path: '/api/v1/accounts', summary: 'List accounts (legacy)', category: 'accounts', security: 'basic' },
    ]},
  { id: '8', name: 'NeoBank360', url: 'http://localhost:3108', status: 'discovered', endpointCount: 20, securityType: 'oauth2_client_credentials', categories: ['accounts', 'payments', 'cards', 'loans', 'customer'],
    endpoints: [
      { method: 'GET', path: '/api/v2/accounts', summary: 'List accounts (modern)', category: 'accounts', security: 'oauth2' },
      { method: 'POST', path: '/api/v2/webhooks/register', summary: 'Register webhook', category: 'customer', security: 'oauth2' },
    ]},
  { id: '9', name: 'RegionalSavings', url: 'http://localhost:3109', status: 'discovered', endpointCount: 16, securityType: 'hmac_sha256', categories: ['accounts', 'payments', 'cards', 'loans', 'customer'],
    endpoints: [
      { method: 'GET', path: '/api/v1/accounts', summary: 'List accounts (HMAC)', category: 'accounts', security: 'hmac' },
    ]},
  { id: '10', name: 'TradersBank', url: 'http://localhost:3110', status: 'discovered', endpointCount: 18, securityType: 'api_key', categories: ['accounts', 'payments', 'cards', 'loans', 'customer'],
    endpoints: [
      { method: 'GET', path: '/api/v1/fx/rates', summary: 'Get FX rates', category: 'payments', security: 'api_key' },
      { method: 'POST', path: '/api/v1/fx/quote', summary: 'Get FX quote', category: 'payments', security: 'api_key' },
      { method: 'POST', path: '/api/v1/payments', summary: 'Initiate payment (FX required)', category: 'payments', security: 'api_key' },
    ]},
]

const MOCK_PROGRESS: ProgressEvent[] = [
  { bank: 'NordicBank', phase: 'complete', message: 'Discovery complete: 17 endpoints across 6 categories', timestamp: '18:38:51' },
  { bank: 'MediterraneoBank', phase: 'complete', message: 'Discovery complete: 16 endpoints, amounts in cents detected', timestamp: '18:38:52' },
  { bank: 'AtlanticFinance', phase: 'complete', message: 'Discovery complete: 18 endpoints, 2-step payment flow detected', timestamp: '18:38:53' },
  { bank: 'CentralEuroBank', phase: 'complete', message: 'Discovery complete: 17 RPC-style endpoints, XML bodies', timestamp: '18:38:54' },
  { bank: 'IslandTrust', phase: 'complete', message: 'Discovery complete: 12 endpoints, pagination-only responses', timestamp: '18:38:55' },
  { bank: 'PacificLedger', phase: 'complete', message: 'Discovery complete: GraphQL API with 13 queries, 4 mutations', timestamp: '18:38:56' },
  { bank: 'UrbanCredit', phase: 'complete', message: 'Discovery complete: 16 legacy endpoints, DD/MM/YYYY dates', timestamp: '18:38:57' },
  { bank: 'NeoBank360', phase: 'complete', message: 'Discovery complete: 20 v2 endpoints, webhook support', timestamp: '18:38:58' },
  { bank: 'RegionalSavings', phase: 'complete', message: 'Discovery complete: 16 endpoints, HMAC-SHA256 signed', timestamp: '18:38:59' },
  { bank: 'TradersBank', phase: 'complete', message: 'Discovery complete: 18 endpoints, FX pre-fetch required', timestamp: '18:39:00' },
]

interface DiscoveryProps {
  banks: BankInfo[]
  setBanks: React.Dispatch<React.SetStateAction<BankInfo[]>>
}

export default function Discovery({ banks, setBanks }: DiscoveryProps) {
  const [selectedBank, setSelectedBank] = useState<BankInfo | null>(null)
  const [expandedBank, setExpandedBank] = useState<string | null>(null)
  const [showAddForm, setShowAddForm] = useState(true)
  const [filterCategory, setFilterCategory] = useState<string>('all')
  const [expandedEndpoint, setExpandedEndpoint] = useState<number | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [newBankName, setNewBankName] = useState('')
  const [newBankUrl, setNewBankUrl] = useState('')
  const [discovering, setDiscovering] = useState(false)
  const [progressEvents, setProgressEvents] = useState<ProgressEvent[]>([])
  const [agentTaskId, setAgentTaskId] = useState<string | undefined>()
  const agentProgress = useTaskProgress(agentTaskId)

  const discoverBank = useCallback(async () => {
    if (!newBankName || !newBankUrl) return
    setDiscovering(true)
    const ts = () => new Date().toLocaleTimeString()

    // Clear old error events for this bank
    setProgressEvents(prev => prev.filter(e => !(e.bank === newBankName && e.phase === 'error')))

    // Auto-append /openapi.json if not present
    let specUrl = newBankUrl.trim()
    if (!specUrl.endsWith('/openapi.json') && !specUrl.endsWith('.json') && !specUrl.endsWith('.yaml')) {
      specUrl = specUrl.replace(/\/$/, '') + '/openapi.json'
    }

    setProgressEvents(prev => [...prev, {
      bank: newBankName, phase: 'discovering',
      message: `Fetching spec from ${specUrl}...`, timestamp: ts(),
    }])

    try {
      // Fetch OpenAPI spec directly from the bank (10s timeout)
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 10000)
      let res: Response
      try {
        res = await fetch(specUrl, { signal: controller.signal })
      } catch (e) {
        if ((e as Error).name === 'AbortError') throw new Error('Timeout: bank did not respond within 10 seconds')
        throw e
      } finally {
        clearTimeout(timeout)
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${specUrl}`)
      const spec = await res.json()

      setProgressEvents(prev => [...prev, {
        bank: newBankName, phase: 'discovering',
        message: 'Parsing API specification...', timestamp: ts(),
      }])

      // Parse endpoints from OpenAPI spec
      const paths = spec.paths ?? {}
      const endpoints: EndpointInfo[] = []
      const CATEGORY_KEYWORDS: Record<string, string[]> = {
        accounts: ['account', 'balance', 'deposit', 'savings'],
        payments: ['payment', 'transfer', 'transaction', 'fx', 'quote'],
        cards: ['card', 'block', 'unblock', 'freeze'],
        loans: ['loan', 'mortgage', 'repayment', 'installment', 'schedule'],
        customer: ['customer', 'profile', 'kyc', 'contact', 'webhook'],
      }

      for (const [path, methods] of Object.entries(paths)) {
        for (const [method, op] of Object.entries(methods as Record<string, Record<string, unknown>>)) {
          if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue
          const summary = (op.summary as string) ?? ''
          const tags = (op.tags as string[]) ?? []
          const combined = `${path} ${summary} ${tags.join(' ')}`.toLowerCase()
          let category = 'other'
          for (const [cat, kws] of Object.entries(CATEGORY_KEYWORDS)) {
            if (kws.some(kw => combined.includes(kw))) { category = cat; break }
          }
          // Extract parameters
          const rawParams = (op.parameters as Array<Record<string, unknown>>) ?? []
          const parameters: EndpointParam[] = rawParams.map((p: Record<string, unknown>) => ({
            name: (p.name as string) ?? '',
            in: (p.in as string) ?? 'query',
            required: (p.required as boolean) ?? false,
            type: ((p.schema as Record<string, unknown>)?.type as string) ?? 'string',
            description: (p.description as string) ?? '',
          }))

          // Extract request body schema
          let requestBody: Record<string, unknown> | null = null
          const rb = op.requestBody as Record<string, unknown> | undefined
          if (rb?.content) {
            const content = rb.content as Record<string, Record<string, unknown>>
            const jsonContent = content['application/json'] ?? content['application/xml'] ?? content['application/x-www-form-urlencoded']
            if (jsonContent?.schema) requestBody = jsonContent.schema as Record<string, unknown>
          }

          // Extract response schema
          let responseSchema: Record<string, unknown> | null = null
          const responses = op.responses as Record<string, Record<string, unknown>> | undefined
          if (responses) {
            const successResp = responses['200'] ?? responses['201'] ?? responses['202']
            if (successResp?.content) {
              const content = successResp.content as Record<string, Record<string, unknown>>
              const jsonContent = content['application/json'] ?? content['application/xml']
              if (jsonContent?.schema) responseSchema = jsonContent.schema as Record<string, unknown>
            }
          }

          endpoints.push({
            method: method.toUpperCase(),
            path,
            summary,
            description: (op.description as string) ?? '',
            category,
            security: 'detected',
            parameters,
            requestBody,
            responseSchema,
            tags,
          })
        }
      }

      // Detect security type from spec
      const secSchemes = spec.components?.securitySchemes ?? {}
      let securityType = 'unknown'
      for (const scheme of Object.values(secSchemes) as Array<Record<string, unknown>>) {
        if (scheme.type === 'oauth2') {
          const flows = scheme.flows as Record<string, unknown>
          if (flows?.clientCredentials) securityType = 'oauth2_client_credentials'
          else if (flows?.password) securityType = 'oauth2_password'
          else if (flows?.authorizationCode) securityType = 'oauth2_pkce'
        } else if (scheme.type === 'http') {
          securityType = scheme.scheme === 'bearer' ? 'jwt_bearer' : 'basic'
        } else if (scheme.type === 'apiKey') {
          securityType = 'api_key'
        } else if (scheme.type === 'mutualTLS') {
          securityType = 'mtls'
        }
      }

      const categories = [...new Set(endpoints.map(e => e.category))]
      const baseUrl = specUrl.replace(/\/openapi\.json$/, '')
      const bankId = crypto.randomUUID()

      const newBank: BankInfo = {
        id: bankId,
        name: newBankName,
        url: baseUrl,
        status: 'discovered',
        endpointCount: endpoints.length,
        securityType,
        categories,
        endpoints,
      }

      setBanks(prev => [...prev.filter(b => b.name !== newBankName), newBank])
      // Replace "discovering" events with final result
      setProgressEvents(prev => [...prev.filter(e => !(e.bank === newBankName && e.phase === 'discovering')), {
        bank: newBankName, phase: 'complete',
        message: `Discovery complete: ${endpoints.length} endpoints across ${categories.length} categories (${securityType})`,
        timestamp: ts(),
      }])
      setNewBankName('')
      setNewBankUrl('')
      setShowAddForm(false)

    } catch (err) {
      // Replace "discovering" events with error
      setProgressEvents(prev => [...prev.filter(e => !(e.bank === newBankName && e.phase === 'discovering')), {
        bank: newBankName, phase: 'error',
        message: `Failed: ${(err as Error).message}`, timestamp: ts(),
      }])
    } finally {
      setDiscovering(false)
    }
  }, [newBankName, newBankUrl])

  const totalEndpoints = banks.reduce((s, b) => s + b.endpointCount, 0)
  const allCategories = [...new Set(banks.flatMap(b => b.categories))]

  const filteredEndpoints = (selectedBank?.endpoints ?? []).filter(ep => {
    if (filterCategory !== 'all' && ep.category !== filterCategory) return false
    if (searchQuery && !ep.path.toLowerCase().includes(searchQuery.toLowerCase()) && !ep.summary.toLowerCase().includes(searchQuery.toLowerCase())) return false
    return true
  })

  return (
    <div className="space-y-6">
      {/* Stats bar */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: 'Banks Connected', value: banks.length, color: 'text-blue-400' },
          { label: 'Total Endpoints', value: totalEndpoints, color: 'text-green-400' },
          { label: 'Categories', value: allCategories.length, color: 'text-purple-400' },
          { label: 'Security Types', value: new Set(banks.map(b => b.securityType)).size, color: 'text-amber-400' },
        ].map(stat => (
          <div key={stat.label} className="bg-slate-800 rounded-lg p-4 border border-slate-700">
            <div className={`text-2xl font-bold ${stat.color}`}>{stat.value}</div>
            <div className="text-sm text-slate-400">{stat.label}</div>
          </div>
        ))}
      </div>

      <div className="flex gap-6">
        {/* Bank list (left) */}
        <div className="w-80 shrink-0 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Banks</h2>
            <button
              onClick={() => setShowAddForm(!showAddForm)}
              className="flex items-center gap-1 px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
            >
              <Plus size={14} /> Add Bank
            </button>
          </div>

          {showAddForm && (
            <div className="bg-slate-800 rounded-lg p-4 border border-slate-700 space-y-3">
              <input type="text" placeholder="Bank name" value={newBankName} onChange={e => setNewBankName(e.target.value)} className="w-full px-3 py-2 bg-slate-700 border border-slate-600 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
              <input type="text" placeholder="Bank URL (e.g. http://localhost:3101)" value={newBankUrl} onChange={e => setNewBankUrl(e.target.value)} className="w-full px-3 py-2 bg-slate-700 border border-slate-600 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
              <button onClick={discoverBank} disabled={discovering || !newBankName || !newBankUrl} className="w-full py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2">
                {discovering ? <><Loader2 size={14} className="animate-spin" /> Discovering...</> : 'Discover Endpoints'}
              </button>
              <button
                onClick={async () => {
                  if (!newBankName || !newBankUrl) return
                  const taskId = await submitTask('discover-bank', {
                    bankName: newBankName,
                    apiManagerUrl: newBankUrl.trim().replace(/\/$/, ''),
                  })
                  if (taskId) setAgentTaskId(taskId)
                }}
                disabled={discovering || !newBankName || !newBankUrl || agentProgress.status === 'active'}
                className="w-full py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2"
                title="Uses AI agent for enhanced discovery (requires runtime)"
              >
                <Cpu size={14} /> Discover via Agent
              </button>
              {agentTaskId && agentProgress.status !== 'pending' && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>{agentProgress.phase || 'Starting...'}</span>
                    <span>{agentProgress.progress}%</span>
                  </div>
                  <div className="w-full bg-slate-700 rounded-full h-1.5">
                    <div
                      className={`h-1.5 rounded-full transition-all ${
                        agentProgress.status === 'completed' ? 'bg-green-500' :
                        agentProgress.status === 'failed' ? 'bg-red-500' :
                        'bg-purple-500'
                      }`}
                      style={{ width: `${agentProgress.progress}%` }}
                    />
                  </div>
                  {agentProgress.message && (
                    <p className="text-xs text-slate-500">{agentProgress.message}</p>
                  )}
                </div>
              )}
            </div>
          )}

          {banks.map(bank => (
            <button
              key={bank.id}
              onClick={() => { setSelectedBank(bank); setExpandedBank(bank.id) }}
              className={`w-full text-left p-3 rounded-lg border transition-colors ${
                selectedBank?.id === bank.id
                  ? 'bg-slate-700 border-blue-500'
                  : 'bg-slate-800 border-slate-700 hover:border-slate-600'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-medium text-sm">{bank.name}</span>
                {bank.status === 'discovered' ? (
                  <CheckCircle size={14} className="text-green-400" />
                ) : bank.status === 'discovering' ? (
                  <Loader2 size={14} className="text-blue-400 animate-spin" />
                ) : (
                  <AlertCircle size={14} className="text-red-400" />
                )}
              </div>
              <div className="flex items-center gap-2 mt-1">
                <span className={`text-xs px-1.5 py-0.5 rounded border ${SECURITY_COLORS[bank.securityType] ?? 'bg-slate-600 text-slate-300'}`}>
                  <Shield size={10} className="inline mr-1" />
                  {bank.securityType.replace(/_/g, ' ')}
                </span>
                <span className="text-xs text-slate-400">{bank.endpointCount} endpoints</span>
              </div>
            </button>
          ))}

          {/* Knowledge Base Search (shown when banks exist) */}
          {banks.length > 0 && (
            <div className="mt-4">
              <KBSearchPanel />
            </div>
          )}
        </div>

        {/* Main content (right) */}
        <div className="flex-1 space-y-4">
          {selectedBank ? (
            <>
              {/* Bank header */}
              <div className="bg-slate-800 rounded-lg p-5 border border-slate-700">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-xl font-bold">{selectedBank.name}</h2>
                    <div className="flex items-center gap-2 mt-1 text-sm text-slate-400">
                      <Globe size={14} />
                      <span>{selectedBank.url}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-bold text-blue-400">{selectedBank.endpointCount}</div>
                    <div className="text-sm text-slate-400">endpoints</div>
                  </div>
                </div>
                <div className="flex gap-2 mt-3">
                  {selectedBank.categories.map(cat => (
                    <span key={cat} className={`text-xs px-2 py-1 rounded ${CATEGORY_COLORS[cat] ?? CATEGORY_COLORS['other']}`}>
                      {cat}
                    </span>
                  ))}
                </div>
              </div>

              {/* Filters */}
              <div className="flex items-center gap-3">
                <div className="relative flex-1">
                  <Search size={16} className="absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search endpoints..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="flex gap-1">
                  <button
                    onClick={() => setFilterCategory('all')}
                    className={`px-3 py-2 text-xs rounded-lg ${filterCategory === 'all' ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                  >
                    All
                  </button>
                  {selectedBank.categories.map(cat => (
                    <button
                      key={cat}
                      onClick={() => setFilterCategory(cat)}
                      className={`px-3 py-2 text-xs rounded-lg capitalize ${filterCategory === cat ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Endpoints list with expandable detail */}
              <div className="bg-slate-800 rounded-lg border border-slate-700 divide-y divide-slate-700/50">
                {filteredEndpoints.map((ep, i) => (
                  <div key={i}>
                    <button
                      onClick={() => setExpandedEndpoint(expandedEndpoint === i ? null : i)}
                      className="w-full text-left p-3 hover:bg-slate-700/30 flex items-center gap-3 transition-colors"
                    >
                      <span className={`px-2 py-0.5 rounded text-xs font-mono font-bold shrink-0 w-16 text-center ${METHOD_COLORS[ep.method] ?? ''}`}>
                        {ep.method}
                      </span>
                      <span className="font-mono text-xs text-slate-200 flex-1 truncate">{ep.path}</span>
                      <span className="text-sm text-slate-400 hidden lg:block truncate max-w-[200px]">{ep.summary}</span>
                      <span className={`text-xs px-2 py-0.5 rounded capitalize shrink-0 ${CATEGORY_COLORS[ep.category] ?? CATEGORY_COLORS['other']}`}>
                        {ep.category}
                      </span>
                      {expandedEndpoint === i ? <ChevronDown size={14} className="text-slate-500 shrink-0" /> : <ChevronRight size={14} className="text-slate-500 shrink-0" />}
                    </button>

                    {expandedEndpoint === i && (
                      <div className="px-4 pb-4 pt-1 bg-slate-750 border-t border-slate-700/30 space-y-3">
                        {/* Summary & description */}
                        <div>
                          <div className="text-sm font-medium text-slate-200">{ep.summary}</div>
                          {ep.description && <p className="text-xs text-slate-400 mt-1">{ep.description}</p>}
                          {ep.tags.length > 0 && (
                            <div className="flex gap-1 mt-2">
                              {ep.tags.map(tag => <span key={tag} className="text-xs bg-slate-700 text-slate-300 px-1.5 py-0.5 rounded">{tag}</span>)}
                            </div>
                          )}
                        </div>

                        {/* Parameters */}
                        {ep.parameters.length > 0 && (
                          <div>
                            <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Parameters</h4>
                            <div className="bg-slate-900/50 rounded border border-slate-700/50 overflow-hidden">
                              <table className="w-full text-xs">
                                <thead>
                                  <tr className="text-slate-500 border-b border-slate-700/50">
                                    <th className="text-left p-2 font-medium">Name</th>
                                    <th className="text-left p-2 font-medium">In</th>
                                    <th className="text-left p-2 font-medium">Type</th>
                                    <th className="text-left p-2 font-medium">Required</th>
                                    <th className="text-left p-2 font-medium">Description</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {ep.parameters.map((p, pi) => (
                                    <tr key={pi} className="border-b border-slate-700/30">
                                      <td className="p-2 font-mono text-blue-300">{p.name}</td>
                                      <td className="p-2"><span className="bg-slate-700 px-1.5 py-0.5 rounded">{p.in}</span></td>
                                      <td className="p-2 text-amber-300">{p.type}</td>
                                      <td className="p-2">{p.required ? <span className="text-red-400">required</span> : <span className="text-slate-500">optional</span>}</td>
                                      <td className="p-2 text-slate-400">{p.description}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}

                        {/* Request Body */}
                        {ep.requestBody && (
                          <div>
                            <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Request Body</h4>
                            <pre className="bg-slate-900/50 rounded border border-slate-700/50 p-3 text-xs text-slate-300 overflow-x-auto">
                              {JSON.stringify(ep.requestBody, null, 2)}
                            </pre>
                          </div>
                        )}

                        {/* Response Schema */}
                        {ep.responseSchema && (
                          <div>
                            <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Response Schema</h4>
                            <pre className="bg-slate-900/50 rounded border border-slate-700/50 p-3 text-xs text-slate-300 overflow-x-auto">
                              {JSON.stringify(ep.responseSchema, null, 2)}
                            </pre>
                          </div>
                        )}

                        {/* No detail available */}
                        {ep.parameters.length === 0 && !ep.requestBody && !ep.responseSchema && (
                          <p className="text-xs text-slate-500 italic">No additional API detail available for this endpoint.</p>
                        )}
                      </div>
                    )}
                  </div>
                ))}
                {filteredEndpoints.length === 0 && (
                  <div className="p-6 text-center text-sm text-slate-500">No endpoints match the current filter.</div>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-6">
              {banks.length > 0 && (
                <div className="bg-slate-800 rounded-lg border border-slate-700 p-4">
                  <h3 className="font-semibold mb-3">Banks Overview</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {banks.map(bank => (
                      <button key={bank.id} onClick={() => { setSelectedBank(bank); setExpandedEndpoint(null) }}
                        className="text-left p-3 rounded-lg bg-slate-700/50 hover:bg-slate-700 border border-slate-600/50 transition-colors">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-sm">{bank.name}</span>
                          <span className="text-xs text-blue-400">{bank.endpointCount} endpoints</span>
                        </div>
                        <div className="flex flex-wrap gap-1 mt-2">
                          {bank.categories.map(cat => (
                            <span key={cat} className={`text-xs px-1.5 py-0.5 rounded capitalize ${CATEGORY_COLORS[cat] ?? CATEGORY_COLORS['other']}`}>{cat}</span>
                          ))}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {banks.length === 0 && progressEvents.length === 0 ? (
                /* Empty state */
                <div className="flex flex-col items-center justify-center py-20 text-center">
                  <Server size={48} className="text-slate-600 mb-4" />
                  <h2 className="text-xl font-semibold mb-2">No banks discovered yet</h2>
                  <p className="text-sm text-slate-400 max-w-md mb-6">
                    Add your first bank by clicking "Add Bank" and entering the OpenAPI spec URL.
                    The discovery agent will automatically detect endpoints, security schemes, and categories.
                  </p>
                  <p className="text-xs text-slate-500">
                    Mock banks run on ports 3101-3110. Try: <code className="bg-slate-700 px-1.5 py-0.5 rounded text-slate-300">http://localhost:3101/openapi.json</code>
                  </p>
                </div>
              ) : (
                /* Discovery feed */
                <div className="space-y-3">
                  <h2 className="text-lg font-semibold">Discovery Feed</h2>
                  <div className="bg-slate-800 rounded-lg border border-slate-700 divide-y divide-slate-700">
                    {progressEvents.map((event, i) => (
                      <div key={i} className="p-3 flex items-start gap-3">
                        {event.phase === 'error' ? (
                          <AlertCircle size={16} className="text-red-400 mt-0.5 shrink-0" />
                        ) : event.phase === 'discovering' ? (
                          <Loader2 size={16} className="text-blue-400 mt-0.5 shrink-0 animate-spin" />
                        ) : (
                          <CheckCircle size={16} className="text-green-400 mt-0.5 shrink-0" />
                        )}
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm">{event.bank}</span>
                            <span className="text-xs text-slate-500">{event.timestamp}</span>
                          </div>
                          <p className="text-sm text-slate-400 mt-0.5">{event.message}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
