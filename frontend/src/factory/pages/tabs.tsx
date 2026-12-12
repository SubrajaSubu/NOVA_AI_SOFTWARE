import { Bot, Download, FileCode2, GitCommitHorizontal, Play, RefreshCw, Rocket, Send, ShieldAlert, Wrench } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { isBusy, stamp, useFactoryFetch, useFactoryQuery, type AgentRun, type AuditEntry, type Bug, type FactoryError, type FileList } from '../api'
import { ArtifactView, GatePanel, useArtifactData } from '../components'
import PrototypeViewer, { type Prototype } from '../PrototypeViewer'
import { Badge, Card, CardTitle, Empty, ErrorBox, Spinner, STAGE_LABEL, btn, field, money, shortSha, when } from '../ui'
import { useProject } from './ProjectLayout'

function useAction() {
  const fetcher = useFactoryFetch()
  const { reload } = useProject()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<FactoryError | null>(null)
  const run = async (path: string, body?: unknown) => {
    setBusy(true)
    setError(null)
    try {
      await fetcher(path, { method: 'POST', body: JSON.stringify(body ?? {}) })
      await reload()
    } catch (e) {
      setError(e as FactoryError)
    } finally {
      setBusy(false)
    }
  }
  return { run, busy, error }
}

/* ------------------------------------------------------------------ Overview */
export function OverviewTab() {
  const { project, reload } = useProject()
  const runs = useFactoryQuery<AgentRun[]>(`/projects/${project.id}/agent-runs`, isBusy(project.job) ? 3000 : 0, stamp(project))
  return (
    <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr] [&>*]:min-w-0">
      <div>
        <h2 className="mt-0 mb-3 text-base font-semibold text-text">Approval gates</h2>
        <GatePanel project={project} gates={project.gates.map((g) => g.gate)} reload={reload} />
      </div>
      <div className="flex flex-col gap-5">
        <Card>
          <CardTitle>Brief</CardTitle>
          <p className="mt-0 text-sm whitespace-pre-wrap text-text">{project.description || '—'}</p>
          <dl className="m-0 grid grid-cols-2 gap-2 text-xs">
            {(
              [
                ['Platforms', project.platforms.join(', ')],
                ['Frontend', project.frontend],
                ['Backend', project.backend],
                ['Database', project.database],
                ['Integration', project.erp],
                ['Stage', STAGE_LABEL[project.status] ?? project.status],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt className="text-muted">{k}</dt>
                <dd className="m-0 font-medium text-text">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card>
          <CardTitle>Latest agent activity</CardTitle>
          {(runs.data ?? []).length === 0 ? (
            <Empty>No agent has run yet.</Empty>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {runs.data!.slice(0, 6).map((r) => (
                <li key={r.id} className="flex items-start gap-2 text-sm">
                  <Bot size={16} className={`mt-0.5 shrink-0 ${r.status === 'FAILED' ? 'text-danger' : r.status === 'RUNNING' ? 'animate-pulse text-primary' : 'text-ok'}`} />
                  <span className="min-w-0">
                    <span className="font-medium text-text">{r.agent}</span> <span className="text-xs text-muted">{when(r.started_at)}</span>
                    <span className="block truncate text-xs text-muted">{r.error || r.summary}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ Requirements */
export function RequirementsTab() {
  const { project, reload } = useProject()
  const { run, busy, error } = useAction()
  const [feedback, setFeedback] = useState('')
  const canRevise = project.can_edit && project.actions.includes('edit_requirements')
  return (
    <div>
      <GatePanel project={project} gates={['REQUIREMENTS']} reload={reload} />
      <ErrorBox error={error} />
      {project.actions.includes('run_analysis') && (
        <button type="button" className={`${btn.primary} mb-4`} disabled={busy} onClick={() => run(`/projects/${project.id}/analysis`, { feedback: '' })}>
          <Play size={16} /> Run requirements analysis
        </button>
      )}
      <div className="grid gap-5 xl:grid-cols-2">
        <div>
          <h2 className="mt-0 mb-2 text-base font-semibold text-text">Business requirements (BRD) &amp; plan</h2>
          <ArtifactView projectId={project.id} kind="PROJECT_PLAN" latest={project.artifacts.PROJECT_PLAN} empty="The Project Manager writes the BRD and plan first." />
        </div>
        <div>
          <h2 className="mt-0 mb-2 text-base font-semibold text-text">SRS, user stories &amp; acceptance criteria</h2>
          <ArtifactView projectId={project.id} kind="SRS" latest={project.artifacts.SRS} empty="The Business Analyst writes the SRS after the plan." />
        </div>
      </div>
      {canRevise && project.artifacts.SRS && (
        <Card className="mt-5">
          <CardTitle>Ask the Business Analyst to revise</CardTitle>
          <textarea className={`${field} min-h-24`} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="e.g. Add a manager dashboard; drop the export feature." maxLength={10000} aria-label="Requested changes" />
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              className={btn.secondary}
              disabled={busy || !feedback.trim()}
              onClick={async () => {
                await run(`/projects/${project.id}/analysis`, { feedback })
                setFeedback('')
              }}
            >
              <Send size={16} /> Revise requirements
            </button>
          </div>
          <p className="mt-2 mb-0 text-xs text-muted">A revision creates a new SRS version. Its new hash needs a new requirements approval, and the design is rebuilt from it.</p>
        </Card>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ Architecture */
export function ArchitectureTab() {
  const { project, reload } = useProject()
  const [view, setView] = useState<'ARCHITECTURE' | 'DB_DESIGN' | 'UI_DESIGN'>('ARCHITECTURE')
  const labels = { ARCHITECTURE: 'System architecture & API', DB_DESIGN: 'Database design', UI_DESIGN: 'UI/UX design' }
  return (
    <div>
      <GatePanel project={project} gates={['ARCHITECTURE']} reload={reload} />
      <div className="mb-3 inline-flex overflow-hidden rounded-xl border border-line" role="tablist">
        {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={view === k}
            type="button"
            onClick={() => setView(k)}
            className={`border-0 px-4 py-2 text-sm ${view === k ? 'bg-primary text-on-primary' : 'bg-surface text-muted'}`}
          >
            {labels[k]}
          </button>
        ))}
      </div>
      <ArtifactView
        key={view}
        projectId={project.id}
        kind={view}
        latest={project.artifacts[view]}
        empty="The Solution Architect, Database Architect and UI/UX Designer start after the requirements are approved."
      />
    </div>
  )
}

/* ------------------------------------------------------------------ Prototype */
export function PrototypeTab() {
  const { project, reload } = useProject()
  const art = useArtifactData<Prototype>(project.id, project.artifacts.PROTOTYPE)
  return (
    <div>
      <GatePanel project={project} gates={['PROTOTYPE', 'GENERATE_PRODUCTION_CODE']} reload={reload} />
      {!project.artifacts.PROTOTYPE ? (
        <Empty>The Prototype Generator builds a clickable prototype after the architecture is approved.</Empty>
      ) : art.data ? (
        <Card>
          <p className="mt-0 text-xs text-muted">
            Prototype v{art.data.version} · sha256 {shortSha(art.data.sha256)}
          </p>
          <PrototypeViewer
            proto={art.data.data}
            versionKey={art.data.id}
            platforms={project.platforms}
            imagery={String(project.design_preferences.imagery ?? 'icons')}
          />
        </Card>
      ) : (
        <Spinner />
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ Development */
export function DevelopmentTab() {
  const { project } = useProject()
  const { run, busy, error } = useAction()
  const runs = useFactoryQuery<AgentRun[]>(`/projects/${project.id}/agent-runs`, isBusy(project.job) ? 3000 : 0, stamp(project))
  const files = useFactoryQuery<FileList>(`/projects/${project.id}/files`, isBusy(project.job) ? 5000 : 0, stamp(project))
  const [path, setPath] = useState('')
  const content = useFactoryQuery<{ path: string; content: string }>(path ? `/projects/${project.id}/files/content?path=${encodeURIComponent(path)}` : null)
  const [review, setReview] = useState<'CODE_REVIEW' | 'SECURITY_REVIEW'>('CODE_REVIEW')
  return (
    <div className="flex flex-col gap-5">
      <ErrorBox error={error} />
      {project.actions.includes('start_development') && (
        <div>
          <button type="button" className={btn.primary} disabled={busy} onClick={() => run(`/projects/${project.id}/development`)}>
            <RefreshCw size={16} /> Retry development
          </button>
        </div>
      )}
      <Card>
        <CardTitle right={<Link to="/app/agents" className="text-sm text-primary">All agents</Link>}>Agent runs</CardTitle>
        {(runs.data ?? []).length === 0 ? (
          <Empty>No agent runs yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  {['Agent', 'Status', 'Model', 'Tokens in / out', 'Cost', 'Result', 'When'].map((h) => (
                    <th key={h} className="border-b border-line px-2 py-2 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {runs.data!.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="border-b border-line px-2 py-2 font-medium whitespace-nowrap text-text">{r.agent}</td>
                    <td className="border-b border-line px-2 py-2">
                      <Badge tone={r.status === 'SUCCEEDED' ? 'ok' : r.status === 'FAILED' ? 'bad' : 'info'}>{r.status.toLowerCase()}</Badge>
                    </td>
                    <td className="border-b border-line px-2 py-2 text-xs whitespace-nowrap text-muted">{r.provider}/{r.model}</td>
                    <td className="border-b border-line px-2 py-2 text-xs whitespace-nowrap text-muted">
                      {(r.input_tokens + r.cache_read_tokens + r.cache_write_tokens).toLocaleString()} / {r.output_tokens.toLocaleString()}
                    </td>
                    <td className="border-b border-line px-2 py-2 text-xs whitespace-nowrap text-muted">{money(r.cost_usd)}</td>
                    <td className="border-b border-line px-2 py-2 text-xs text-muted">{r.error || r.summary}</td>
                    <td className="border-b border-line px-2 py-2 text-xs whitespace-nowrap text-muted">{when(r.started_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardTitle right={files.data?.commit && <span className="text-xs text-muted">commit {shortSha(files.data.commit)}</span>}>Generated files</CardTitle>
        {(files.data?.files ?? []).length === 0 ? (
          <Empty>Code appears here after production coding is authorized.</Empty>
        ) : (
          <div className="grid gap-3 md:grid-cols-[minmax(220px,1fr)_2fr] [&>*]:min-w-0">
            <ul className="m-0 max-h-[460px] list-none overflow-y-auto p-0 text-xs">
              {files.data!.files.map((f) => (
                <li key={f.path}>
                  <button
                    type="button"
                    onClick={() => setPath(f.path)}
                    className={`flex w-full items-center gap-1.5 rounded-lg border-0 px-2 py-1 text-left font-mono ${f.path === path ? 'bg-primary-soft text-on-primary-soft' : 'bg-transparent text-text hover:bg-bg-alt'}`}
                  >
                    <FileCode2 size={12} className="shrink-0" /> <span className="truncate">{f.path}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="min-w-0">
              {path ? (
                content.data ? (
                  <pre className="m-0 max-h-[460px] overflow-auto rounded-xl bg-bg-alt p-3 text-xs text-text">
                    <code>{content.data.content}</code>
                  </pre>
                ) : (
                  <Spinner />
                )
              ) : (
                <Empty>Select a file to read it.</Empty>
              )}
            </div>
          </div>
        )}
        {(files.data?.history ?? []).length > 0 && (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-muted">Git history ({files.data!.history.length})</summary>
            <ul className="mt-2 mb-0 list-none p-0 text-xs">
              {files.data!.history.map((c) => (
                <li key={c.sha} className="flex gap-2 py-1">
                  <GitCommitHorizontal size={14} className="shrink-0 text-muted" />
                  <code className="text-muted">{c.sha.slice(0, 8)}</code> <span className="text-text">{c.message}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>

      <div>
        <div className="mb-2 inline-flex overflow-hidden rounded-xl border border-line">
          {(['CODE_REVIEW', 'SECURITY_REVIEW'] as const).map((k) => (
            <button key={k} type="button" onClick={() => setReview(k)} className={`border-0 px-4 py-2 text-sm ${review === k ? 'bg-primary text-on-primary' : 'bg-surface text-muted'}`}>
              {k === 'CODE_REVIEW' ? 'Code review' : 'Security review'}
            </button>
          ))}
        </div>
        <ArtifactView key={review} projectId={project.id} kind={review} latest={project.artifacts[review]} empty="Reviews run after the developers finish." />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ QA */
export function QATab() {
  const { project, reload, ctx } = useProject()
  const { run, busy, error } = useAction()
  return (
    <div>
      {ctx && !ctx.system.execution_available && (
        <div className="mb-4 flex items-start gap-2 rounded-nova border border-line bg-bg-alt p-3 text-sm text-muted">
          <ShieldAlert size={16} className="mt-0.5 shrink-0" />
          <span>{ctx.system.execution_detail} Test reports will say NOT EXECUTED; nothing is ever reported as passed unless it ran.</span>
        </div>
      )}
      <GatePanel project={project} gates={['INSTALL_DEPENDENCIES', 'RUN_TESTS', 'BUG_FIX']} reload={reload} />
      <ErrorBox error={error} />
      {project.actions.includes('run_tests') && (
        <button type="button" className={`${btn.primary} mb-4`} disabled={busy} onClick={() => run(`/projects/${project.id}/run-tests`)}>
          <Play size={16} /> Run the approved test pipeline
        </button>
      )}
      <div className="grid gap-5 xl:grid-cols-2">
        <div>
          <h2 className="mt-0 mb-2 text-base font-semibold text-text">Test report</h2>
          <ArtifactView projectId={project.id} kind="TEST_REPORT" latest={project.artifacts.TEST_REPORT} empty="No test run yet." />
          {project.artifacts.BUG_FIX_PROPOSAL && (
            <div className="mt-5">
              <h2 className="mt-0 mb-2 flex items-center gap-2 text-base font-semibold text-text">
                <Wrench size={16} /> Debugging Agent proposal
              </h2>
              <ArtifactView projectId={project.id} kind="BUG_FIX_PROPOSAL" latest={project.artifacts.BUG_FIX_PROPOSAL} empty="" />
            </div>
          )}
        </div>
        <div>
          <h2 className="mt-0 mb-2 text-base font-semibold text-text">Test plan (Playwright + pytest)</h2>
          <ArtifactView projectId={project.id} kind="TEST_PLAN" latest={project.artifacts.TEST_PLAN} empty="The QA Engineer writes the plan during development." />
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ Bugs */
export function BugsTab() {
  const { project, reload } = useProject()
  const fetcher = useFactoryFetch()
  const bugs = useFactoryQuery<Bug[]>(`/projects/${project.id}/bugs`, 0, stamp(project))
  const [error, setError] = useState<FactoryError | null>(null)
  const sevTone = { critical: 'bad', high: 'bad', medium: 'warn', low: 'neutral' } as const
  return (
    <div>
      <ErrorBox error={error ?? bugs.error} />
      {bugs.loading && !bugs.data ? (
        <Spinner />
      ) : (bugs.data ?? []).length === 0 ? (
        <Empty>No bugs recorded. Reviews and failed QA steps add bugs here automatically.</Empty>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {bugs.data!.map((b) => (
            <li key={b.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={sevTone[b.severity as keyof typeof sevTone] ?? 'neutral'}>{b.severity}</Badge>
                      <Badge>{b.source.replace('_', ' ').toLowerCase()}</Badge>
                      <span className="font-semibold text-text">{b.title}</span>
                    </div>
                    {b.file && <code className="mt-1 block text-xs text-muted">{b.file}</code>}
                  </div>
                  {project.can_edit ? (
                    <select
                      aria-label={`Status of ${b.title}`}
                      className={`${field} w-auto`}
                      value={b.status}
                      onChange={async (e) => {
                        try {
                          await fetcher(`/projects/${project.id}/bugs/${b.id}`, { method: 'PATCH', body: JSON.stringify({ status: e.target.value }) })
                          await bugs.reload()
                          await reload()
                        } catch (err) {
                          setError(err as FactoryError)
                        }
                      }}
                    >
                      <option value="OPEN">Open</option>
                      <option value="FIXED">Fixed</option>
                      <option value="WONT_FIX">Won&apos;t fix</option>
                    </select>
                  ) : (
                    <Badge>{b.status}</Badge>
                  )}
                </div>
                {b.detail && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-muted">Details</summary>
                    <pre className="mt-2 mb-0 max-h-64 overflow-auto rounded-xl bg-bg-alt p-3 text-xs whitespace-pre-wrap text-text">{b.detail}</pre>
                  </details>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ Delivery */
export function DeliveryTab() {
  const { project, reload } = useProject()
  const { run, busy, error } = useAction()
  const fetcher = useFactoryFetch()
  const [dlError, setDlError] = useState<FactoryError | null>(null)
  async function download() {
    setDlError(null)
    try {
      const blob = await fetcher<Blob>(`/projects/${project.id}/delivery/download`)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${project.name.replace(/[^A-Za-z0-9_-]+/g, '-')}-delivery.zip`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setDlError(e as FactoryError)
    }
  }
  return (
    <div>
      <GatePanel project={project} gates={['DELIVERY']} reload={reload} />
      <ErrorBox error={error ?? dlError} />
      <div className="mb-4 flex flex-wrap gap-2">
        {project.actions.includes('prepare_delivery') && (
          <button type="button" className={btn.primary} disabled={busy} onClick={() => run(`/projects/${project.id}/delivery`)}>
            <Rocket size={16} /> {project.artifacts.DELIVERY_REPORT ? 'Regenerate delivery package' : 'Prepare delivery package'}
          </button>
        )}
        {project.artifacts.DELIVERY_REPORT && (
          <button type="button" className={btn.secondary} onClick={download}>
            <Download size={16} /> Download ZIP
          </button>
        )}
      </div>
      <ArtifactView projectId={project.id} kind="DELIVERY_REPORT" latest={project.artifacts.DELIVERY_REPORT} empty="The Release Manager packages source, docs, tests and reports after QA." />
    </div>
  )
}

/* ------------------------------------------------------------------ Deployment */
export function DeploymentTab() {
  const { project, reload } = useProject()
  const files = useFactoryQuery<FileList>(`/projects/${project.id}/files`, 0, stamp(project))
  const deployFiles = (files.data?.files ?? []).map((f) => f.path).filter((p) => /(^|\/)(DEPLOYMENT\.md|docker-compose\.yml|Dockerfile|nginx\.conf)$/.test(p))
  const [path, setPath] = useState('')
  const content = useFactoryQuery<{ content: string }>(path ? `/projects/${project.id}/files/content?path=${encodeURIComponent(path)}` : null)
  return (
    <div>
      <GatePanel project={project} gates={['DEPLOY']} reload={reload} />
      <div className="mb-4 rounded-nova border border-line bg-bg-alt p-3 text-sm text-muted">
        NOVA prepares deployment configuration and records your authorization, but never deploys by itself. Run the steps in DEPLOYMENT.md in your own environment.
      </div>
      <Card>
        <CardTitle>Deployment configuration</CardTitle>
        {deployFiles.length === 0 ? (
          <Empty>The Release Manager writes Dockerfiles, docker-compose.yml and DEPLOYMENT.md with the delivery.</Empty>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap gap-2">
              {deployFiles.map((p) => (
                <button key={p} type="button" onClick={() => setPath(p)} className={`rounded-lg border px-3 py-1 font-mono text-xs ${p === path ? 'border-primary bg-primary-soft text-on-primary-soft' : 'border-line bg-surface text-text'}`}>
                  {p}
                </button>
              ))}
            </div>
            {path && (content.data ? <pre className="m-0 max-h-[480px] overflow-auto rounded-xl bg-bg-alt p-3 text-xs text-text">{content.data.content}</pre> : <Spinner />)}
          </>
        )}
      </Card>
    </div>
  )
}

/* ------------------------------------------------------------------ Activity */
export function ActivityTab() {
  const { project } = useProject()
  const audit = useFactoryQuery<AuditEntry[]>(`/projects/${project.id}/audit`, isBusy(project.job) ? 3000 : 0, stamp(project))
  return (
    <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
      <Card>
        <CardTitle>Audit log</CardTitle>
        {audit.loading && !audit.data ? (
          <Spinner />
        ) : (
          <ol className="m-0 flex max-h-[640px] list-none flex-col overflow-y-auto p-0">
            {(audit.data ?? []).map((e) => (
              <li key={e.id} className="flex gap-3 border-b border-line py-2 text-sm last:border-0">
                <span className="w-24 shrink-0 text-xs text-muted">{when(e.created_at)}</span>
                <span className="min-w-0">
                  <span className="font-medium text-text">{e.action.replace(/^factory\./, '')}</span>{' '}
                  <span className="text-xs text-muted">by {e.actor ?? 'system'}</span>
                  <span className="block text-xs break-all text-muted">{summarize(e.details)}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </Card>
      <Card>
        <CardTitle>Approval history</CardTitle>
        {project.approvals.length === 0 ? (
          <Empty>No decisions yet.</Empty>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {project.approvals.map((a) => (
              <li key={a.id} className="rounded-xl border border-line p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={a.decision === 'APPROVE' ? 'ok' : a.decision === 'REJECT' ? 'bad' : 'warn'}>{a.decision.replace('_', ' ').toLowerCase()}</Badge>
                  <span className="font-medium text-text">{a.gate.replaceAll('_', ' ').toLowerCase()}</span>
                  <span className="text-xs text-muted">{when(a.created_at)}</span>
                </div>
                <div className="mt-1 text-xs text-muted">
                  {a.artifact_kind} v{a.artifact_version} · {shortSha(a.artifact_sha256)} · {a.decided_role}
                </div>
                {a.comment && <p className="mt-1 mb-0 text-xs text-text">{a.comment}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

function summarize(d: Record<string, unknown>) {
  return Object.entries(d)
    .filter(([k]) => k !== 'correlation_id')
    .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join(' · ')
    .slice(0, 220)
}
