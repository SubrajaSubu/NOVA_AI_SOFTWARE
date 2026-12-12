import { Menu, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { Logo } from './Logo'
import { ThemeToggle } from './ThemeToggle'

const links = [
  { id: 'features', label: 'Features' },
  { id: 'pricing', label: 'Pricing' },
  { id: 'faq', label: 'FAQ' },
]

export function NavBar() {
  const [open, setOpen] = useState(false)
  const { user } = useAuth()
  const authButtons = user ? (
    <Link to="/app" className="btn btn-primary btn-sm">
      Open app
    </Link>
  ) : (
    <>
      <Link to="/login" className="btn btn-text btn-sm nav-login">
        Log in
      </Link>
      <Link to="/signup" className="btn btn-primary btn-sm">
        Get started
      </Link>
    </>
  )
  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <Logo />
        <nav className="nav-links" aria-label="Main">
          {links.map((l) => (
            <Link key={l.id} to={`/#${l.id}`} className="nav-link">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="nav-actions">
          <ThemeToggle />
          <span className="nav-auth">{authButtons}</span>
          <button
            type="button"
            className="icon-btn menu-btn"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>
      {open && (
        <nav className="mobile-menu" aria-label="Mobile">
          {links.map((l) => (
            <Link key={l.id} to={`/#${l.id}`} className="nav-link" onClick={() => setOpen(false)}>
              {l.label}
            </Link>
          ))}
          <div className="mobile-auth">{authButtons}</div>
        </nav>
      )}
    </header>
  )
}
