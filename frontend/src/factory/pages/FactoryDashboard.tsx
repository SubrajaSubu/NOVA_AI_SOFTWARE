import { ArrowRight, Bot, CircleDollarSign, Factory, FolderKanban, Plus, ShieldCheck, Workflow } from 'lucide-react'
import { Link } from 'react-router-dom'
import { isBusy, useFactoryQuery, type Project, type Usage } from '../api'
import { useFactory } from '../FactoryContext'
import { Badge, Card, CardTitle, Empty, ErrorBox, JobBadge, ModeBanner, PageHeader, Spinner, StageBadge, btn, money, when } from '../ui'

export function FactoryDashboard() {
  const { ctx, error: ctxError } = useFactory()
  const projects = useFactoryQuery<Project[]>('/projects', 5000)
  const usage = useFactoryQuery<Usage>('/usage')
  const list = projects.data ?? []
  const pending = list.filter((p) => (p.pending_gates ?? []).length > 0)
  const running = list.filter((p) => isBusy(p.job))

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={
          <span className="inline-flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-primary to-tertiary text-on-primary">
              <Factory size={22} />
            </span>
            Software Factory
          </span>
        }
        subtitle="Describe an app. NOVA's 17-agent team analyses, designs, prototypes, builds, tests and packages it, with your approval at every gate."
        right={
          <Link to="/app/factory/new" className={btn.primary}>
            <Plus size={16} /> New project
          </Link>
        }
      />
      <ErrorBox error={ctxError ?? projects.error} />
      <ModeBanner ctx={ctx} />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={<FolderKanban size={18} />} label="Projects" value={list.length} />
        <Stat icon={<ShieldCheck size={18} />} label="Waiting for approval" value={pending.length} tone={pending.length ? 'warn' : undefined} />
        <Stat icon={<Workflow size={18} />} label="Agents working" value={running.length} />
        <Stat icon={<CircleDollarSign size={18} />} label="AI cost (all time)" value={usage.data ? money(usage.data.totals.cost_usd) : '—'} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        <Card>
          <CardTitle right={<Link to="/app/factory/projects" className="text-sm text-primary">All projects</Link>}>Recent projects</CardTitle>
          {projects.loading && !projects.data ? (
            <Spinner />
          ) : list.length === 0 ? (
            <Empty>
              No projects yet. <Link to="/app/factory/new" className="text-primary underline">Describe your first app</Link>.
            </Empty>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {list.slice(0, 6).map((p) => (
                <li key={p.id}>
                  <Link to={`/app/factory/projects/${p.id}`} className="group flex items-center gap-3 rounded-xl border border-line p-3 transition hover:border-primary hover:bg-bg-alt">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-text">{p.name}</div>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        <StageBadge stage={p.status} />
                        <JobBadge job={p.job} />
                      </div>
                    </div>
                    <span className="text-xs text-muted">{when(p.updated_at)}</span>
                    <ArrowRight size={16} className="text-muted transition group-hover:translate-x-0.5 group-hover:text-primary" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle>Pending approvals</CardTitle>
          {pending.length === 0 ? (
            <Empty icon={<ShieldCheck size={22} />}>Nothing is waiting for you.</Empty>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {pending.map((p) => (
                <li key={p.id}>
                  <Link to={`/app/factory/projects/${p.id}`} className="flex items-center justify-between gap-2 rounded-xl bg-amber-500/8 p-3 text-sm transition hover:bg-amber-500/15">
                    <span className="truncate font-medium text-text">{p.name}</span>
                    <span className="flex flex-wrap gap-1">
                      {(p.pending_gates ?? []).map((g) => (
                        <Badge key={g} tone="warn">{ctx?.gates.find((x) => x.gate === g)?.label ?? g}</Badge>
                      ))}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 mb-0 text-xs text-muted">Only organization owners and admins can approve. Every approval is tied to the exact version (SHA-256) you reviewed.</p>
        </Card>
      </div>

      <Card className="mt-5">
        <CardTitle right={<Link to="/app/agents" className="text-sm text-primary">Agent monitor</Link>}>Your AI team</CardTitle>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {(ctx?.agents ?? []).map((a) => (
            <div key={a.name} className="flex items-start gap-3 rounded-xl border border-line p-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-on-primary-soft">
                <Bot size={16} />
              </span>
              <span>
                <span className="block text-sm font-semibold text-text">{a.name}</span>
                <span className="block text-xs text-muted">{a.role}</span>
              </span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

function Stat({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: React.ReactNode; tone?: 'warn' }) {
  return (
    <div className={`rounded-nova border bg-surface p-4 ${tone === 'warn' ? 'border-amber-500/40' : 'border-line'}`}>
      <div className="flex items-center gap-2 text-xs font-medium text-muted">
        {icon} {label}
      </div>
      <div className="mt-2 text-2xl font-bold text-text">{value}</div>
    </div>
  )
}
