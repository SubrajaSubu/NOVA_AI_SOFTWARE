import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../auth/context'
import { API_BASE } from '../lib/config'

/* ------------------------------------------------------------------ types (mirror /v1/factory) */
export type Role = 'owner' | 'admin' | 'member' | 'viewer'
export interface Job {
  id: string
  kind: string
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED'
  progress: string
  error: string
  created_at: string | null
  started_at: string | null
  finished_at: string | null
}
export interface ArtifactMeta {
  id: string
  kind: string
  version: number
  sha256: string
  created_at: string | null
}
export interface Artifact extends ArtifactMeta {
  data: unknown
  markdown: string
}
export interface GateSubject {
  kind: string
  version: number
  sha256: string
  artifact_id?: string
  parts?: { kind: string; version: number; sha256: string }[]
}
export interface Approval {
  id: string
  gate: string
  decision: 'APPROVE' | 'REQUEST_CHANGES' | 'REJECT'
  artifact_kind: string
  artifact_version: number
  artifact_sha256: string
  comment: string
  decided_by: string | null
  decided_role: string
  created_at: string | null
}
export interface GateState {
  gate: string
  label: string
  action_gate: boolean
  stages: string[]
  subject: GateSubject | null
  approved: boolean
  stale: boolean
  last_decision: Approval | null
}
export interface Project {
  id: string
  org_id: string
  name: string
  description: string
  platforms: string[]
  frontend: string
  backend: string
  database: string
  erp: string
  status: string
  design_preferences: Record<string, unknown>
  created_at: string | null
  updated_at: string | null
  role: Role
  job: Job | null
  pending_gates?: string[]
}
export interface ProjectDetail extends Project {
  can_approve: boolean
  can_edit: boolean
  artifacts: Record<string, ArtifactMeta>
  gates: GateState[]
  pending_gates: string[]
  actions: string[]
  open_bugs: number
  approvals: Approval[]
}
export interface FactoryContext {
  user: { id: string; email: string }
  orgs: { id: string; name: string; role: Role }[]
  system: {
    provider: string
    model: string
    offline: boolean
    error: string
    effort: string
    execution_mode: string
    execution_available: boolean
    execution_detail: string
    worker_mode: string
    dev_login: boolean
  }
  gates: { gate: string; label: string; action_gate: boolean }[]
  agents: { name: string; role: string }[]
  phases: { name: string; stages: string[] }[]
  platforms: string[]
  styles: string[]
  approver_roles: string[]
}
export interface AgentRun {
  id: string
  job_id: string | null
  agent: string
  status: string
  provider: string
  model: string
  summary: string
  error: string
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_write_tokens: number
  cost_usd: number | null
  started_at: string | null
  finished_at: string | null
}
export interface Bug {
  id: string
  source: string
  severity: string
  title: string
  detail: string
  file: string
  status: 'OPEN' | 'FIXED' | 'WONT_FIX'
  created_at: string | null
}
export interface AuditEntry {
  id: string
  action: string
  details: Record<string, unknown>
  actor: string | null
  created_at: string | null
}
export interface Usage {
  totals: { runs: number; input_tokens: number; output_tokens: number; cache_read_tokens: number; cost_usd: number; unpriced_runs: number }
  by_agent: UsageRow[]
  by_model: UsageRow[]
  by_project: UsageRow[]
}
export interface UsageRow {
  name: string
  runs: number
  input_tokens: number
  output_tokens: number
  cost_usd: number
}
export interface FileList {
  commit: string
  files: { path: string; sha256: string; size: number }[]
  history: { sha: string; message: string; date: string }[]
}

export class FactoryError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/* ------------------------------------------------------------------ auth */
const DEV_KEY = 'nova.factory.devToken'

/** Supabase token when signed in for real; otherwise (demo mode, development only) a local dev-login token. */
export async function factoryToken(getToken: () => Promise<string | null>, email: string | undefined, name: string | undefined): Promise<string> {
  const real = await getToken()
  if (real) return real
  const cached = sessionStorage.getItem(DEV_KEY)
  if (cached) {
    const { token, email: e, exp } = JSON.parse(cached) as { token: string; email: string; exp: number }
    if (e === email && exp > Date.now() + 60_000) return token
  }
  // Share one request: two first sign-ins at the same moment would both try to create the user.
  const who = email ?? 'demo@nova.local'
  if (devLogin?.who !== who) devLogin = { who, token: requestDevToken(email, name).finally(() => (devLogin = null)) }
  return devLogin.token
}

