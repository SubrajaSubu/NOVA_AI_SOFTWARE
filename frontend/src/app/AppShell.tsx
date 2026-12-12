import { AudioLines, BarChart3, Bot, Factory, FolderKanban, LayoutDashboard, LogOut, Menu, MessageSquare, MessageSquarePlus, Settings, Trash2, Users, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useMatch, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { NAVIGATE_EVENT } from '../factory/assistant'
import { Logo } from '../components/Logo'
import { ThemeToggle } from '../components/ThemeToggle'
import { useWorkspace } from '../workspace/context'

const NAV = [
  { to: '/app', label: 'Home', icon: LayoutDashboard, end: true },
  { to: '/app/chat', label: 'Chat', icon: MessageSquare },
  { to: '/app/voice', label: 'Voice mode', icon: AudioLines },
  { to: '/app/factory', label: 'Software Factory', icon: Factory, end: true },
  { to: '/app/factory/projects', label: 'Projects', icon: FolderKanban },
  { to: '/app/agents', label: 'Agents', icon: Bot },
  { to: '/app/teams', label: 'Teams', icon: Users, soon: true },
  { to: '/app/usage', label: 'Usage', icon: BarChart3 },
  { to: '/app/settings', label: 'Settings', icon: Settings },
]

export function AppShell() {
  const { user, mode, signOut } = useAuth()
  const { conversations, deleteConversation } = useWorkspace()
  const navigate = useNavigate()
  const activeId = useMatch('/app/chat/:id')?.params.id
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  // NOVA chat/voice commands ("open the HRMS prototype") ask to open a page.
  useEffect(() => {
    const go = (e: Event) => {
      const to = (e as CustomEvent<string>).detail
      if (typeof to === 'string' && to.startsWith('/app/')) navigate(to)
    }
    window.addEventListener(NAVIGATE_EVENT, go)
    return () => window.removeEventListener(NAVIGATE_EVENT, go)
  }, [navigate])

  return (
    <div className={`shell${open ? ' drawer-open' : ''}`}>
      <header className="shell-topbar">
        <button type="button" className="icon-btn" aria-label="Open navigation" onClick={() => setOpen(true)}>
          <Menu size={20} />
        </button>
        <Logo />
        <ThemeToggle />
      </header>

      <aside className="sidebar" aria-label="App navigation">
        <div className="sidebar-head">
          <Logo />
          <button type="button" className="icon-btn drawer-close" aria-label="Close navigation" onClick={close}>
            <X size={20} />
          </button>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-block new-chat"
          onClick={() => {
            navigate('/app/chat')
            close()
          }}
        >
          <MessageSquarePlus size={18} /> New chat
        </button>
        <nav className="side-nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className="side-link" onClick={close}>
              <n.icon size={18} /> <span>{n.label}</span>
              {n.soon && <span className="soon-tag">Soon</span>}
            </NavLink>
          ))}
        </nav>

        <div className="recent">
          <p className="recent-title">Recent chats</p>
          {conversations.length === 0 && <p className="muted small recent-empty">Your conversations will appear here.</p>}
          <ul>
            {conversations.slice(0, 30).map((c) => (
              <li key={c.id} className={c.id === activeId ? 'active' : ''}>
                <Link to={`/app/chat/${c.id}`} onClick={close} title={c.title}>
                  {c.voice ? <AudioLines size={14} /> : <MessageSquare size={14} />}
                  <span>{c.title}</span>
                </Link>
                <button
                  type="button"
                  className="recent-del"
                  aria-label={`Delete ${c.title}`}
                  onClick={() => {
                    deleteConversation(c.id)
                    if (c.id === activeId) navigate('/app/chat')
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="sidebar-foot">
          {mode === 'demo' && <span className="demo-pill">Demo mode</span>}
          <div className="user-chip">
            <span className="avatar" aria-hidden="true">
              {user?.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="user-meta">
              <strong>{user?.name}</strong>
              <span className="muted small">{user?.email}</span>
            </span>
            <ThemeToggle />
          </div>
          <button
            type="button"
            className="side-link logout"
            onClick={async () => {
              await signOut()
              navigate('/login', { replace: true })
            }}
          >
            <LogOut size={18} /> <span>Log out</span>
          </button>
        </div>
      </aside>
      <div className="scrim" onClick={close} aria-hidden="true" />

      <main className="shell-main">
        <Outlet />
      </main>
    </div>
  )
}
