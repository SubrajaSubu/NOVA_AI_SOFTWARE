import { ArrowRight, ArrowUp, AudioLines, Factory, FileText, FolderKanban, MessageSquare, MessagesSquare, Mic, Plus, ShieldCheck, Sparkles, Square, Volume2, type LucideIcon } from 'lucide-react'
import { useCallback, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { NovaBot } from '../components/bot/NovaBot'
import type { BotState } from '../components/bot/types'
import { isBusy, useFactoryQuery, type Project } from '../factory/api'
import { STAGE_LABEL } from '../factory/ui'
import { briefing, dailyActivity } from '../lib/briefing'
import { GREET_FLAG, greetingLine, relativeTime } from '../lib/util'
import { canListen } from '../lib/voice'
import { FREE_MONTHLY_MESSAGES, useWorkspace } from '../workspace/context'
import { ActivityChart } from './ActivityChart'
import { GreetingOverlay } from './GreetingOverlay'
import { useVoiceSession } from './useVoiceSession'

const PROMPTS = [
  { label: 'Draft an email', text: 'Draft a professional email to reschedule a meeting' },
  { label: 'Plan a trip', text: 'Plan a 3-day trip to Jaipur on a budget' },
  { label: 'Write some code', text: 'Write a Python function to validate an Indian PIN code' },
]

const ACTIONS: { to: string; icon: LucideIcon; title: string; body: string; tone: string; state?: object }[] = [
  { to: '/app/chat', icon: Sparkles, title: 'New chat', body: 'Ask anything, get answers in seconds.', tone: 'violet' },
  { to: '/app/voice', icon: AudioLines, title: 'Voice mode', body: 'Full screen, hands-free conversation.', tone: 'cyan' },
  { to: '/app/chat', icon: FileText, title: 'Ask a document', body: 'Attach a PDF or image and ask about it.', tone: 'amber', state: { attach: true } },
  { to: '/app/factory/new', icon: Factory, title: 'Build an app', body: 'Describe it. The agents design and build it.', tone: 'green' },
]

const STATUS: Record<BotState, string> = { idle: 'Online', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking' }

function Kpi({ to, icon: Icon, label, value, hint, tone, children }: { to: string; icon: LucideIcon; label: string; value: ReactNode; hint: string; tone: string; children?: ReactNode }) {
  return (
    <Link to={to} className="kpi card" data-tone={tone}>
      <span className="kpi-top">
        <span className="kpi-label">{label}</span>
        <span className="tone-tile"><Icon size={18} /></span>
      </span>
      <strong className="kpi-value">{value}</strong>
      {children}
      <span className="muted small">{hint}</span>
    </Link>
  )
}

export function DashboardPage() {
  const { user } = useAuth()
  const { conversations, usage, settings, newConversation, ask: askNova } = useWorkspace()
  const navigate = useNavigate()
  const [greet, setGreet] = useState(() => sessionStorage.getItem(GREET_FLAG) === '1')
  const [question, setQuestion] = useState('')
  const voice = useVoiceSession()
  const projects = useFactoryQuery<Project[]>('/projects', 15000)
  const done = useCallback(() => {
    sessionStorage.removeItem(GREET_FLAG)
    setGreet(false)
  }, [])

  const name = user?.name ?? ''
  const list = projects.data ?? []
  const waiting = list.filter((p) => (p.pending_gates ?? []).length > 0)
  const running = list.filter((p) => isBusy(p.job))
  const days = useMemo(() => dailyActivity(conversations), [conversations])
  const weekTotal = days.reduce((n, d) => n + d.count, 0)
  const projectHint = projects.data ? (running.length ? `${running.length} in progress now` : 'In the Software Factory') : projects.error ? 'Factory is offline' : 'Loading…'

  function ask(e: FormEvent) {
    e.preventDefault()
    const prompt = question.trim()
    if (!prompt) return
    const id = newConversation()
    void askNova(id, prompt)
    navigate(`/app/chat/${id}`)
  }

  function tapNova() {
    if (voice.state !== 'idle') return voice.interrupt()
    voice.say(briefing({ name, waiting: waiting.map((p) => p.name), running: running.length, messagesLeft: Math.max(0, FREE_MONTHLY_MESSAGES - usage.messages) }))
  }

  return (
    <div className="page dash">
      {greet && <GreetingOverlay name={name} voice={settings.voiceGreeting} voiceURI={settings.voiceURI} onDone={done} />}

      <section className="stage" data-state={voice.state}>
        {/* One 3D scene at a time: the welcome screen has its own. */}
        {!greet && <NovaBot state={voice.state} levelRef={voice.level} className="stage-bot" />}
        <button type="button" className="stage-tap" onClick={tapNova} aria-label={voice.state === 'idle' ? 'Hear your briefing from Nova' : 'Stop Nova'}>
          <span className="stage-tip">{voice.state === 'idle' ? <><Volume2 size={15} /> Tap Nova for your briefing</> : <><Square size={13} /> Tap to stop</>}</span>
        </button>

        <div className="stage-copy">
          <p className="stage-status"><span className="hud-dot" /> Nova · {STATUS[voice.state]}</p>
          <h1>{greetingLine(name)}</h1>
          <div className="stage-caption" aria-live="polite">
            {voice.heard && <p className="stage-heard">“{voice.heard}”</p>}
            {voice.state !== 'listening' && <p>{voice.reply || (voice.state === 'thinking' ? 'One moment…' : 'What would you like to do today? Type it, or talk to me.')}</p>}
            {voice.error && <p className="stage-error" role="alert">{voice.error}</p>}
          </div>
          <form className="stage-ask" onSubmit={ask}>
            <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask Nova anything" aria-label="Ask Nova" />
            <button
              type="button"
              className={`stage-mic ${voice.state}`}
              onClick={voice.toggle}
              disabled={!canListen()}
              title={canListen() ? undefined : 'Voice input needs Chrome or Edge'}
              aria-label={voice.state === 'idle' ? 'Talk to Nova' : 'Stop talking'}
            >
              {voice.state === 'idle' ? <Mic size={19} /> : <Square size={16} />}
            </button>
            <button type="submit" className="stage-send" disabled={!question.trim()} aria-label="Send to chat">
              <ArrowUp size={19} />
            </button>
          </form>
          <div className="chip-row">
            {PROMPTS.map((p) => (
              <button key={p.label} type="button" className="stage-chip" title={p.text} onClick={() => navigate('/app/chat', { state: { prompt: p.text } })}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="kpi-grid" aria-label="Overview">
        <Kpi to="/app/usage" icon={MessageSquare} tone="violet" label="Messages this month" value={usage.messages} hint={`of ${FREE_MONTHLY_MESSAGES} on the Free plan`}>
          <span className="meter">
            <span style={{ width: `${Math.min(100, (usage.messages / FREE_MONTHLY_MESSAGES) * 100)}%` }} />
          </span>
        </Kpi>
        <Kpi to="/app/chat" icon={MessagesSquare} tone="cyan" label="Conversations" value={conversations.length} hint={conversations[0] ? `Last one ${relativeTime(conversations[0].updatedAt)}` : 'Start your first one'} />
        <Kpi to="/app/factory/projects" icon={FolderKanban} tone="green" label="Projects" value={projects.data ? list.length : '—'} hint={projectHint} />
        <Kpi to="/app/factory" icon={ShieldCheck} tone="amber" label="Waiting for approval" value={projects.data ? waiting.length : '—'} hint={projects.data ? (waiting.length ? 'Needs your decision' : 'You are all caught up') : projectHint} />
      </section>

      <section>
        <h2 className="page-h2">Quick actions</h2>
        <div className="quick-grid">
          {ACTIONS.map((a) => (
            <Link key={a.title} to={a.to} state={a.state} className="quick card-link card" data-tone={a.tone}>
              <span className="tone-tile large"><a.icon size={22} /></span>
              <strong>{a.title}</strong>
              <span className="muted small">{a.body}</span>
              <ArrowRight size={18} className="quick-go" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>

      <div className="dash-cols">
        <section className="card">
          <div className="card-head">
            <h2 className="page-h2">Recent conversations</h2>
            <Link to="/app/chat" className="link small">New chat</Link>
          </div>
          {conversations.length === 0 ? (
            <p className="dash-empty"><MessagesSquare size={22} /> Your conversations will appear here. Ask Nova something to begin.</p>
          ) : (
            <ul className="conv-list">
              {conversations.slice(0, 5).map((c) => (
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
            <h2 className="page-h2">Messages, last 7 days</h2>
            <span className="muted small">{weekTotal} total</span>
          </div>
          <ActivityChart days={days} />
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h2 className="page-h2">Your projects</h2>
          <Link to="/app/factory/projects" className="link small">All projects</Link>
        </div>
        {projects.error && !projects.data ? (
          <p className="dash-empty"><Factory size={22} /> The Software Factory is not reachable. Chat and voice still work.</p>
        ) : list.length === 0 ? (
          <p className="dash-empty">
            <Factory size={22} /> {projects.loading ? 'Loading your projects…' : 'No projects yet. Describe an app and the agents will plan it.'}
            {!projects.loading && <Link to="/app/factory/new" className="btn btn-outline btn-sm"><Plus size={16} /> New project</Link>}
          </p>
        ) : (
          <ul className="proj-grid">
            {[...waiting, ...list.filter((p) => !waiting.includes(p))].slice(0, 3).map((p) => (
              <li key={p.id}>
                <Link to={`/app/factory/projects/${p.id}`} className="proj">
                  <strong className="conv-title">{p.name}</strong>
                  <span className="muted small">{STAGE_LABEL[p.status] ?? p.status}</span>
                  {(p.pending_gates ?? []).length > 0 ? (
                    <span className="proj-flag warn"><ShieldCheck size={14} /> Needs your approval</span>
                  ) : isBusy(p.job) ? (
                    <span className="proj-flag"><span className="hud-dot" /> Agents working</span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