let devLogin: { who: string; token: Promise<string> } | null = null

async function requestDevToken(email: string | undefined, name: string | undefined): Promise<string> {
  const r = await fetch(`${API_BASE}/v1/factory/dev-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email ?? 'demo@nova.local', name: name ?? '' }),
  })
  if (r.status === 404) throw new FactoryError(401, 'The Software Factory needs a real sign-in (Supabase) on this server.')
  if (!r.ok) throw new FactoryError(r.status, 'Could not reach the NOVA backend. Start it with: python -m uvicorn app.main:app --reload')
  const body = (await r.json()) as { access_token: string; expires_in: number }
  sessionStorage.setItem(DEV_KEY, JSON.stringify({ token: body.access_token, email, exp: Date.now() + body.expires_in * 1000 }))
  return body.access_token
}

export type Fetcher = <T>(path: string, init?: RequestInit) => Promise<T>

export function useFactoryFetch(): Fetcher {
  const { getToken, user } = useAuth()
  return useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      const send = async (retry: boolean): Promise<T> => {
        let token: string
        try {
          token = await factoryToken(getToken, user?.email, user?.name)
        } catch (e) {
          if (e instanceof FactoryError) throw e
          throw new FactoryError(0, 'Could not reach the NOVA backend. Is it running on port 8000?')
        }
        let r: Response
        try {
          r = await fetch(`${API_BASE}/v1/factory${path}`, {
            ...init,
            headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers, Authorization: `Bearer ${token}` },
          })
        } catch {
          throw new FactoryError(0, 'Could not reach the NOVA backend. Is it running on port 8000?')
        }
        if (r.status === 401 && retry) {
          sessionStorage.removeItem(DEV_KEY) // dev token from a previous backend run
          return send(false)
        }
        if (!r.ok) {
          let msg = `Request failed (${r.status})`
          try {
            const body = (await r.json()) as { detail?: unknown }
            if (typeof body.detail === 'string') msg = body.detail
            else if (Array.isArray(body.detail)) msg = body.detail.map((d: { msg?: string }) => d.msg).join('; ')
          } catch {
            /* not JSON */
          }
          throw new FactoryError(r.status, msg)
        }
        if (r.headers.get('content-type')?.includes('application/json')) return (await r.json()) as T
        return (await r.blob()) as T
      }
      return send(true)
    },
    [getToken, user?.email, user?.name],
  )
}

/**
 * Fetch JSON and re-fetch on demand. `poll` (ms, or derived from the latest data) keeps it fresh while something
 * is running; a change of `refreshKey` (e.g. job status + stage) re-fetches once, so the final results show up.
 */
export function useFactoryQuery<T>(path: string | null, pollSpec: number | ((data: T | null) => number) = 0, refreshKey?: string) {
  const fetcher = useFactoryFetch()
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<FactoryError | null>(null)
  const [loading, setLoading] = useState(!!path)
  const alive = useRef(true)
  const reload = useCallback(async () => {
    if (!path) return
    try {
      const d = await fetcher<T>(path)
      if (alive.current) {
        setData(d)
        setError(null)
      }
    } catch (e) {
      if (alive.current) setError(e instanceof FactoryError ? e : new FactoryError(0, String(e)))
    } finally {
      if (alive.current) setLoading(false)
    }
  }, [fetcher, path])
  useEffect(() => {
    alive.current = true
    void reload()
    return () => {
      alive.current = false
    }
  }, [reload, refreshKey])
  const poll = typeof pollSpec === 'function' ? pollSpec(data) : pollSpec
  useEffect(() => {
    if (!poll || !path) return
    const t = window.setInterval(() => void reload(), poll)
    return () => window.clearInterval(t)
  }, [poll, path, reload])
  return useMemo(() => ({ data, error, loading, reload }), [data, error, loading, reload])
}

export const isBusy = (job: Job | null | undefined) => !!job && (job.status === 'QUEUED' || job.status === 'RUNNING')

/** Changes whenever the project moves on (stage, job, bugs): lists keyed on it re-fetch once. */
export const stamp = (p: Pick<ProjectDetail, 'status' | 'job' | 'open_bugs'>) => `${p.status}:${p.job?.id}:${p.job?.status}:${p.open_bugs}`
