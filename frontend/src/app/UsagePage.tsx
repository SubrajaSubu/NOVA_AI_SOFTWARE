import { Link } from 'react-router-dom'
import { FREE_MONTHLY_MESSAGES, useWorkspace } from '../workspace/context'

export function UsagePage() {
  const { usage, conversations } = useWorkspace()
  const pct = Math.min(100, (usage.messages / FREE_MONTHLY_MESSAGES) * 100)
  const month = new Date(`${usage.month}-01`).toLocaleDateString([], { month: 'long', year: 'numeric' })
  return (
    <div className="page narrow-page">
      <p className="eyebrow">Usage</p>
      <h1 className="page-h1">Usage and plan</h1>
      <p className="muted">Usage for {month}. Resets on the 1st of each month.</p>

      <section className="card plan-now">
        <div>
          <p className="muted small">Current plan</p>
          <h2>Free</h2>
        </div>
        <Link to="/#pricing" className="btn btn-primary">
          Upgrade
        </Link>
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="page-h2">Messages</h2>
          <strong>
            {usage.messages} / {FREE_MONTHLY_MESSAGES}
          </strong>
        </div>
        <div className="meter big">
          <span style={{ width: `${pct}%` }} />
        </div>
      </section>

      <div className="stat-grid">
        <div className="card stat">
          <strong>{usage.inputTokens.toLocaleString()}</strong>
          <span className="muted small">input tokens</span>
        </div>
        <div className="card stat">
          <strong>{usage.outputTokens.toLocaleString()}</strong>
          <span className="muted small">output tokens</span>
        </div>
        <div className="card stat">
          <strong>{conversations.length}</strong>
          <span className="muted small">conversations</span>
        </div>
      </div>
      <p className="muted small">Usage is counted in this browser for now. Server-side metering arrives with billing.</p>
    </div>
  )
}
