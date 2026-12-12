import { ArrowRight, AudioLines, Bot, FileText, MessageSquare, Sparkles, Users } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { NovaOrb } from '../components/orb/NovaOrb'
import { GREET_FLAG, greetingLine, relativeTime } from '../lib/util'
import { FREE_MONTHLY_MESSAGES, useWorkspace } from '../workspace/context'
import { GreetingOverlay } from './GreetingOverlay'

const PROMPTS = [
  'Draft a professional email to reschedule a meeting',
  'Explain vector databases like I am new to AI',
  'Plan a 3-day trip to Jaipur on a budget',
  'Write a Python function to validate an Indian PIN code',
]

export function DashboardPage() {
  const { user } = useAuth()
  const { conversations, usage, settings, waitlist } = useWorkspace()
  const navigate = useNavigate()
  const [greet, setGreet] = useState(() => sessionStorage.getItem(GREET_FLAG) === '1')
  const done = useCallback(() => {
    sessionStorage.removeItem(GREET_FLAG)
    setGreet(false)
  }, [])
  const name = user?.name ?? ''

  return (
    <div className="page">
      {greet && <GreetingOverlay name={name} voice={settings.voiceGreeting} voiceURI={settings.voiceURI} onDone={done} />}

      <section className="dash-hero">
        <div className="dash-hero-text">
          <p className="eyebrow">Nova workspace</p>
          <h1>{greetingLine(name)}</h1>
          <p className="muted lead left">What would you like to do today?</p>
          <div className="btn-row">
            <Link to="/app/chat" className="btn btn-primary btn-glow">
              <MessageSquare size={18} /> Start a chat
            </Link>
            <Link to="/app/voice" className="btn btn-outline">
              <AudioLines size={18} /> Talk to Nova
            </Link>
          </div>
        </div>
        <Link to="/app/voice" className="dash-orb" aria-label="Open voice mode">
          <NovaOrb />
          <span className="hud-caption">
            <span className="hud-dot" /> TAP TO TALK
          </span>
        </Link>
      </section>

      <section>
        <h2 className="page-h2">Quick actions</h2>
        <div className="quick-grid">
          <Link to="/app/chat" className="quick card-link card">
            <span className="icon-tile"><Sparkles size={20} /></span>
            <strong>New chat</strong>
            <span className="muted small">Ask anything, get answers in seconds.</span>
          </Link>
          <Link to="/app/voice" className="quick card-link card">
            <span className="icon-tile"><AudioLines size={20} /></span>
            <strong>Voice mode</strong>
            <span className="muted small">Talk hands-free and hear replies.</span>
          </Link>
          <Link to="/app/chat" state={{ attach: true }} className="quick card-link card">
            <span className="icon-tile"><FileText size={20} /></span>
            <strong>Ask a document</strong>
            <span className="muted small">Attach a PDF or image and ask about it.</span>
          </Link>
          <Link to="/app/agents" className="quick card-link card soon">
            <span className="icon-tile"><Bot size={20} /></span>
            <strong>Agents <span className="soon-tag">Soon</span></strong>
            <span className="muted small">{waitlist.includes('agents') ? "You're on the waitlist." : 'Automate tasks with guardrails.'}</span>
          </Link>
        </div>
      </section>

      <div className="dash-cols">
        <section className="card">
          <div className="card-head">
            <h2 className="page-h2">Recent conversations</h2>
            <Link to="/app/chat" className="link small">New chat</Link>
          </div>
          {conversations.length === 0 ? (
            <div className="empty-mini">
              <p className="muted">No conversations yet. Try one of these:</p>
              <div className="chip-row">
                {PROMPTS.map((p) => (
                  <button key={p} type="button" className="chip chip-link" onClick={() => navigate('/app/chat', { state: { prompt: p } })}>
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ul className="conv-list">
              {conversations.slice(0, 6).map((c) => (
                <li key={c.id}>
                  <Link to={`/app/chat/${c.id}`}>
                    {c.voice ? <AudioLines size={16} /> : <MessageSquare size={16} />}
                    <span className="conv-title">{c.title}</span>
                    <span className="muted small">{relativeTime(c.updatedAt)}</span>
                    <ArrowRight size={16} className="muted" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2 className="page-h2">This month</h2>
            <Link to="/app/usage" className="link small">Details</Link>
          </div>
          <div className="stat-row">
            <div className="stat">
              <strong>{usage.messages}</strong>
              <span className="muted small">messages</span>
            </div>
            <div className="stat">
              <strong>{conversations.length}</strong>
              <span className="muted small">conversations</span>
            </div>
          </div>
          <div className="meter" aria-label={`${usage.messages} of ${FREE_MONTHLY_MESSAGES} free messages used`}>
            <span style={{ width: `${Math.min(100, (usage.messages / FREE_MONTHLY_MESSAGES) * 100)}%` }} />
          </div>
          <p className="muted small">
            {usage.messages} / {FREE_MONTHLY_MESSAGES} on the Free plan
          </p>
          <div className="coming-row">
            <Users size={16} /> <span className="small">Team workspaces are coming soon.</span>
            <Link to="/app/teams" className="link small">Learn more</Link>
          </div>
        </section>
      </div>
    </div>
  )
}
