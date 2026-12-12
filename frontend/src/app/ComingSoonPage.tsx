import { Bell, BellRing, CheckCircle2, Clock } from 'lucide-react'
import { featureBySlug } from '../content'
import { useWorkspace } from '../workspace/context'

const ROADMAP: Record<string, string[]> = {
  agents: ['Tool permissions per agent', 'Approval inbox for sensitive actions', 'Scheduled and event-driven runs', 'Full audit trail'],
  teams: ['Invite teammates by email', 'Owner, admin and member roles', 'Shared chats and documents', 'Per-workspace billing'],
}

export function ComingSoonPage({ slug }: { slug: 'agents' | 'teams' }) {
  const f = featureBySlug(slug)!
  const { waitlist, toggleWaitlist } = useWorkspace()
  const joined = waitlist.includes(slug)
  return (
    <div className="page narrow-page soon-page">
      <span className="icon-tile large">
        <f.icon size={30} />
      </span>
      <span className="chip">
        <Clock size={16} /> Coming soon
      </span>
      <h1 className="page-h1">{f.title}</h1>
      <p className="muted lead left">{f.body}</p>
      <section className="card">
        <h2 className="page-h2">What we are building</h2>
        <ul className="check-list">
          {ROADMAP[slug].map((r) => (
            <li key={r}>
              <CheckCircle2 size={18} /> {r}
            </li>
          ))}
        </ul>
      </section>
      <button type="button" className={`btn ${joined ? 'btn-outline' : 'btn-primary btn-glow'}`} onClick={() => toggleWaitlist(slug)} aria-pressed={joined}>
        {joined ? <BellRing size={18} /> : <Bell size={18} />} {joined ? "You're on the waitlist" : 'Notify me when it launches'}
      </button>
    </div>
  )
}
