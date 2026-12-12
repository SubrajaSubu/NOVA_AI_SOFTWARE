import { Rocket, Sparkles } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useFactoryFetch, type FactoryError, type Project } from '../api'
import { useFactory } from '../FactoryContext'
import { Card, ErrorBox, ModeBanner, PageHeader, btn, field } from '../ui'

const IDEAS = [
  'An HR app where employees request leave and managers approve it, with a team calendar.',
  'A clinic booking system: patients book appointments, doctors see their daily schedule.',
  'An inventory tracker for a small shop with suppliers, stock levels and low-stock alerts.',
]

export function CreateProject() {
  const { ctx } = useFactory()
  const fetcher = useFactoryFetch()
  const navigate = useNavigate()
  const editableOrgs = (ctx?.orgs ?? []).filter((o) => o.role !== 'viewer')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [platforms, setPlatforms] = useState<string[]>(['Web'])
  const [orgId, setOrgId] = useState('')
  const [stack, setStack] = useState({ frontend: 'Recommend for me', backend: 'Recommend for me', database: 'Recommend for me', erp: 'None' })
  const [prefs, setPrefs] = useState({ style: 'Modern gradient', animations: 'subtle', imagery: 'icons', dark_mode: false, brand_notes: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<FactoryError | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const p = await fetcher<Project>('/projects', {
        method: 'POST',
        body: JSON.stringify({ name, description, platforms, org_id: orgId || editableOrgs[0]?.id, ...stack, design_preferences: prefs, start: true }),
      })
      navigate(`/app/factory/projects/${p.id}`)
    } catch (err) {
      setError(err as FactoryError)
      setBusy(false)
    }
  }

  const toggle = (p: string) => setPlatforms((cur) => (cur.includes(p) ? (cur.length > 1 ? cur.filter((x) => x !== p) : cur) : [...cur, p]))

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Create project" subtitle="Describe what you want built in plain language. The Project Manager and Business Analyst start right away; nothing is coded until you authorize it." />
      <ModeBanner ctx={ctx} />
      <ErrorBox error={error} />
      <form onSubmit={submit} aria-label="Create project" className="flex flex-col gap-5">
        <Card>
          <label className="mb-4 block">
            <span className="mb-1 block text-sm font-medium text-text">Project name</span>
            <input className={field} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={200} placeholder="e.g. Leave Tracker" />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-text">Describe the application</span>
            <textarea
              className={`${field} min-h-36`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              maxLength={20000}
              placeholder="Who uses it, what they need to do, what data it keeps, any systems it connects to…"
            />
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            {IDEAS.map((idea) => (
              <button key={idea} type="button" onClick={() => setDescription(idea)} className="inline-flex items-center gap-1 rounded-full border border-line bg-bg-alt px-3 py-1 text-xs text-muted transition hover:border-primary hover:text-primary">
                <Sparkles size={12} /> {idea.slice(0, 42)}…
              </button>
            ))}
          </div>
        </Card>

        <Card>
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-2 text-sm font-medium text-text">Target platforms</legend>
            <div className="flex flex-wrap gap-2">
              {(ctx?.platforms ?? ['Web', 'Android', 'iOS', 'Tablet', 'Desktop']).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={platforms.includes(p)}
                  onClick={() => toggle(p)}
                  className={`rounded-xl border px-4 py-2 text-sm transition ${platforms.includes(p) ? 'border-primary bg-primary-soft text-on-primary-soft' : 'border-line bg-surface text-muted'}`}
                >
                  {p}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {(
              [
                ['frontend', 'Frontend', ['Recommend for me', 'React + TypeScript', 'Next.js', 'Flutter', 'Vue']],
                ['backend', 'Backend', ['Recommend for me', 'Python FastAPI', 'Node.js', 'Django', '.NET']],
                ['database', 'Database', ['Recommend for me', 'PostgreSQL', 'MySQL', 'SQLite', 'MongoDB']],
                ['erp', 'ERP / integration', ['None', 'SAP', 'Oracle NetSuite', 'Microsoft Dynamics', 'Odoo', 'Salesforce']],
              ] as const
            ).map(([key, label, options]) => (
              <label key={key} className="block">
                <span className="mb-1 block text-sm font-medium text-text">{label}</span>
                <select className={field} value={stack[key]} onChange={(e) => setStack({ ...stack, [key]: e.target.value })}>
                  {options.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <p className="mt-3 mb-0 text-xs text-muted">The architect may recommend any stack. Code the factory sandbox can build and test today is React + TypeScript with Python FastAPI.</p>
        </Card>

        <Card>
          <h2 className="mt-0 mb-3 text-base font-semibold text-text">Look &amp; feel</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-text">Style</span>
              <select className={field} value={prefs.style} onChange={(e) => setPrefs({ ...prefs, style: e.target.value })}>
                {(ctx?.styles ?? ['Modern gradient']).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-text">Animations</span>
              <select className={field} value={prefs.animations} onChange={(e) => setPrefs({ ...prefs, animations: e.target.value })}>
                <option value="none">None</option>
                <option value="subtle">Subtle</option>
                <option value="rich">Rich</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-text">Imagery</span>
              <select className={field} value={prefs.imagery} onChange={(e) => setPrefs({ ...prefs, imagery: e.target.value })}>
                <option value="icons">Icons</option>
                <option value="illustrations">Illustrations</option>
                <option value="photos">Photos</option>
              </select>
            </label>
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm text-text">
            <input type="checkbox" checked={prefs.dark_mode} onChange={(e) => setPrefs({ ...prefs, dark_mode: e.target.checked })} /> Dark mode
          </label>
          <label className="mt-3 block">
            <span className="mb-1 block text-sm font-medium text-text">Brand notes (optional)</span>
            <input className={field} value={prefs.brand_notes} maxLength={2000} onChange={(e) => setPrefs({ ...prefs, brand_notes: e.target.value })} placeholder="Brand colours, apps you like, mood…" />
          </label>
        </Card>

        {editableOrgs.length > 1 && (
          <Card>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-text">Organization</span>
              <select className={field} value={orgId || editableOrgs[0].id} onChange={(e) => setOrgId(e.target.value)}>
                {editableOrgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.role})
                  </option>
                ))}
              </select>
            </label>
          </Card>
        )}

        <div className="flex justify-end">
          <button type="submit" className={btn.primary} disabled={busy || !name.trim() || !description.trim()}>
            <Rocket size={16} /> {busy ? 'Starting the team…' : 'Start analysis'}
          </button>
        </div>
      </form>
    </div>
  )
}
