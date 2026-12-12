import { ArrowLeft, Check } from 'lucide-react'
import { Link, NavLink, Outlet, useOutletContext, useParams } from 'react-router-dom'
import { isBusy, useFactoryQuery, type FactoryContext, type ProjectDetail } from '../api'
import { useFactory } from '../FactoryContext'
import { Badge, ErrorBox, JobBadge, ModeBanner, Spinner, StageBadge } from '../ui'

export interface ProjectOutlet {
  project: ProjectDetail
  reload: () => Promise<void>
  ctx: FactoryContext | null
}

// eslint-disable-next-line react-refresh/only-export-components
export const useProject = () => useOutletContext<ProjectOutlet>()

const TABS = [
  ['', 'Overview'],
  ['requirements', 'Requirements'],
  ['architecture', 'Architecture & UI/UX'],
  ['prototype', 'Prototype'],
  ['development', 'Development & agents'],
  ['qa', 'QA & testing'],
  ['bugs', 'Bugs'],
  ['delivery', 'Delivery'],
  ['deployment', 'Deployment'],
  ['activity', 'Activity & audit'],
] as const

export function ProjectLayout() {
  const { id } = useParams()
  const { ctx } = useFactory()
  // Poll quickly while agents are working, slowly otherwise (another admin may approve meanwhile).
  const q = useFactoryQuery<ProjectDetail>(`/projects/${id}`, (d) => (isBusy(d?.job) ? 1500 : 10000))
  const project = q.data

  if (!project) return q.error ? <ErrorBox error={q.error} /> : <Spinner />
  const reload = q.reload
  const phases = ctx?.phases ?? []
  const current = phases.findIndex((ph) => ph.stages.includes(project.status))

  return (
    <div className="mx-auto max-w-6xl">
      <Link to="/app/factory/projects" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-primary">
        <ArrowLeft size={14} /> Projects
      </Link>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 text-2xl font-bold tracking-tight text-text">{project.name}</h1>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <StageBadge stage={project.status} />
            <JobBadge job={project.job} />
            <Badge>{project.role}</Badge>
            {project.open_bugs > 0 && <Badge tone="bad">{project.open_bugs} open bugs</Badge>}
          </div>
        </div>
      </header>
      <ModeBanner ctx={ctx} />
      {project.job?.status === 'FAILED' && (
        <ErrorBox error={{ message: `${project.job.kind.replace('_', ' ')} failed: ${project.job.error}. The project went back one step so you can retry.` }} />
      )}

      <ol className="mb-5 grid list-none grid-cols-3 gap-2 p-0 sm:grid-cols-7" aria-label="Progress">
        {phases.map((ph, i) => (
          <li key={ph.name} className="flex flex-col gap-1.5">
            <span className={`h-1.5 rounded-full ${i < current ? 'bg-ok' : i === current ? 'bg-gradient-to-r from-primary to-tertiary' : 'bg-line'}`} />
            <span className={`flex items-center gap-1 text-xs ${i === current ? 'font-semibold text-text' : 'text-muted'}`}>
              {i < current && <Check size={12} className="text-ok" />} {ph.name}
            </span>
          </li>
        ))}
      </ol>

      <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-line" aria-label="Project sections">
        {TABS.map(([to, label]) => (
          <NavLink
            key={to}
            to={to ? `/app/factory/projects/${project.id}/${to}` : `/app/factory/projects/${project.id}`}
            end
            className={({ isActive }) =>
              `-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap transition ${isActive ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted hover:text-text'}`
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <Outlet context={{ project, reload, ctx } satisfies ProjectOutlet} />
    </div>
  )
}
