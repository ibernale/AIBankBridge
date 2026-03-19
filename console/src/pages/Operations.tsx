import { useState, useEffect, useMemo } from 'react'
import {
  Activity,
  ArrowUpRight,
  Brain,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  DollarSign,
  Filter,
  Globe,
  Pause,
  Play,
  Rocket,
  Save,
  Search,
  Server,
  Trash2,
} from 'lucide-react'
import type {
  BankInfo,
  DeployedConnector,
  DeploymentConfig,
  DeployStrategy,
  ConnectorStatus,
  Environment,
} from '../types'

// ── Types ──────────────────────────────────────────────────────────────────────

type EventKind = 'DISCOVERY' | 'DEPLOY' | 'PROMOTE'

interface AuditEvent {
  id: string
  timestamp: string
  type: EventKind
  entity: string
  details: string
}

// ── Props ──────────────────────────────────────────────────────────────────────

interface Props {
  connectors?: DeployedConnector[]
  banks?: BankInfo[]
  setConnectors?: React.Dispatch<React.SetStateAction<DeployedConnector[]>>
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function formatTimestamp(iso: string): string {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return 'N/A'
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

const statusStyles: Record<ConnectorStatus, { bg: string; text: string; dot: string; label: string }> = {
  active: { bg: 'bg-green-500/20', text: 'text-green-400', dot: 'bg-green-400', label: 'Active' },
  paused: { bg: 'bg-yellow-500/20', text: 'text-yellow-400', dot: 'bg-yellow-400', label: 'Paused' },
  testing: { bg: 'bg-blue-500/20', text: 'text-blue-400', dot: 'bg-blue-400', label: 'Testing' },
  canary: { bg: 'bg-amber-500/20', text: 'text-amber-400', dot: 'bg-amber-400', label: 'Canary' },
}

function StatusBadge({ status }: { status: ConnectorStatus }) {
  const s = statusStyles[status]
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${s.bg} ${s.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  )
}

const eventCfg: Record<EventKind, { icon: typeof Rocket; color: string; bg: string; label: string }> = {
  DEPLOY: { icon: Rocket, color: 'text-blue-400', bg: 'bg-blue-500/20', label: 'Deploy' },
  DISCOVERY: { icon: Search, color: 'text-emerald-400', bg: 'bg-emerald-500/20', label: 'Discovery' },
  PROMOTE: { icon: ArrowUpRight, color: 'text-purple-400', bg: 'bg-purple-500/20', label: 'Promote' },
}

const envConfig: Record<Environment, { label: string; color: string; ring: string }> = {
  dev: { label: 'Dev', color: 'bg-green-500', ring: 'ring-green-500/40' },
  preprod: { label: 'Pre-Prod', color: 'bg-yellow-500', ring: 'ring-yellow-500/40' },
  prod: { label: 'Prod', color: 'bg-red-500', ring: 'ring-red-500/40' },
}

const nextEnv: Record<string, Environment> = { dev: 'preprod', preprod: 'prod' }

const strategyOptions: { value: DeployStrategy; label: string; icon: string }[] = [
  { value: 'full', label: 'Full', icon: '🚀' },
  { value: 'canary', label: 'Canary', icon: '🐤' },
  { value: 'ab', label: 'A/B', icon: '🔀' },
  { value: 'blue-green', label: 'Blue-Green', icon: '🔵' },
]

// ── Traffic Visualization ──────────────────────────────────────────────────────

function TrafficBar({ config }: { config: DeploymentConfig }) {
  if (config.strategy === 'canary') {
    const cp = config.canaryPercent
    return (
      <div className="mt-2">
        <div className="mb-1 text-xs text-slate-400">Traffic Split</div>
        <div className="flex h-6 w-full overflow-hidden rounded">
          <div className="flex items-center justify-center bg-green-600 text-[10px] font-bold text-white" style={{ width: `${100 - cp}%` }}>
            {100 - cp}% stable
          </div>
          <div className="flex items-center justify-center bg-amber-500 text-[10px] font-bold text-white" style={{ width: `${cp}%` }}>
            {cp}% canary
          </div>
        </div>
      </div>
    )
  }
  if (config.strategy === 'ab') {
    const ap = config.abSplitPercent
    return (
      <div className="mt-2">
        <div className="mb-1 text-xs text-slate-400">Traffic Split</div>
        <div className="flex h-6 w-full overflow-hidden rounded">
          <div className="flex items-center justify-center bg-blue-600 text-[10px] font-bold text-white" style={{ width: `${ap}%` }}>
            {ap}% A
          </div>
          <div className="flex items-center justify-center bg-purple-600 text-[10px] font-bold text-white" style={{ width: `${100 - ap}%` }}>
            {100 - ap}% B
          </div>
        </div>
      </div>
    )
  }
  if (config.strategy === 'blue-green') {
    return (
      <div className="mt-2">
        <div className="mb-1 text-xs text-slate-400">Traffic Split</div>
        <div className="flex h-6 w-full overflow-hidden rounded">
          <div className="flex items-center justify-center bg-green-600 text-[10px] font-bold text-white" style={{ width: '50%' }}>
            Active
          </div>
          <div className="flex items-center justify-center bg-blue-600 text-[10px] font-bold text-white" style={{ width: '50%' }}>
            Standby
          </div>
        </div>
      </div>
    )
  }
  return null
}

// ── Deployment Config Panel ────────────────────────────────────────────────────

function DeployConfigPanel({
  connector,
  banks,
  onSave,
}: {
  connector: DeployedConnector
  banks: string[]
  onSave: (config: DeploymentConfig) => void
}) {
  const [cfg, setCfg] = useState<DeploymentConfig>({ ...connector.deploymentConfig })

  const update = (patch: Partial<DeploymentConfig>) => setCfg((prev) => ({ ...prev, ...patch }))

  return (
    <div className="border-t border-slate-700 bg-slate-850 px-5 py-4 space-y-4">
      {/* Strategy */}
      <div>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Deploy Strategy</div>
        <div className="flex gap-2">
          {strategyOptions.map((opt) => (
            <button
              key={opt.value}
              onClick={() => update({ strategy: opt.value })}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                cfg.strategy === opt.value
                  ? 'border-blue-500 bg-blue-500/20 text-blue-400'
                  : 'border-slate-700 text-slate-400 hover:bg-slate-700'
              }`}
            >
              <span>{opt.icon}</span>
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Canary slider */}
      {cfg.strategy === 'canary' && (
        <div>
          <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
            <span>Canary Traffic</span>
            <span className="font-mono text-amber-400">{cfg.canaryPercent}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={cfg.canaryPercent}
            onChange={(e) => update({ canaryPercent: Number(e.target.value) })}
            className="w-full accent-amber-500"
          />
        </div>
      )}

      {/* A/B slider */}
      {cfg.strategy === 'ab' && (
        <div>
          <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
            <span>A/B Split (Version A)</span>
            <span className="font-mono text-blue-400">{cfg.abSplitPercent}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={cfg.abSplitPercent}
            onChange={(e) => update({ abSplitPercent: Number(e.target.value) })}
            className="w-full accent-blue-500"
          />
        </div>
      )}

      {/* Rate Limit */}
      <div>
        <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Global Rate Limit</div>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={0}
            value={cfg.rateLimitPerMin}
            onChange={(e) => update({ rateLimitPerMin: Number(e.target.value) })}
            className="w-32 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
          />
          <span className="text-xs text-slate-500">req/min</span>
        </div>
      </div>

      {/* Per-bank rate limits */}
      {banks.length > 0 && (
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Per-Bank Rate Limits</div>
          <div className="grid grid-cols-2 gap-2">
            {banks.map((bank) => (
              <div key={bank} className="flex items-center gap-2">
                <span className="w-28 truncate text-xs text-slate-300">{bank}</span>
                <input
                  type="number"
                  min={0}
                  value={cfg.rateLimitPerBank[bank] ?? cfg.rateLimitPerMin}
                  onChange={(e) =>
                    setCfg((prev) => ({
                      ...prev,
                      rateLimitPerBank: { ...prev.rateLimitPerBank, [bank]: Number(e.target.value) },
                    }))
                  }
                  className="w-24 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white focus:border-blue-500 focus:outline-none"
                />
                <span className="text-[10px] text-slate-500">req/min</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Traffic visualization */}
      <TrafficBar config={cfg} />

      {/* Save */}
      <button
        onClick={() => onSave(cfg)}
        className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-500"
      >
        <Save className="h-4 w-4" />
        Save Config
      </button>
    </div>
  )
}

// ── Main Component ─────────────────────────────────────────────────────────────

export default function Operations({ connectors, banks, setConnectors }: Props) {
  const [activeEnv, setActiveEnv] = useState<Environment>('dev')
  const [auditFilter, setAuditFilter] = useState<EventKind | 'all'>('all')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const safeConnectors = connectors ?? []
  const safeBanks = banks ?? []

  const filteredConnectors = safeConnectors.filter((c) => c.environment === activeEnv)
  const activeCount = safeConnectors.filter((c) => c.status === 'active').length
  const totalEndpoints = useMemo(() => safeBanks.reduce((sum, b) => sum + b.endpointCount, 0), [safeBanks])

  // ── Mutations ──

  const updateConnector = (id: string, patch: Partial<DeployedConnector>) => {
    setConnectors?.((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  }

  const promoteConnector = (c: DeployedConnector) => {
    const target = nextEnv[c.environment]
    if (!target) return
    const promoted: DeployedConnector = {
      ...c,
      id: `${c.id}-${target}`,
      environment: target,
      status: 'testing',
      deployedAt: new Date().toISOString(),
    }
    setConnectors?.((prev) => [...prev, promoted])
  }

  const togglePause = (c: DeployedConnector) => {
    updateConnector(c.id, { status: c.status === 'paused' ? 'active' : 'paused' })
  }

  const deleteConnector = (c: DeployedConnector) => {
    if (!window.confirm(`Delete connector "${c.toolName}" (${c.environment})? This cannot be undone.`)) return
    setConnectors?.((prev) => prev.filter((x) => x.id !== c.id))
  }

  const saveConfig = (id: string, config: DeploymentConfig) => {
    updateConnector(id, { deploymentConfig: config })
    setExpandedId(null)
  }

  // ── Audit Events ──

  const auditEvents = useMemo<AuditEvent[]>(() => {
    const events: AuditEvent[] = []
    safeBanks.forEach((bank, i) => {
      events.push({
        id: `discovery-${i}`,
        timestamp: new Date().toISOString(),
        type: 'DISCOVERY',
        entity: bank.name,
        details: `Discovered ${bank.endpointCount} endpoints from ${bank.name} (${bank.securityType})`,
      })
    })
    safeConnectors.forEach((c, i) => {
      events.push({
        id: `deploy-${i}`,
        timestamp: c.deployedAt,
        type: 'DEPLOY',
        entity: `${c.toolName} v${c.version}`,
        details: `Deployed "${c.toolName}" to ${c.environment} covering ${c.banks.length} bank(s)`,
      })
      if (c.environment === 'preprod' || c.environment === 'prod') {
        events.push({
          id: `promote-${i}`,
          timestamp: c.deployedAt,
          type: 'PROMOTE',
          entity: `${c.toolName} v${c.version}`,
          details: `Promoted "${c.toolName}" to ${c.environment}`,
        })
      }
    })
    events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    return events
  }, [safeBanks, safeConnectors])

  const filteredAuditEvents = auditFilter === 'all' ? auditEvents : auditEvents.filter((e) => e.type === auditFilter)

  // ── Render ──

  return (
    <div className="min-h-screen bg-slate-900 p-6 text-white">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">Operations</h1>
        <p className="mt-1 text-sm text-slate-400">Connector lifecycle management, deployment config, and audit trail</p>
      </div>

      {/* Summary Stats */}
      <div className="mb-6 grid grid-cols-4 gap-4">
        {[
          { label: 'Connectors', value: safeConnectors.length, color: 'text-blue-400' },
          { label: 'Banks', value: safeBanks.length, color: 'text-emerald-400' },
          { label: 'Total Endpoints', value: totalEndpoints, color: 'text-purple-400' },
          { label: 'Active', value: activeCount, color: 'text-green-400' },
        ].map((stat) => (
          <div key={stat.label} className="rounded-lg border border-slate-700 bg-slate-800 p-4 text-center">
            <div className={`text-2xl font-bold ${stat.color}`}>{stat.value}</div>
            <div className="mt-1 text-xs text-slate-400">{stat.label}</div>
          </div>
        ))}
      </div>

      {/* Environment Switcher */}
      <div className="mb-6 flex items-center gap-3 rounded-lg border border-slate-700 bg-slate-800 p-3 shadow">
        <Globe className="h-5 w-5 text-slate-400" />
        <span className="text-sm font-medium text-slate-400">Environment:</span>
        <div className="flex gap-2">
          {(Object.keys(envConfig) as Environment[]).map((env) => {
            const cfg = envConfig[env]
            const isActive = activeEnv === env
            const count = safeConnectors.filter((c) => c.environment === env).length
            return (
              <button
                key={env}
                onClick={() => setActiveEnv(env)}
                className={`relative inline-flex items-center gap-2 rounded-md px-4 py-1.5 text-sm font-medium transition ${
                  isActive ? `${cfg.color}/20 ring-2 ${cfg.ring} text-white` : 'text-slate-400 hover:bg-slate-700 hover:text-slate-200'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${cfg.color} ${isActive ? 'animate-pulse' : 'opacity-40'}`} />
                {cfg.label}
                <span className="rounded-full bg-slate-700 px-1.5 py-0.5 text-[10px] text-slate-400">{count}</span>
              </button>
            )
          })}
        </div>
        <div className="ml-auto flex items-center gap-2 text-xs text-slate-500">
          <Server className="h-3.5 w-3.5" />
          <span>Region: us-east-1</span>
        </div>
      </div>

      {/* Connector Registry Table */}
      <div className="mb-6 rounded-lg border border-slate-700 bg-slate-800 shadow">
        <div className="flex items-center justify-between border-b border-slate-700 px-5 py-4">
          <h2 className="text-lg font-semibold">Connector Registry</h2>
          <span className="text-xs text-slate-500">
            {filteredConnectors.length} connector{filteredConnectors.length !== 1 ? 's' : ''} in {envConfig[activeEnv].label}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-700 text-xs uppercase tracking-wider text-slate-500">
                <th className="px-5 py-3 font-medium w-6" />
                <th className="px-5 py-3 font-medium">Tool Name</th>
                <th className="px-5 py-3 font-medium">Banks</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Version</th>
                <th className="px-5 py-3 font-medium">Environment</th>
                <th className="px-5 py-3 font-medium">Strategy</th>
                <th className="px-5 py-3 font-medium">Rate Limit</th>
                <th className="px-5 py-3 font-medium">Deployed At</th>
                <th className="px-5 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/50">
              {filteredConnectors.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-5 py-12 text-center text-sm text-slate-500">
                    {safeConnectors.length === 0
                      ? 'No connectors deployed yet. Go to Builder to create and deploy a connector.'
                      : `No connectors in ${envConfig[activeEnv].label}. Promote from a lower environment.`}
                  </td>
                </tr>
              ) : (
                filteredConnectors.map((c) => {
                  const isExpanded = expandedId === c.id
                  return (
                    <tr key={c.id} className="group">
                      <td colSpan={10} className="p-0">
                        <div
                          className="flex cursor-pointer items-center transition hover:bg-slate-700/30"
                          onClick={() => setExpandedId(isExpanded ? null : c.id)}
                        >
                          <div className="px-5 py-3 w-6">
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4 text-slate-500" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-slate-500" />
                            )}
                          </div>
                          <div className="px-5 py-3">
                            <code className="rounded bg-slate-700 px-2 py-0.5 text-xs font-mono text-blue-400">
                              {c.toolName}
                            </code>
                          </div>
                          <div className="px-5 py-3">
                            <div className="flex flex-wrap gap-1">
                              {c.banks.map((bank) => (
                                <span key={bank} className="rounded bg-slate-700 px-2 py-0.5 text-[11px] text-slate-300">
                                  {bank}
                                </span>
                              ))}
                            </div>
                          </div>
                          <div className="px-5 py-3">
                            <StatusBadge status={c.status} />
                          </div>
                          <div className="px-5 py-3 font-mono text-xs text-slate-400">v{c.version}</div>
                          <div className="px-5 py-3">
                            <span className={`inline-flex items-center gap-1 text-xs ${envConfig[c.environment].color.replace('bg-', 'text-').replace('-500', '-400')}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${envConfig[c.environment].color}`} />
                              {envConfig[c.environment].label}
                            </span>
                          </div>
                          <div className="px-5 py-3 text-xs text-slate-400 capitalize">{c.deploymentConfig.strategy}</div>
                          <div className="px-5 py-3 font-mono text-xs text-slate-400">{c.deploymentConfig.rateLimitPerMin}/min</div>
                          <div className="px-5 py-3 text-xs text-slate-400">
                            <div className="flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              {formatTimestamp(c.deployedAt)}
                            </div>
                          </div>
                          <div className="px-5 py-3">
                            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                              <button
                                title="Promote"
                                disabled={c.environment === 'prod'}
                                onClick={() => promoteConnector(c)}
                                className="rounded p-1.5 text-slate-500 transition hover:bg-slate-700 hover:text-green-400 disabled:opacity-30 disabled:cursor-not-allowed"
                              >
                                <ArrowUpRight className="h-4 w-4" />
                              </button>
                              <button
                                title={c.status === 'paused' ? 'Resume' : 'Pause'}
                                onClick={() => togglePause(c)}
                                className="rounded p-1.5 text-slate-500 transition hover:bg-slate-700 hover:text-yellow-400"
                              >
                                {c.status === 'paused' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                              </button>
                              <button
                                title="Delete"
                                onClick={() => deleteConnector(c)}
                                className="rounded p-1.5 text-slate-500 transition hover:bg-slate-700 hover:text-red-400"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                        {isExpanded && (
                          <DeployConfigPanel
                            connector={c}
                            banks={c.banks}
                            onSave={(config) => saveConfig(c.id, config)}
                          />
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Log */}
      <div className="rounded-lg border border-slate-700 bg-slate-800 shadow">
        <div className="flex items-center justify-between border-b border-slate-700 px-5 py-4">
          <h2 className="text-lg font-semibold">Audit Log</h2>
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-slate-500" />
            {(['all', 'DISCOVERY', 'DEPLOY', 'PROMOTE'] as const).map((filter) => {
              const isActive = auditFilter === filter
              const labels: Record<string, string> = { all: 'All', DISCOVERY: 'Discovery', DEPLOY: 'Deploy', PROMOTE: 'Promote' }
              return (
                <button
                  key={filter}
                  onClick={() => setAuditFilter(filter)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                    isActive ? 'bg-blue-600/20 text-blue-400' : 'text-slate-500 hover:bg-slate-700 hover:text-slate-300'
                  }`}
                >
                  {labels[filter]}
                </button>
              )
            })}
          </div>
        </div>
        <div className="max-h-[380px] divide-y divide-slate-700/50 overflow-y-auto">
          {filteredAuditEvents.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-500">No events recorded yet.</div>
          ) : (
            filteredAuditEvents.map((event) => {
              const cfg = eventCfg[event.type]
              const Icon = cfg.icon
              return (
                <div key={event.id} className="flex items-start gap-3 px-5 py-3 transition hover:bg-slate-700/20">
                  <div className={`mt-0.5 rounded-md p-1.5 ${cfg.bg}`}>
                    <Icon className={`h-3.5 w-3.5 ${cfg.color}`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${cfg.bg} ${cfg.color}`}>
                        {cfg.label}
                      </span>
                      <span className="text-sm font-medium text-slate-200">{event.entity}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">{event.details}</p>
                  </div>
                  <span className="flex-shrink-0 text-xs text-slate-600">{formatTimestamp(event.timestamp)}</span>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* AI Agent Activity Panel */}
      <AIAgentPanel />

      {/* Observability Dashboard */}
      <ObservabilityPanel />
    </div>
  )
}

// --- AI Agent Activity Panel ---

interface LLMUsage {
  totalCalls: number
  totalInputTokens: number
  totalOutputTokens: number
  totalCostUsd: number
  byModel: Record<string, { calls: number; costUsd: number }>
}

interface TaskInfo {
  id: string
  task_type: string
  status: string
  progress: number
  created_at: string
  completed_at: string | null
  error_message: string | null
}

interface AgentInfo {
  id: string
  agent_type: string
  name: string
  status: string
  llm_model: string
}

function AIAgentPanel() {
  const [llmUsage, setLlmUsage] = useState<LLMUsage | null>(null)
  const [tasks, setTasks] = useState<TaskInfo[]>([])
  const [agents, setAgents] = useState<AgentInfo[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      setLoading(true)
      try {
        const [usageRes, tasksRes, agentsRes] = await Promise.allSettled([
          fetch('/api/llm-usage', { signal: AbortSignal.timeout(3000) }),
          fetch('/api/tasks?limit=10', { signal: AbortSignal.timeout(3000) }),
          fetch('/api/agents', { signal: AbortSignal.timeout(3000) }),
        ])

        if (usageRes.status === 'fulfilled' && usageRes.value.ok) {
          const data = await usageRes.value.json()
          setLlmUsage(data.usage)
        }
        if (tasksRes.status === 'fulfilled' && tasksRes.value.ok) {
          const data = await tasksRes.value.json()
          setTasks(data.tasks ?? [])
        }
        if (agentsRes.status === 'fulfilled' && agentsRes.value.ok) {
          const data = await agentsRes.value.json()
          setAgents(data.agents ?? [])
        }
      } catch {
        // Runtime not available
      }
      setLoading(false)
    }
    load()
    const interval = setInterval(load, 30000)
    return () => clearInterval(interval)
  }, [])

  if (loading && !llmUsage && agents.length === 0) {
    return (
      <div className="bg-slate-800 rounded-lg p-6 border border-slate-700">
        <h3 className="text-lg font-semibold flex items-center gap-2 mb-4">
          <Brain size={20} className="text-purple-400" /> AI Agent Activity
        </h3>
        <p className="text-sm text-slate-500">Loading agent data...</p>
      </div>
    )
  }

  const statusColor: Record<string, string> = {
    completed: 'text-green-400',
    active: 'text-blue-400',
    pending: 'text-amber-400',
    failed: 'text-red-400',
    'dead-letter': 'text-red-300',
  }

  return (
    <div className="bg-slate-800 rounded-lg p-6 border border-slate-700 space-y-6">
      <h3 className="text-lg font-semibold flex items-center gap-2">
        <Brain size={20} className="text-purple-400" /> AI Agent Activity
      </h3>

      {/* Stats row */}
      <div className="grid grid-cols-4 gap-4">
        <div className="bg-slate-700/50 rounded-lg p-3">
          <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
            <Cpu size={12} /> Registered Agents
          </div>
          <div className="text-xl font-bold text-purple-400">{agents.length}</div>
        </div>
        <div className="bg-slate-700/50 rounded-lg p-3">
          <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
            <Activity size={12} /> LLM Calls
          </div>
          <div className="text-xl font-bold text-blue-400">{llmUsage?.totalCalls ?? 0}</div>
        </div>
        <div className="bg-slate-700/50 rounded-lg p-3">
          <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
            <DollarSign size={12} /> Total Cost
          </div>
          <div className="text-xl font-bold text-emerald-400">
            ${(llmUsage?.totalCostUsd ?? 0).toFixed(4)}
          </div>
        </div>
        <div className="bg-slate-700/50 rounded-lg p-3">
          <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
            <Clock size={12} /> Total Tasks
          </div>
          <div className="text-xl font-bold text-amber-400">{tasks.length}</div>
        </div>
      </div>

      {/* Agents list */}
      {agents.length > 0 && (
        <div>
          <h4 className="text-sm font-medium text-slate-300 mb-2">Registered Agents</h4>
          <div className="space-y-1">
            {agents.map(agent => (
              <div key={agent.id} className="flex items-center justify-between py-1.5 px-3 bg-slate-700/30 rounded text-sm">
                <div className="flex items-center gap-2">
                  <Cpu size={12} className="text-purple-400" />
                  <span className="font-medium">{agent.name}</span>
                  <span className="text-xs text-slate-500">({agent.agent_type})</span>
                </div>
                <span className="text-xs text-slate-400">{agent.llm_model}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent tasks */}
      {tasks.length > 0 && (
        <div>
          <h4 className="text-sm font-medium text-slate-300 mb-2">Recent Tasks</h4>
          <div className="space-y-1">
            {tasks.map(task => (
              <div key={task.id} className="flex items-center justify-between py-1.5 px-3 bg-slate-700/30 rounded text-sm">
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-medium ${statusColor[task.status] ?? 'text-slate-400'}`}>
                    {task.status.toUpperCase()}
                  </span>
                  <span>{task.task_type}</span>
                  {task.progress > 0 && task.progress < 100 && (
                    <span className="text-xs text-slate-500">{task.progress}%</span>
                  )}
                </div>
                <span className="text-xs text-slate-500">
                  {new Date(task.created_at).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {agents.length === 0 && tasks.length === 0 && !llmUsage && (
        <p className="text-sm text-slate-500 text-center py-4">
          No agent activity yet. Start the runtime server to enable AI agents.
        </p>
      )}
    </div>
  )
}

// --- Observability Panel ---

interface SLOData {
  availability: number
  latencyP95Ms: number
  errorBudgetRemaining: number
  totalRequests: number
}

interface AlertHistoryItem {
  id: number
  event_type: string
  details: Record<string, unknown>
  created_at: string
}

function ObservabilityPanel() {
  const [slo, setSlo] = useState<SLOData | null>(null)
  const [uptime, setUptime] = useState(0)
  const [alerts, setAlerts] = useState<AlertHistoryItem[]>([])
  const [kbStats, setKbStats] = useState<{ totalDocuments: number; byBank: Record<string, number> } | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      setLoading(true)
      try {
        const [sloRes, alertsRes, kbRes] = await Promise.allSettled([
          fetch('/api/observability/slo', { signal: AbortSignal.timeout(3000) }),
          fetch('/api/alerts/history?limit=5', { signal: AbortSignal.timeout(3000) }),
          fetch('/api/knowledge/stats', { signal: AbortSignal.timeout(3000) }),
        ])

        if (kbRes.status === 'fulfilled' && kbRes.value.ok) {
          const data = await kbRes.value.json()
          setKbStats(data.stats)
        }

        if (sloRes.status === 'fulfilled' && sloRes.value.ok) {
          const data = await sloRes.value.json()
          setSlo(data.slo)
          setUptime(data.uptime ?? 0)
        }
        if (alertsRes.status === 'fulfilled' && alertsRes.value.ok) {
          const data = await alertsRes.value.json()
          setAlerts(data.alerts ?? [])
        }
      } catch {
        // Runtime not available
      }
      setLoading(false)
    }
    load()
    const interval = setInterval(load, 30000)
    return () => clearInterval(interval)
  }, [])

  const formatUptime = (ms: number) => {
    const hours = Math.floor(ms / 3600000)
    const mins = Math.floor((ms % 3600000) / 60000)
    return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`
  }

  const budgetColor = (budget: number) => {
    if (budget > 0.5) return 'text-green-400'
    if (budget > 0.2) return 'text-amber-400'
    return 'text-red-400'
  }

  return (
    <div className="bg-slate-800 rounded-lg p-6 border border-slate-700 space-y-6">
      <h3 className="text-lg font-semibold flex items-center gap-2">
        <Activity size={20} className="text-cyan-400" /> Observability
      </h3>

      <div className="grid grid-cols-4 gap-4">
        <div className="bg-slate-700/50 rounded-lg p-3">
          <div className="text-xs text-slate-400 mb-1">Availability</div>
          <div className="text-xl font-bold text-green-400">
            {slo ? `${(slo.availability * 100).toFixed(2)}%` : '-'}
          </div>
        </div>
        <div className="bg-slate-700/50 rounded-lg p-3">
          <div className="text-xs text-slate-400 mb-1">Latency P95</div>
          <div className="text-xl font-bold text-blue-400">
            {slo ? `${slo.latencyP95Ms}ms` : '-'}
          </div>
        </div>
        <div className="bg-slate-700/50 rounded-lg p-3">
          <div className="text-xs text-slate-400 mb-1">Error Budget</div>
          <div className={`text-xl font-bold ${slo ? budgetColor(slo.errorBudgetRemaining) : 'text-slate-400'}`}>
            {slo ? `${(slo.errorBudgetRemaining * 100).toFixed(1)}%` : '-'}
          </div>
        </div>
        <div className="bg-slate-700/50 rounded-lg p-3">
          <div className="text-xs text-slate-400 mb-1">Uptime</div>
          <div className="text-xl font-bold text-purple-400">
            {uptime > 0 ? formatUptime(uptime) : '-'}
          </div>
        </div>
      </div>

      {alerts.length > 0 && (
        <div>
          <h4 className="text-sm font-medium text-slate-300 mb-2">Recent Alerts</h4>
          <div className="space-y-1">
            {alerts.map(alert => (
              <div key={alert.id} className="flex items-center justify-between py-1.5 px-3 bg-red-900/20 border border-red-800/30 rounded text-sm">
                <span className="text-red-300">{(alert.details as Record<string, unknown>)?.['ruleName'] as string ?? 'Alert'}</span>
                <span className="text-xs text-slate-500">{new Date(alert.created_at).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {kbStats && kbStats.totalDocuments > 0 && (
        <div>
          <h4 className="text-sm font-medium text-slate-300 mb-2">Knowledge Base</h4>
          <div className="flex items-center gap-4 text-sm">
            <span className="text-cyan-400 font-bold">{kbStats.totalDocuments}</span>
            <span className="text-slate-500">documents indexed</span>
            {Object.entries(kbStats.byBank).map(([bank, count]) => (
              <span key={bank} className="text-xs bg-slate-700/50 px-2 py-0.5 rounded text-slate-400">
                {bank}: {count}
              </span>
            ))}
          </div>
        </div>
      )}

      {!slo && !loading && !kbStats && (
        <p className="text-sm text-slate-500 text-center py-2">
          Start the runtime server to see observability data.
        </p>
      )}
    </div>
  )
}
