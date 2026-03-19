import { useState, useCallback } from 'react'
import { Sparkles, Zap, Loader2, Rocket, Download, Plus, FileCode, Trash2, ArrowUpRight, Copy, ChevronRight, Cpu } from 'lucide-react'
import type { BankInfo, DeployedConnector } from '../types'
import MappingTree from '../components/MappingTree'
import AIChatPanel from '../components/AIChatPanel'
import { useTaskProgress, submitTask } from '../hooks/useTaskProgress'
import {
  generateInitialMapping,
  generateSuggestions,
  processUserMessage,
  inferCategory,
  type MappingState,
  type Suggestion,
  type ChatMessage,
} from '../lib/mapping-engine'

const EXAMPLE_PROMPTS = [
  'List all accounts for a customer',
  'Make a payment from one account to another',
  'Block a card',
  'Get customer profile and KYC status',
  'Get loan repayment schedule',
]

interface BuilderProps {
  banks: BankInfo[]
  connectors?: DeployedConnector[]
  onDeploy?: (connector: DeployedConnector) => void
  setConnectors?: React.Dispatch<React.SetStateAction<DeployedConnector[]>>
}

const ENV_COLORS: Record<string, string> = {
  dev: 'bg-green-500/20 text-green-300',
  preprod: 'bg-yellow-500/20 text-yellow-300',
  prod: 'bg-red-500/20 text-red-300',
}

const STATUS_DOT: Record<string, string> = {
  active: 'bg-green-400',
  paused: 'bg-yellow-400',
  testing: 'bg-blue-400',
  canary: 'bg-amber-400',
}

