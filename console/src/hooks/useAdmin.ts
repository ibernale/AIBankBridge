import { useState, useEffect, useCallback } from 'react'

const API_BASE = '/api'
const ADMIN_BASE = '/admin'

async function adminFetch<T>(path: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(path, { signal: signal ?? AbortSignal.timeout(5000) })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

// ---- Types ----

export interface PlatformMetrics {
  uptime: number
  memory: { heapUsed: number; heapTotal: number; rss: number; external: number }
  throughput: { requestsLastHour: number; successLastHour: number; errorsLastHour: number; successRate: number }
  nodeVersion: string
  pid: number
}

export interface Pipeline {
  id: string
  agent_id: string
  status: 'pending' | 'running' | 'completed' | 'failed'
  started_at: string
  completed_at: string | null
  error_message: string | null
  duration_sec: number | null
  llm_calls: number
  cost_usd: number
}

export interface PipelineSummary {
  total: number
  running: number
  success: number
  failed: number
  avg_cost: number
}

export interface LogEntry {
  id: number
  event_type: string
  entity_type: string | null
  entity_id: string | null
  environment: string | null
  actor: string | null
  details: Record<string, unknown> | null
  created_at: string
}

export interface ModelEval {
  model: string
  calls: number
  input_tokens: number
  output_tokens: number
  total_cost_usd: number
  avg_latency_ms: number
}

export interface AgentEval {
  agent_id: string
  calls: number
  total_cost_usd: number
  avg_latency_ms: number
}

export interface EvaluationData {
  byModel: ModelEval[]
  byAgent: AgentEval[]
  totals: { calls: number; cost: number; avg_latency: number }
  days: number
}

export interface SystemConfig {
  version: string
  nodeVersion: string
  platform: string
  arch: string
  uptime: number
  environment: string
  database: { migrations: { version: number; name: string; applied_at: string }[]; tableCount: number }
  features: { redis: boolean; otel: boolean; auth: boolean; grafana: boolean }
}

// ---- Hooks ----

export function usePlatformMetrics(refreshMs = 15000) {
  const [data, setData] = useState<PlatformMetrics | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    const res = await adminFetch<PlatformMetrics>(`${ADMIN_BASE}/platform/metrics`)
    setData(res)
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), refreshMs)
    return () => clearInterval(t)
  }, [load, refreshMs])

  return { data, loading, refresh: load }
}

export function usePlatformPipelines(limit = 50) {
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [summary, setSummary] = useState<PipelineSummary | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    const res = await adminFetch<{ pipelines: Pipeline[]; summary: PipelineSummary }>(
      `${ADMIN_BASE}/platform/pipelines?limit=${limit}`,
    )
    if (res) {
      setPipelines(res.pipelines)
      setSummary(res.summary)
    }
    setLoading(false)
  }, [limit])

  useEffect(() => { void load() }, [load])

  return { pipelines, summary, loading, refresh: load }
}

export interface LogFilters {
  level?: string
  search?: string
  from?: string
  to?: string
  limit?: number
}

export function usePlatformLogs(filters: LogFilters = {}) {
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    const params = new URLSearchParams()
    if (filters.level) params.set('level', filters.level)
    if (filters.search) params.set('search', filters.search)
    if (filters.from) params.set('from', filters.from)
    if (filters.to) params.set('to', filters.to)
    params.set('limit', String(filters.limit ?? 100))
    const res = await adminFetch<{ logs: LogEntry[] }>(`${ADMIN_BASE}/platform/logs?${params}`)
    if (res) setLogs(res.logs)
    setLoading(false)
  }, [filters.level, filters.search, filters.from, filters.to, filters.limit])

  useEffect(() => { void load() }, [load])

  return { logs, loading, refresh: load }
}

export function useAIEvaluation(days = 7) {
  const [data, setData] = useState<EvaluationData | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    const res = await adminFetch<EvaluationData>(`${ADMIN_BASE}/ai/evaluation?days=${days}`)
    setData(res)
    setLoading(false)
  }, [days])

  useEffect(() => { void load() }, [load])

  return { data, loading, refresh: load }
}

export function useEnvVariables() {
  const [env, setEnv] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    adminFetch<{ env: Record<string, string> }>(`${ADMIN_BASE}/config/env`)
      .then(res => { if (res) setEnv(res.env) })
      .finally(() => setLoading(false))
  }, [])

  return { env, loading }
}

export function useSystemConfig() {
  const [data, setData] = useState<SystemConfig | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    adminFetch<SystemConfig>(`${ADMIN_BASE}/config/system`)
      .then(setData)
      .finally(() => setLoading(false))
  }, [])

  return { data, loading }
}

// LLM Calls raw list (reuses /api/observability/metrics endpoint)
export function useLLMCalls(tenantId = 'default') {
  const [calls, setCalls] = useState<Record<string, unknown>[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    adminFetch<{ metrics: Record<string, unknown>[] }>(`${API_BASE}/observability/metrics?tenantId=${tenantId}&limit=50`)
      .then(res => { if (res) setCalls(res.metrics) })
      .finally(() => setLoading(false))
  }, [tenantId])

  return { calls, loading }
}
