import { Bot, CircleDollarSign } from 'lucide-react'
import { useFactoryQuery, type Usage, type UsageRow } from '../api'
import { useFactory } from '../FactoryContext'
import { Card, CardTitle, Empty, ErrorBox, ModeBanner, PageHeader, money } from '../ui'

export function AgentsPage() {
  const { ctx, error } = useFactory()
  const usage = useFactoryQuery<Usage>('/usage', 10000)
  const byAgent = new Map((usage.data?.by_agent ?? []).map((r) => [r.name, r]))
  const t = usage.data?.totals
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="AI agents" subtitle="NOVA's software team, what each agent has done and what it cost." />
      <ErrorBox error={error ?? usage.error} />
      <ModeBanner ctx={ctx} />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          ['Agent runs', t?.runs ?? 0],
          ['Input tokens', (t ? t.input_tokens + t.cache_read_tokens : 0).toLocaleString()],
          ['Output tokens', (t?.output_tokens ?? 0).toLocaleString()],
          ['Total cost', t ? money(t.cost_usd) + (t.unpriced_runs ? ` + ${t.unpriced_runs} unpriced` : '') : '—'],
        ].map(([k, v]) => (
          <div key={k as string} className="rounded-nova border border-line bg-surface p-4">
            <div className="text-xs font-medium text-muted">{k}</div>
            <div className="mt-2 text-xl font-bold text-text">{v}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {(ctx?.agents ?? []).map((a) => {
          const u = byAgent.get(a.name)
          return (
            <Card key={a.name} className="p-4">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-tertiary text-on-primary">
                  <Bot size={18} />
                </span>
                <div className="min-w-0">
                  <div className="font-semibold text-text">{a.name}</div>
                  <div className="text-xs text-muted">{a.role}</div>
                  <div className="mt-2 text-xs text-muted">{u ? `${u.runs} runs · ${money(u.cost_usd)}` : 'Not used yet'}</div>
                </div>
              </div>
            </Card>
          )
        })}
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <UsageTable title="Cost by model" rows={usage.data?.by_model ?? []} />
        <UsageTable title="Cost by project" rows={usage.data?.by_project ?? []} />
      </div>
    </div>
  )
}

function UsageTable({ title, rows }: { title: string; rows: UsageRow[] }) {
  return (
    <Card>
      <CardTitle right={<CircleDollarSign size={16} className="text-muted" />}>{title}</CardTitle>
      {rows.length === 0 ? (
        <Empty>No usage yet.</Empty>
      ) : (
        <table className="w-full border-collapse text-sm">
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td className="border-b border-line py-2 pr-2 text-text">{r.name}</td>
                <td className="border-b border-line py-2 text-right text-xs text-muted">{r.runs} runs</td>
                <td className="border-b border-line py-2 pl-3 text-right text-xs whitespace-nowrap text-muted">
                  {(r.input_tokens + r.output_tokens).toLocaleString()} tok
                </td>
                <td className="border-b border-line py-2 pl-3 text-right font-medium text-text">{money(r.cost_usd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  )
}
