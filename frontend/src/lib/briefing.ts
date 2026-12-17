import { greetingLine } from './util'

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** What Nova says when you tap her on the dashboard. Only states facts the page already knows. */
export function briefing(d: { name: string; waiting: string[]; running: number; messagesLeft: number }): string {
  const parts = [greetingLine(d.name)]
  if (d.waiting.length === 1) parts.push(`${d.waiting[0]} is waiting for your approval.`)
  else if (d.waiting.length > 1) parts.push(`${count(d.waiting.length, 'project')} are waiting for your approval, starting with ${d.waiting[0]}.`)
  if (d.running > 0) parts.push(`The agents are working on ${count(d.running, 'project')}.`)
  if (d.waiting.length === 0 && d.running === 0) parts.push('Nothing is waiting for you right now.')
  parts.push(d.messagesLeft > 0 ? `You have ${count(d.messagesLeft, 'free message')} left this month.` : 'You have used all your free messages this month.')
  parts.push('What shall we do first?')
  return parts.join(' ')
}

export interface DayCount {
  key: string
  label: string
  full: string
  count: number
}

/** Messages the user sent on each of the last `days` days, oldest first (local time). */
export function dailyActivity(conversations: { messages: { role: string; createdAt: number }[] }[], days = 7, now = new Date()): DayCount[] {
  const out = Array.from({ length: days }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1 - i))
    return {
      key: d.toDateString(),
      label: i === days - 1 ? 'Today' : d.toLocaleDateString([], { weekday: 'short' }),
      full: d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' }),
      count: 0,
    }
  })
  const byKey = new Map(out.map((d) => [d.key, d]))
  for (const c of conversations)
    for (const m of c.messages) {
      const day = m.role === 'user' ? byKey.get(new Date(m.createdAt).toDateString()) : undefined
      if (day) day.count++
    }
  return out
}
