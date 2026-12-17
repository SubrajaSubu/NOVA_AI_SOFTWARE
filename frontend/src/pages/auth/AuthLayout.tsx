import type { ReactNode } from 'react'
import { Logo } from '../../components/Logo'
import { ThemeToggle } from '../../components/ThemeToggle'
import { NovaBot } from '../../components/bot/NovaBot'
import { useAuth } from '../../auth/context'

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const { mode } = useAuth()
  return (
    <div className="auth">
      <div className="auth-form-side">
        <div className="auth-top">
          <Logo />
          <ThemeToggle />
        </div>
        <div className="auth-form-wrap">
          <h1>{title}</h1>
          <p className="muted">{subtitle}</p>
          {mode === 'demo' && (
            <p className="notice" role="note">
              <strong>Demo mode.</strong> Accounts are stored only in this browser until Supabase is connected.
            </p>
          )}
          {children}
        </div>
        <p className="muted small auth-legal">By continuing you agree to the Nova AI terms and privacy policy.</p>
      </div>
      <aside className="auth-visual" aria-hidden="false">
        <NovaBot className="auth-bot" />
        <div className="hud-caption">
          <span className="hud-dot" /> NOVA CORE · ONLINE
        </div>
        <blockquote>
          “Good evening. All systems are online. How can I help you today?”
          <span>— Nova, your AI assistant</span>
        </blockquote>
      </aside>
    </div>
  )
}
