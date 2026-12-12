import { CheckCircle2, Fingerprint, MessageSquareWarning, ShieldCheck, ThumbsDown, ThumbsUp, X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Markdown } from '../app/Markdown'
import { useFactoryFetch, useFactoryQuery, type Artifact, type ArtifactMeta, type FactoryError, type GateState, type ProjectDetail } from './api'
import { Badge, Card, Empty, ErrorBox, Spinner, btn, field, shortSha, when } from './ui'

/** Shows the gates relevant to a page, with the decision form for owners/admins when a gate is open. */
export function GatePanel({ project, gates, reload }: { project: ProjectDetail; gates: string[]; reload: () => void }) {
  const states = project.gates.filter((g) => gates.includes(g.gate))
  // ?decide=GATE (from a NOVA chat/voice command) opens the review dialog; the decision still needs a click.
  const [params, setParams] = useSearchParams()
  const asked = params.get('decide')
  const [open, setOpenState] = useState<GateState | null>(
    () => (project.can_approve && project.pending_gates.includes(asked ?? '') && states.find((g) => g.gate === asked)) || null,
  )
  const setOpen = (g: GateState | null) => {
    setOpenState(g)
    if (!g && asked) setParams((p) => (p.delete('decide'), p), { replace: true })
  }
  return (
    <div className="mb-5 flex flex-col gap-3">
      {states.map((g) => {
        const pending = project.pending_gates.includes(g.gate)
        return (
          <div
            key={g.gate}
            className={`flex flex-wrap items-center gap-3 rounded-nova border p-4 ${pending ? 'border-amber-500/50 bg-amber-500/8' : g.approved ? 'border-ok/30 bg-ok/6' : 'border-line bg-surface'}`}
          >
            <span className={`grid size-9 place-items-center rounded-xl ${g.approved ? 'bg-ok/15 text-ok' : pending ? 'bg-amber-500/15 text-amber-600' : 'bg-bg-alt text-muted'}`}>
              {g.approved ? <CheckCircle2 size={18} /> : <ShieldCheck size={18} />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-text">{g.label}</div>
              <div className="text-xs text-muted">
                {g.approved
                  ? `Approved for ${g.subject?.kind} v${g.subject?.version} · ${shortSha(g.subject?.sha256)}`
                  : g.stale
                    ? 'Earlier approval no longer applies: the artifact changed.'
                    : pending
                      ? `Waiting for an owner or admin · ${g.subject?.kind} v${g.subject?.version} · ${shortSha(g.subject?.sha256)}`
                      : g.last_decision
                        ? `Last decision: ${g.last_decision.decision.replace('_', ' ').toLowerCase()} ${when(g.last_decision.created_at)}`
                        : 'Not reached yet'}
              </div>
            </div>
            {pending && project.can_approve && (
              <button type="button" className={btn.primary} onClick={() => setOpen(g)}>
                Review &amp; decide
              </button>
            )}
            {pending && !project.can_approve && <Badge tone="warn">Owner or admin approval needed</Badge>}
          </div>
        )
      })}
      {open && <DecisionDialog project={project} gate={open} onClose={() => setOpen(null)} onDone={reload} />}
    </div>
  )
}

function DecisionDialog({ project, gate, onClose, onDone }: { project: ProjectDetail; gate: GateState; onClose: () => void; onDone: () => void }) {
  const fetcher = useFactoryFetch()
  const [comment, setComment] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<FactoryError | null>(null)
  const subject = gate.subject!

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function decide(decision: 'APPROVE' | 'REQUEST_CHANGES' | 'REJECT', e?: FormEvent) {
    e?.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await fetcher(`/projects/${project.id}/decisions`, {
        method: 'POST',
        body: JSON.stringify({ gate: gate.gate, decision, artifact_sha256: subject.sha256, comment }),
      })
      onDone()
      onClose()
    } catch (err) {
      setError(err as FactoryError)
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/45 p-4 backdrop-blur-sm" role="presentation" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={gate.label}
        className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6 shadow-nova"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => decide('APPROVE', e)}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="m-0 text-lg font-bold text-text">{gate.label}</h2>
            <p className="mt-1 mb-0 text-sm text-muted">{project.name}</p>
          </div>
          <button type="button" aria-label="Close" className="rounded-lg border-0 bg-transparent p-1 text-muted hover:bg-bg-alt" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="mb-4 rounded-xl bg-bg-alt p-3 text-sm">
          <div className="flex items-center gap-2 font-medium text-text">
            <Fingerprint size={16} /> {subject.kind} version {subject.version}
          </div>
          <code className="mt-1 block text-xs break-all text-muted">sha256 {subject.sha256}</code>
          {subject.parts && (
            <ul className="mt-2 mb-0 pl-5 text-xs text-muted">
              {subject.parts.map((p) => (
                <li key={p.kind}>
                  {p.kind} v{p.version} · {shortSha(p.sha256)}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 mb-0 text-xs text-muted">Your decision is tied to this exact version. If it changes, the approval stops counting.</p>
        </div>
        {gate.action_gate && (
          <p className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-text">
            {gate.gate === 'GENERATE_PRODUCTION_CODE' && 'Authorizes the AI developers to write production code from the approved prototype.'}
            {gate.gate === 'INSTALL_DEPENDENCIES' && 'Allows installing the generated dependency manifests inside the sandbox (network on, for installs only).'}
            {gate.gate === 'RUN_TESTS' && 'Allows building and running the generated code and tests inside the sandbox.'}
            {gate.gate === 'DEPLOY' && 'Records your deployment authorization. NOVA never deploys by itself.'}
          </p>
        )}
        <label className="mb-3 block">
          <span className="mb-1 block text-sm font-medium text-text">{gate.action_gate ? 'Note (optional)' : 'Comment (required to request changes or reject)'}</span>
          <textarea className={`${field} min-h-20`} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={5000} />
        </label>
        <label className="mb-4 flex items-start gap-2 text-sm text-text">
          <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          <span>
            I reviewed {subject.kind} v{subject.version} and I am authorized to decide for this organization.
          </span>
        </label>
        <ErrorBox error={error} />
        <div className="flex flex-wrap justify-end gap-2">
          {!gate.action_gate && (
            <>
              <button type="button" className={btn.danger} disabled={busy || !comment.trim()} onClick={() => decide('REJECT')}>
                <ThumbsDown size={16} /> Reject
              </button>
              <button type="button" className={btn.secondary} disabled={busy || !comment.trim()} onClick={() => decide('REQUEST_CHANGES')}>
                <MessageSquareWarning size={16} /> Request changes
              </button>
            </>
          )}
          <button type="submit" className={btn.primary} disabled={busy || !confirmed}>
            <ThumbsUp size={16} /> {gate.action_gate ? 'Authorize' : 'Approve'}
          </button>
        </div>
      </form>
    </div>
  )
}

/** Renders the chosen version of an artifact kind as formatted Markdown. */
export function ArtifactView({ projectId, kind, latest, empty }: { projectId: string; kind: string; latest?: ArtifactMeta; empty: string }) {
  const versions = useFactoryQuery<ArtifactMeta[]>(latest ? `/projects/${projectId}/artifacts?kind=${kind}` : null, 0, latest?.id)
  const [selected, setSelected] = useState<string>('')
  const id = selected || latest?.id || ''
  const art = useFactoryQuery<Artifact>(id ? `/projects/${projectId}/artifacts/${id}` : null)
  useEffect(() => setSelected(''), [latest?.id])
  if (!latest) return <Empty>{empty}</Empty>
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span className="inline-flex items-center gap-1">
          <Fingerprint size={14} /> sha256 {shortSha(art.data?.sha256)}
        </span>
        {(versions.data?.length ?? 0) > 1 && (
          <label className="inline-flex items-center gap-2">
            Version
            <select className={`${field} w-auto py-1`} value={id} onChange={(e) => setSelected(e.target.value)}>
              {versions.data!.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.version}
                  {v.id === latest.id ? ' (latest)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {art.loading && !art.data ? <Spinner /> : art.data ? <Markdown text={art.data.markdown} /> : <ErrorBox error={art.error} />}
    </Card>
  )
}

export function useArtifactData<T>(projectId: string, meta?: ArtifactMeta) {
  return useFactoryQuery<Artifact & { data: T }>(meta ? `/projects/${projectId}/artifacts/${meta.id}` : null)
}
