import { Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useFactoryQuery, type Project } from '../api'
import { Badge, Card, Empty, ErrorBox, JobBadge, PageHeader, Spinner, StageBadge, btn, field, when } from '../ui'

export function ProjectsPage() {
  const q = useFactoryQuery<Project[]>('/projects', 5000)
  const [filter, setFilter] = useState('')
  const list = (q.data ?? []).filter((p) => `${p.name} ${p.description}`.toLowerCase().includes(filter.toLowerCase()))

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="My projects"
        subtitle="Every app the factory is building for you and your organizations."
        right={
          <Link to="/app/factory/new" className={btn.primary}>
            <Plus size={16} /> New project
          </Link>
        }
      />
      <ErrorBox error={q.error} />
      <div className="relative mb-4 max-w-sm">
        <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
        <input aria-label="Search projects" className={`${field} pl-9`} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search projects" />
      </div>
      {q.loading && !q.data ? (
        <Spinner />
      ) : list.length === 0 ? (
        <Empty>{filter ? 'No project matches your search.' : 'No projects yet.'}</Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((p) => (
            <Link key={p.id} to={`/app/factory/projects/${p.id}`} className="group block">
              <Card className="h-full transition group-hover:-translate-y-0.5 group-hover:border-primary">
                <div className="mb-2 flex items-start justify-between gap-2">
                  <h2 className="m-0 text-base font-semibold text-text">{p.name}</h2>
                  <Badge>{p.role}</Badge>
                </div>
                <p className="mt-0 mb-3 line-clamp-3 text-sm text-muted">{p.description || 'No description.'}</p>
                <div className="flex flex-wrap gap-1.5">
                  <StageBadge stage={p.status} />
                  <JobBadge job={p.job} />
                  {(p.pending_gates ?? []).length > 0 && <Badge tone="warn">Needs approval</Badge>}
                </div>
                <div className="mt-3 text-xs text-muted">
                  {p.platforms.join(' · ')} · updated {when(p.updated_at)}
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