export default function Builder({ banks, connectors = [], onDeploy, setConnectors }: BuilderProps) {
  const [prompt, setPrompt] = useState('')
  const [selectedConnectorId, setSelectedConnectorId] = useState<string | null>(null)
  const [isGenerating, setIsGenerating] = useState(false)
  const [mapping, setMapping] = useState<MappingState | null>(null)
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [agentTaskId, setAgentTaskId] = useState<string | undefined>()
  const agentProgress = useTaskProgress(agentTaskId)
  const [isThinking, setIsThinking] = useState(false)
  const [deployed, setDeployed] = useState(false)

  const addMessage = useCallback((role: ChatMessage['role'], content: string, suggestion?: ChatMessage['suggestion']) => {
    setMessages(prev => [...prev, {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role,
      content,
      suggestion,
      timestamp: new Date(),
    }])
  }, [])

  const handleDeploy = useCallback(() => {
    if (!mapping) return
    const connector: DeployedConnector = {
      id: `conn-${Date.now()}`,
      toolName: mapping.toolName,
      description: mapping.toolDescription,
      banks: mapping.bankPlans.map(bp => bp.bankName),
      fieldCount: mapping.inputFields.length + mapping.outputFields.length,
      status: 'active',
      environment: 'dev',
      version: 1,
      deployedAt: new Date().toISOString(),
      mappingData: mapping as unknown as Record<string, unknown>,
      deploymentConfig: {
        strategy: 'full',
        canaryPercent: 0,
        abSplitPercent: 0,
        rateLimitPerMin: 1000,
        rateLimitPerBank: {},
      },
    }
    onDeploy?.(connector)
    setDeployed(true)
    addMessage('system', `Connector "${mapping.toolName}" deployed successfully to dev environment.`)

    // Also export as JSON download
    const blob = new Blob([JSON.stringify(mapping, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${mapping.toolName}-mapping.json`
    a.click()
    URL.revokeObjectURL(url)
  }, [mapping, onDeploy, addMessage])

  const handleGenerate = useCallback(() => {
    if (!prompt.trim() || banks.length === 0) return
    setIsGenerating(true)
    setMessages([])
    setSuggestions([])

    setTimeout(() => {
      // Generate initial mapping from real bank data
      const initialMapping = generateInitialMapping(prompt, banks)
      setMapping(initialMapping)

      // Generate AI suggestions
      const initialSuggestions = generateSuggestions(initialMapping, banks)
      setSuggestions(initialSuggestions)

      setIsGenerating(false)

      // AI welcome message
      const category = inferCategory(prompt)
      const bankCount = initialMapping.bankPlans.length
      addMessage('system', `Mapping initialized for ${bankCount} banks in category "${category}"`)
      addMessage('ai', `I've analyzed your request and found ${bankCount} banks with matching "${category}" endpoints. I've generated ${initialSuggestions.length} field mapping suggestions. Review them in the tree and accept or reject each one.`)

      // Stream suggestions as chat messages (staggered)
      const pendingSuggestions = initialSuggestions.filter(s => s.status === 'pending').slice(0, 5)
      pendingSuggestions.forEach((sug, i) => {
        setTimeout(() => {
          addMessage('ai', sug.description, { id: sug.id, description: sug.description, status: 'pending' })
        }, 500 + i * 400)
      })

      if (initialSuggestions.length > 5) {
        setTimeout(() => {
          addMessage('ai', `...and ${initialSuggestions.length - 5} more suggestions. You can accept them in the mapping tree or ask me to apply specific changes.`)
        }, 500 + 5 * 400 + 200)
      }
    }, 600)
  }, [prompt, banks, addMessage])

  const handleAcceptSuggestion = useCallback((suggestionId: string) => {
    setSuggestions(prev => prev.map(s => {
      if (s.id === suggestionId && s.status === 'pending') {
        if (mapping) {
          const newState = s.apply(mapping)
          setMapping(newState)
        }
        return { ...s, status: 'accepted' as const }
      }
      return s
    }))
    setMessages(prev => prev.map(m => {
      if (m.suggestion?.id === suggestionId) {
        return { ...m, suggestion: { ...m.suggestion, status: 'accepted' as const } }
      }
      return m
    }))
  }, [mapping])

  const handleRejectSuggestion = useCallback((suggestionId: string) => {
    setSuggestions(prev => prev.map(s =>
      s.id === suggestionId ? { ...s, status: 'rejected' as const } : s
    ))
    setMessages(prev => prev.map(m => {
      if (m.suggestion?.id === suggestionId) {
        return { ...m, suggestion: { ...m.suggestion, status: 'rejected' as const } }
      }
      return m
    }))
  }, [])

  const handleSendMessage = useCallback((text: string) => {
    if (!mapping) return
    addMessage('user', text)
    setIsThinking(true)

    setTimeout(() => {
      const result = processUserMessage(text, mapping, banks)
      if (result.newState) {
        setMapping(result.newState)
      }
      if (result.newSuggestions) {
        setSuggestions(prev => [...prev, ...result.newSuggestions!])
        for (const sug of result.newSuggestions) {
          addMessage('ai', sug.description, { id: sug.id, description: sug.description, status: 'pending' })
        }
      }
      addMessage('ai', result.response)
      setIsThinking(false)
    }, 800)
  }, [mapping, banks, addMessage])

  const handleChipClick = (example: string) => {
    setPrompt(example)
  }

  const loadConnector = useCallback((conn: DeployedConnector) => {
    setSelectedConnectorId(conn.id)
    const data = conn.mappingData as MappingState | null
    if (data?.toolName) {
      setMapping(data)
      setPrompt(conn.description)
      setDeployed(true)
      setSuggestions([])
      setMessages([{ id: 'load', role: 'system', content: `Loaded connector "${conn.toolName}" v${conn.version} (${conn.environment})`, timestamp: new Date() }])
    }
  }, [])

  const deleteConnector = useCallback((id: string) => {
    if (!window.confirm('Delete this connector?')) return
    setConnectors?.(prev => prev.filter(c => c.id !== id))
    if (selectedConnectorId === id) {
      setSelectedConnectorId(null)
      setMapping(null)
      setDeployed(false)
    }
  }, [setConnectors, selectedConnectorId])

  const newVersion = useCallback((conn: DeployedConnector) => {
    const newConn: DeployedConnector = {
      ...conn,
      id: `conn-${Date.now()}`,
      version: conn.version + 1,
      status: 'testing',
      environment: 'dev',
      deployedAt: new Date().toISOString(),
    }
    setConnectors?.(prev => [...prev, newConn])
    loadConnector(newConn)
    setDeployed(false)
  }, [setConnectors, loadConnector])

  const promoteConnector = useCallback((conn: DeployedConnector) => {
    const nextEnv = conn.environment === 'dev' ? 'preprod' : conn.environment === 'preprod' ? 'prod' : null
    if (!nextEnv) return
    const promoted: DeployedConnector = { ...conn, id: `conn-${Date.now()}`, environment: nextEnv as DeployedConnector['environment'], deployedAt: new Date().toISOString() }
    setConnectors?.(prev => [...prev, promoted])
  }, [setConnectors])

  const startNew = useCallback(() => {
    setSelectedConnectorId(null)
    setMapping(null)
    setPrompt('')
    setDeployed(false)
    setMessages([])
    setSuggestions([])
  }, [])

  // Group connectors by toolName
  const connectorGroups = connectors.reduce<Record<string, DeployedConnector[]>>((acc, c) => {
    if (!acc[c.toolName]) acc[c.toolName] = []
    acc[c.toolName]!.push(c)
    return acc
  }, {})

  // No banks state
  if (banks.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <Sparkles size={48} className="text-slate-600 mb-4" />
        <h2 className="text-xl font-semibold mb-2">No banks discovered yet</h2>
        <p className="text-sm text-slate-400 max-w-md">
          Go to the Discovery tab first and add at least one bank. The Builder uses discovered bank endpoints to generate MCP tool mappings.
        </p>
      </div>
    )
  }

  return (
    <div className="flex gap-4" style={{ height: 'calc(100vh - 100px)' }}>
      {/* Connector Sidebar */}
      <div className="w-60 shrink-0 bg-slate-800 rounded-lg border border-slate-700 flex flex-col overflow-hidden">
        <div className="p-3 border-b border-slate-700 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Connectors</h3>
          <button onClick={startNew} className="p-1 hover:bg-slate-700 rounded transition-colors" title="New connector">
            <Plus size={16} className="text-blue-400" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {connectors.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4">No connectors yet</p>
          ) : (
            Object.entries(connectorGroups).map(([toolName, versions]) => (
              <div key={toolName} className="space-y-0.5">
                <div className="text-xs font-medium text-slate-400 px-2 pt-2 flex items-center gap-1">
                  <FileCode size={12} />
                  {toolName}
                </div>
                {versions.sort((a, b) => b.version - a.version).map(conn => (
                  <div
                    key={conn.id}
                    className={`group flex items-center gap-2 px-2 py-1.5 rounded text-xs cursor-pointer transition-colors ${
                      selectedConnectorId === conn.id ? 'bg-blue-600/20 border border-blue-500/30' : 'hover:bg-slate-700/50'
                    }`}
                    onClick={() => loadConnector(conn)}
                  >
                    <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[conn.status] ?? 'bg-gray-400'}`} />
                    <span className="text-slate-300 truncate flex-1">v{conn.version}</span>
                    <span className={`text-[10px] px-1 py-0.5 rounded ${ENV_COLORS[conn.environment] ?? ''}`}>{conn.environment}</span>
                    <div className="hidden group-hover:flex items-center gap-0.5">
                      <button onClick={e => { e.stopPropagation(); newVersion(conn) }} className="p-0.5 hover:bg-slate-600 rounded" title="New version" aria-label={`Create new version of ${conn.toolName}`}>
                        <Copy size={10} className="text-slate-400" aria-hidden="true" />
                      </button>
                      <button onClick={e => { e.stopPropagation(); promoteConnector(conn) }} className="p-0.5 hover:bg-slate-600 rounded" title="Promote" aria-label={`Promote ${conn.toolName} to next environment`}>
                        <ArrowUpRight size={10} className="text-slate-400" aria-hidden="true" />
                      </button>
                      <button onClick={e => { e.stopPropagation(); deleteConnector(conn.id) }} className="p-0.5 hover:bg-slate-600 rounded" title="Delete" aria-label={`Delete connector ${conn.toolName}`}>
                        <Trash2 size={10} className="text-red-400" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Main Builder Area */}
      <div className="flex-1 space-y-4 overflow-y-auto">
      {/* Prompt bar */}
      <div className="bg-slate-800 rounded-lg border border-slate-700 p-4">
        <div className="flex items-center gap-2 mb-3">
          <Sparkles size={18} className="text-blue-400" />
          <h2 className="text-base font-semibold">Describe Your MCP Tool</h2>
          <span className="text-xs text-slate-500 ml-auto">{banks.length} banks available</span>
        </div>

        <div className="flex gap-3">
          <input
            type="text"
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleGenerate()}
            placeholder="e.g. List all accounts for a customer across all banks..."
            className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-4 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            onClick={handleGenerate}
            disabled={!prompt.trim() || isGenerating}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-500 text-white px-5 py-2.5 rounded-lg text-sm font-medium transition-colors shrink-0"
          >
            {isGenerating ? <Loader2 size={16} className="animate-spin" /> : <Zap size={16} />}
            {isGenerating ? 'Analyzing...' : 'Generate'}
          </button>
          <button
            onClick={async () => {
              if (!prompt.trim()) return
              const taskId = await submitTask('build-connector', {
                intent: { toolName: prompt.trim().toLowerCase().replace(/\s+/g, '_'), toolDescription: prompt.trim(), semanticConcept: inferCategory(prompt), requiredCapabilities: [prompt.trim()] },
                inventories: [],
              })
              if (taskId) setAgentTaskId(taskId)
            }}
            disabled={!prompt.trim() || isGenerating || agentProgress.status === 'active'}
            className="flex items-center gap-2 bg-purple-600 hover:bg-purple-500 disabled:bg-slate-700 disabled:text-slate-500 text-white px-4 py-2.5 rounded-lg text-sm font-medium transition-colors shrink-0"
            title="Build using AI agent (requires runtime)"
          >
            <Cpu size={16} />
            Agent
          </button>
        </div>
        {agentTaskId && agentProgress.status !== 'pending' && (
          <div className="mt-2 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{agentProgress.phase || 'Starting...'}</span>
              <span>{agentProgress.progress}%</span>
            </div>
            <div className="w-full bg-slate-700 rounded-full h-1.5">
              <div className={`h-1.5 rounded-full transition-all ${agentProgress.status === 'completed' ? 'bg-green-500' : agentProgress.status === 'failed' ? 'bg-red-500' : 'bg-purple-500'}`} style={{ width: `${agentProgress.progress}%` }} />
            </div>
          </div>
        )}

        {!mapping && (
          <div className="flex flex-wrap gap-2 mt-3">
            {EXAMPLE_PROMPTS.map(ex => (
              <button key={ex} onClick={() => handleChipClick(ex)}
                className="text-xs bg-slate-700/50 hover:bg-slate-700 text-slate-400 hover:text-slate-200 px-3 py-1.5 rounded-full border border-slate-600/50 transition-colors">
                {ex}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Generating state */}
      {isGenerating && (
        <div className="flex items-center justify-center py-16">
          <Loader2 size={32} className="animate-spin text-blue-400 mr-3" />
          <span className="text-slate-400">Analyzing {banks.length} banks and generating mapping...</span>
        </div>
      )}

      {/* 2-panel layout: Mapping Tree + AI Chat */}
      {mapping && !isGenerating && (
        <div className="flex gap-4" style={{ height: 'calc(100vh - 240px)', minHeight: 500 }}>
          {/* Left: Mapping Tree (65%) */}
          <div className="flex-[65] overflow-y-auto rounded-lg border border-slate-700 bg-slate-800">
            <div className="sticky top-0 bg-slate-800 border-b border-slate-700 px-4 py-3 flex items-center justify-between z-10">
              <h3 className="font-semibold text-sm">Mapping Tree</h3>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">
                  {suggestions.filter(s => s.status === 'accepted').length}/{suggestions.length} suggestions applied
                </span>
                <button
                  onClick={handleDeploy}
                  disabled={deployed}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg font-medium transition-colors ${
                    deployed ? 'bg-green-800 text-green-300' : 'bg-green-600 hover:bg-green-500 text-white'
                  }`}
                >
                  {deployed ? <><Download size={12} /> Deployed</> : <><Rocket size={12} /> Deploy &amp; Export</>}
                </button>
              </div>
            </div>
            <div className="p-4">
              <MappingTree
                toolName={mapping.toolName}
                toolDescription={mapping.toolDescription}
                inputFields={mapping.inputFields}
                outputFields={mapping.outputFields}
                bankPlans={mapping.bankPlans}
                suggestions={suggestions.filter(s => s.status === 'pending')}
                onAcceptSuggestion={handleAcceptSuggestion}
                onRejectSuggestion={handleRejectSuggestion}
              />
            </div>
          </div>

          {/* Right: AI Chat (35%) */}
          <div className="flex-[35] rounded-lg border border-slate-700 bg-slate-800 overflow-hidden">
            <AIChatPanel
              messages={messages}
              onSendMessage={handleSendMessage}
              onAcceptSuggestion={handleAcceptSuggestion}
              onRejectSuggestion={handleRejectSuggestion}
              isThinking={isThinking}
              agentProgress={agentTaskId && agentProgress.status === 'active' ? { phase: agentProgress.phase, progress: agentProgress.progress, message: agentProgress.message } : undefined}
              streamingTokens={agentProgress.streamedTokens || undefined}
            />
          </div>
        </div>
      )}

      {/* Empty state before generation */}
      {!mapping && !isGenerating && (
        <div className="text-center py-16 text-slate-500">
          <Sparkles size={40} className="mx-auto mb-4 text-slate-600" />
          <p className="text-lg font-medium text-slate-400">Describe a tool to start building</p>
          <p className="text-sm mt-1">
            The AI will analyze your {banks.length} discovered bank{banks.length > 1 ? 's' : ''}, match endpoints, and build a visual mapping tree with suggestions.
          </p>
        </div>
      )}
      </div>
    </div>
  )
}
