import { ArrowRight, AudioLines } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { NovaOrb } from '../components/orb/NovaOrb'
import type { OrbState } from '../components/orb/types'
import { speak } from '../lib/voice'
import { greetingLine } from '../lib/util'

/** Full-screen welcome shown right after login; Nova greets the user by voice. */
export function GreetingOverlay({ name, voice, voiceURI, onDone }: { name: string; voice: boolean; voiceURI: string; onDone: () => void }) {
  const navigate = useNavigate()
  const [state, setState] = useState<OrbState>('thinking')
  const [typed, setTyped] = useState('')
  const line = greetingLine(name)
  const spoken = `${line} Nova is online and all systems are ready. How can I help you today?`

  useEffect(() => {
    let i = 0
    const typer = setInterval(() => {
      i++
      setTyped(line.slice(0, i))
      if (i >= line.length) clearInterval(typer)
    }, 45)
    let stopSpeech = () => {}
    let auto: ReturnType<typeof setTimeout> | undefined
    const boot = setTimeout(() => {
      if (voice) {
        stopSpeech = speak(spoken, {
          voiceURI,
          onStart: () => setState('speaking'),
          onEnd: () => {
            setState('idle')
            auto = setTimeout(onDone, 2200)
          },
        })
      } else {
        setState('idle')
        auto = setTimeout(onDone, 4000)
      }
    }, 700)
    return () => {
      clearInterval(typer)
      clearTimeout(boot)
      clearTimeout(auto)
      stopSpeech()
    }
  }, [line, spoken, voice, voiceURI, onDone])

  const [now] = useState(() => new Date())
  return (
    <div className="greeting" role="dialog" aria-modal="true" aria-label="Welcome">
      <div className="hud-grid" aria-hidden="true" />
      <div className="hud-corner tl">NOVA // CORE v1.0</div>
      <div className="hud-corner tr">{now.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }).toUpperCase()}</div>
      <div className="hud-corner bl">SYSTEMS · NOMINAL</div>
      <div className="hud-corner br">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
      <NovaOrb state={state} className="greeting-orb" />
      <h1 className="greeting-line">
        {typed}
        <span className="caret" aria-hidden="true" />
      </h1>
      <p className="greeting-sub">Nova is online. How can I help you today?</p>
      <div className="btn-row center">
        <button type="button" className="btn btn-primary btn-glow" onClick={onDone}>
          Enter workspace <ArrowRight size={18} />
        </button>
        <button
          type="button"
          className="btn btn-ghost-light"
          onClick={() => {
            onDone()
            navigate('/app/voice')
          }}
        >
          <AudioLines size={18} /> Talk to Nova
        </button>
      </div>
    </div>
  )
}
