import { AlertTriangle, CheckCircle2, CircleDashed, Loader2, ShieldAlert, XCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { FactoryContext, Job } from './api'

export const STAGE_LABEL: Record<string, string> = {
  REQUIREMENTS: 'Requirements',
  ANALYSIS: 'Analysing requirements',
  REQUIREMENTS_REVIEW: 'Requirements review',
  ARCHITECTURE: 'Designing architecture',
  ARCHITECTURE_REVIEW: 'Architecture review',
  PROTOTYPE: 'Building prototype',
  PROTOTYPE_REVIEW: 'Prototype review',
  DEVELOPMENT_APPROVAL: 'Awaiting code authorization',
  DEVELOPMENT: 'Developing',
  QA_READY: 'Ready for QA',
  QA_EXECUTION: 'Running tests',
  BUG_FIX_REVIEW: 'Bug fix review',
  FIXING: 'Applying fix',
  QA_DONE: 'QA complete',
  DELIVERY_PREP: 'Packaging delivery',
  DELIVERY_REVIEW: 'Delivery review',
  RELEASE: 'Released',
  DEPLOY_AUTHORIZED: 'Deployment authorized',
}

export const shortSha = (sha?: string | null) => (sha ? sha.slice(0, 12) : '—')

export function when(iso: string | null | undefined) {
  if (!iso) return ''
  // The server stores UTC; SQLite returns it without a zone, which browsers would read as local time.
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`)
  const s = (Date.now() - d.getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return d.toLocaleDateString()
}

export function money(v: number | null | undefined) {
  if (v === null || v === undefined) return 'unpriced'
  return v < 0.01 && v > 0 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-nova border border-line bg-surface p-5 shadow-sm ${className}`}>{children}</section>
}

export function CardTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="m-0 text-base font-semibold text-text">{children}</h2>
      {right}
    </div>
  )
}

export function PageHeader({ title, subtitle, right }: { title: ReactNode; subtitle?: ReactNode; right?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="m-0 text-2xl font-bold tracking-tight text-text sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 mb-0 text-sm text-muted">{subtitle}</p>}
      </div>
      {right}
    </header>
  )
}

const TONES = {
  neutral: 'bg-bg-alt text-muted border-line',
  info: 'bg-primary-soft text-on-primary-soft border-transparent',
  ok: 'bg-ok/12 text-ok border-ok/30',
  warn: 'bg-amber-500/12 text-amber-600 border-amber-500/30',
  bad: 'bg-danger/12 text-danger border-danger/30',
} as const

export function Badge({ tone = 'neutral', children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONES[tone]}`}>{children}</span>
}

export function StageBadge({ stage }: { stage: string }) {
  const tone = stage.endsWith('_REVIEW') || stage === 'DEVELOPMENT_APPROVAL' ? 'warn' : stage === 'RELEASE' || stage === 'DEPLOY_AUTHORIZED' || stage === 'QA_DONE' ? 'ok' : 'info'
  return <Badge tone={tone}>{STAGE_LABEL[stage] ?? stage}</Badge>
}

export function JobBadge({ job }: { job: Job | null | undefined }) {
  if (!job) return null
  if (job.status === 'RUNNING' || job.status === 'QUEUED')
    return (
      <Badge tone="info">
        <Loader2 size={12} className="animate-spin" /> {job.progress || job.status.toLowerCase()}
      </Badge>
    )
  if (job.status === 'FAILED')
    return (
      <Badge tone="bad">
        <XCircle size={12} /> {job.kind.toLowerCase().replace('_', ' ')} failed
      </Badge>
    )
  return null
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 p-6 text-sm text-muted" role="status">
      <Loader2 size={16} className="animate-spin" /> {label}
    </div>
  )
}

export function Empty({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-nova border border-dashed border-line p-8 text-center text-sm text-muted">
      {icon ?? <CircleDashed size={22} />}
      <div>{children}</div>
    </div>
  )
}

export function ErrorBox({ error }: { error: { message: string } | null | undefined }) {
  if (!error) return null
  return (
    <div role="alert" className="mb-4 flex items-start gap-2 rounded-nova border border-danger/30 bg-danger/10 p-3 text-sm text-danger">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" /> <span>{error.message}</span>
    </div>
  )
}

export function ModeBanner({ ctx }: { ctx: FactoryContext | null }) {
  if (!ctx) return null
  const s = ctx.system
  return (
    <div className="mb-5 flex flex-wrap gap-2 text-xs">
      {s.offline ? (
        <Badge tone="warn">
          <ShieldAlert size={12} /> Offline template mode: no AI provider connected, output is generic
        </Badge>
      ) : s.error ? (
        <Badge tone="bad">
          <AlertTriangle size={12} /> {s.error}
        </Badge>
      ) : (
        <Badge tone="ok">
          <CheckCircle2 size={12} /> {s.provider} · {s.model}
        </Badge>
      )}
      <Badge tone={s.execution_available ? 'ok' : 'neutral'}>
        {s.execution_available ? `Sandbox: ${s.execution_mode}` : 'Code execution disabled (tests are not run)'}
      </Badge>
    </div>
  )
}

export const btn = {
  primary:
    'inline-flex items-center justify-center gap-2 rounded-xl border-0 bg-primary px-4 py-2 text-sm font-semibold text-on-primary shadow-sm transition hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed',
  secondary:
    'inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium text-text transition hover:bg-bg-alt disabled:opacity-50 disabled:cursor-not-allowed',
  danger:
    'inline-flex items-center justify-center gap-2 rounded-xl border border-danger/40 bg-transparent px-4 py-2 text-sm font-medium text-danger transition hover:bg-danger/10 disabled:opacity-50 disabled:cursor-not-allowed',
}

export const field =
  'w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-text outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/25'
