import type { DayCount } from '../lib/briefing'

/** Messages per day as thin bars. One series, so the card title names it; values show on hover or focus. */
export function ActivityChart({ days }: { days: DayCount[] }) {
  const max = Math.max(...days.map((d) => d.count))
  const total = days.reduce((n, d) => n + d.count, 0)
  return (
    <ul className="activity" aria-label={`${total} messages sent in the last ${days.length} days`}>
      {days.map((d) => (
        <li key={d.key} tabIndex={0} aria-label={`${d.full}: ${d.count} ${d.count === 1 ? 'message' : 'messages'}`}>
          <span className="activity-plot">
            <span className="activity-bar" style={{ height: max ? `${(d.count / max) * 100}%` : 0 }}>
              <span className="activity-tip" aria-hidden="true">
                <strong>{d.count}</strong> {d.full}
              </span>
            </span>
          </span>
          <span className="activity-label" aria-hidden="true">{d.label}</span>
        </li>
      ))}
    </ul>
  )
}
