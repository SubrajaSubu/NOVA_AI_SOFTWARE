import { Check, Loader2, Sparkles } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { AuthLayout } from './AuthLayout'
import { GREET_FLAG } from '../../lib/util'
import { PasswordField } from './PasswordField'

function strength(pw: string) {
  let s = 0
  if (pw.length >= 8) s++
  if (pw.length >= 12) s++
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++
  if (/\d/.test(pw)) s++
  if (/[^A-Za-z0-9]/.test(pw)) s++
  return Math.min(4, s)
}
const LABELS = ['Too short', 'Weak', 'Okay', 'Good', 'Strong']

export function SignupPage() {
  const { user, signUp } = useAuth()
  const navigate = useNavigate()
  const plan = useSearchParams()[0].get('plan')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const score = password ? strength(password) : -1

  if (user && !busy) return <Navigate to="/app" replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (name.trim().length < 2) return setError('Please enter your name.')
    if (password.length < 8) return setError('Use at least 8 characters for your password.')
    if (password !== confirm) return setError('The passwords do not match.')
    setBusy(true)
    try {
      const { needsConfirmation } = await signUp(name, email, password)
      if (needsConfirmation) {
        setSent(true)
        setBusy(false)
        return
      }
      sessionStorage.setItem(GREET_FLAG, '1')
      navigate('/app', { replace: true })
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  if (sent)
    return (
      <AuthLayout title="Check your email" subtitle={`We sent a confirmation link to ${email}.`}>
        <p>Open the link to activate your account, then log in.</p>
        <Link to="/login" className="btn btn-primary btn-block">
          Go to log in
        </Link>
      </AuthLayout>
    )

  return (
    <AuthLayout
      title="Create your account"
      subtitle={plan ? `Start with the ${plan} plan. You can change plans any time.` : 'Free forever. No card needed.'}
    >
      <form onSubmit={submit} className="auth-form">
        <div className="field">
          <label htmlFor="name">Full name</label>
          <input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required autoFocus />
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </div>
        <PasswordField id="password" label="Password" value={password} onChange={setPassword} autoComplete="new-password" minLength={8} />
        {score >= 0 && (
          <div className="strength" data-score={score} aria-live="polite">
            <div className="strength-bar">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={i < Math.max(1, score) ? 'on' : ''} />
              ))}
            </div>
            <span className="small muted">{LABELS[password.length < 8 ? 0 : score]}</span>
          </div>
        )}
        <PasswordField id="confirm" label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        {confirm && password === confirm && (
          <p className="form-info small">
            <Check size={14} /> Passwords match
          </p>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary btn-block btn-glow" disabled={busy}>
          {busy ? <Loader2 size={18} className="spin" /> : <Sparkles size={18} />} Create account
        </button>
      </form>
      <p className="auth-switch">
        Already have an account? <Link to="/login">Log in</Link>
      </p>
    </AuthLayout>
  )
}
