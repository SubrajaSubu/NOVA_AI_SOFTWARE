import { ArrowRight, Loader2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { AuthLayout } from './AuthLayout'
import { GREET_FLAG } from '../../lib/util'
import { PasswordField } from './PasswordField'

export function LoginPage() {
  const { user, signIn, resetPassword } = useAuth()
  const navigate = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/app'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  if (user && !busy) return <Navigate to="/app" replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await signIn(email, password)
      sessionStorage.setItem(GREET_FLAG, '1')
      navigate(from, { replace: true })
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  async function forgot() {
    setError('')
    setInfo('')
    if (!email) return setError('Enter your email first, then choose “Forgot password?”.')
    try {
      await resetPassword(email)
      setInfo('Check your inbox for a password reset link.')
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <AuthLayout title="Welcome back" subtitle="Log in to continue to your AI workspace.">
      <form onSubmit={submit} className="auth-form" noValidate={false}>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus />
        </div>
        <PasswordField id="password" label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
        <div className="field-row">
          <span />
          <button type="button" className="link-btn" onClick={forgot}>
            Forgot password?
          </button>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {info && <p className="form-info" role="status">{info}</p>}
        <button type="submit" className="btn btn-primary btn-block btn-glow" disabled={busy}>
          {busy ? <Loader2 size={18} className="spin" /> : <ArrowRight size={18} />} Log in
        </button>
      </form>
      <p className="auth-switch">
        New to Nova AI? <Link to="/signup">Create an account</Link>
      </p>
    </AuthLayout>
  )
}
