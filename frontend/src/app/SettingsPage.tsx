import { Play, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth/context'
import { useTheme } from '../theme-context'
import { canSpeak, pickVoice, speak, useVoices } from '../lib/voice'
import { greetingLine } from '../lib/util'
import { useWorkspace } from '../workspace/context'

function Toggle({ id, label, hint, checked, onChange }: { id: string; label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle-row" htmlFor={id}>
      <span>
        <strong>{label}</strong>
        <span className="muted small">{hint}</span>
      </span>
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="switch" />
    </label>
  )
}

export function SettingsPage() {
  const { user, mode, updateName } = useAuth()
  const { theme, toggle } = useTheme()
  const ws = useWorkspace()
  const voices = useVoices().filter((v) => v.lang.toLowerCase().startsWith('en'))
  const [name, setName] = useState(user?.name ?? '')
  const [saved, setSaved] = useState('')
  const current = pickVoice(voices, ws.settings.voiceURI)

  async function saveName(e: FormEvent) {
    e.preventDefault()
    try {
      await updateName(name)
      setSaved('Saved')
    } catch (err) {
      setSaved((err as Error).message)
    }
    setTimeout(() => setSaved(''), 2000)
  }

  return (
    <div className="page narrow-page">
      <p className="eyebrow">Settings</p>
      <h1 className="page-h1">Settings</h1>

      <section className="card settings-card">
        <h2 className="page-h2">Profile</h2>
        <form onSubmit={saveName} className="inline-form">
          <div className="field grow">
            <label htmlFor="profile-name">Name</label>
            <input id="profile-name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
          </div>
          <button type="submit" className="btn btn-outline">
            Save
          </button>
          {saved && <span className="small muted" role="status">{saved}</span>}
        </form>
        <p className="muted small">Email: {user?.email} · {mode === 'demo' ? 'Demo account (this browser only)' : 'Supabase account'}</p>
      </section>

      <section className="card settings-card">
        <h2 className="page-h2">Voice</h2>
        <Toggle id="greet" label="Voice greeting" hint="Nova greets you out loud after you log in." checked={ws.settings.voiceGreeting} onChange={(v) => ws.updateSettings({ voiceGreeting: v })} />
        <Toggle id="speak" label="Read chat replies aloud" hint="Speak every reply in text chat." checked={ws.settings.speakReplies} onChange={(v) => ws.updateSettings({ speakReplies: v })} />
        <Toggle id="handsfree" label="Hands-free voice mode" hint="Keep listening after each reply in voice mode." checked={ws.settings.handsFree} onChange={(v) => ws.updateSettings({ handsFree: v })} />
        {canSpeak() && (
          <div className="inline-form">
            <div className="field grow">
              <label htmlFor="voice">Nova’s voice</label>
              <select id="voice" value={current?.voiceURI ?? ''} onChange={(e) => ws.updateSettings({ voiceURI: e.target.value })}>
                {voices.length === 0 && <option value="">System default</option>}
                {voices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className="btn btn-outline" onClick={() => speak(`${greetingLine(user?.name ?? '')} This is how I sound.`, { voiceURI: current?.voiceURI })}>
              <Play size={16} /> Test
            </button>
          </div>
        )}
      </section>

      <section className="card settings-card">
        <h2 className="page-h2">Appearance and AI</h2>
        <Toggle id="dark" label="Dark theme" hint="Switch between light and dark." checked={theme === 'dark'} onChange={toggle} />
        <div className="field">
          <label htmlFor="model">Default model</label>
          <select id="model" value={ws.settings.model || ws.models[0] || ''} onChange={(e) => ws.updateSettings({ model: e.target.value })} disabled={mode === 'demo'}>
            {ws.models.map((m) => (
              <option key={m} value={m}>
                {m === 'nova-demo' ? 'Nova demo (offline)' : m}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="card settings-card danger">
        <h2 className="page-h2">Data</h2>
        <p className="muted small">Chats are stored in this browser. Clearing them cannot be undone.</p>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => {
            if (confirm('Delete all conversations?')) ws.clearHistory()
          }}
        >
          <Trash2 size={16} /> Delete all conversations
        </button>
      </section>
    </div>
  )
}
