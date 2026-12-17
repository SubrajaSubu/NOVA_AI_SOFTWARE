import { ArrowLeft, Mic, MicOff, Repeat, Square } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { NovaBot } from '../components/bot/NovaBot'
import type { BotState } from '../components/bot/types'
import { canListen } from '../lib/voice'
import { greetingLine } from '../lib/util'
import { useWorkspace } from '../workspace/context'
import { useVoiceSession } from './useVoiceSession'

const STATUS: Record<BotState, string> = {
  idle: 'Tap the microphone and start talking',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking…',
}

export function VoicePage() {
  const { user } = useAuth()
  const ws = useWorkspace()
  const handsFree = ws.settings.handsFree
  const { state, heard, reply, error, level, toggle } = useVoiceSession({
    handsFree,
    initialReply: greetingLine(user?.name ?? '') + ' I’m listening whenever you are ready.',
  })
  const [clock, setClock] = useState(() => new Date())

  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  return (
    <div className="voice" data-state={state}>
      <div className="hud-grid" aria-hidden="true" />
      <header className="voice-top">
        <Link to="/app" className="btn btn-ghost-light btn-sm">
          <ArrowLeft size={16} /> Exit
        </Link>
        <div className="hud-readout" aria-hidden="true">
          <span>NOVA // VOICE</span>
          <span>{clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
        </div>
        <button
          type="button"
          className={`btn btn-ghost-light btn-sm${handsFree ? ' on' : ''}`}
          aria-pressed={handsFree}
          onClick={() => ws.updateSettings({ handsFree: !handsFree })}
          title="Keep listening after each reply"
        >
          <Repeat size={16} /> Hands-free {handsFree ? 'on' : 'off'}
        </button>
      </header>

      <div className="voice-stage">
        <NovaBot state={state} levelRef={level} className="voice-bot" />
        <div className="voice-ring" aria-hidden="true" />
      </div>

      <div className="voice-captions" aria-live="polite">
        <p className="voice-status">{STATUS[state]}</p>
        {heard && <p className="voice-heard">“{heard}”</p>}
        {reply && state !== 'listening' && <p className="voice-reply">{reply}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {!canListen() && <p className="form-error">Voice input needs Chrome or Edge. You can still use text chat.</p>}
      </div>

      <div className="voice-controls">
        <button type="button" className={`mic-btn ${state}`} onClick={toggle} disabled={!canListen()} aria-label={state === 'idle' ? 'Start talking' : state === 'listening' ? 'Stop listening' : 'Stop'}>
          {state === 'idle' ? <Mic size={30} /> : state === 'listening' ? <MicOff size={30} /> : <Square size={26} />}
        </button>
        <p className="muted-light small">{state === 'idle' ? 'Tap to talk' : 'Tap to stop'}</p>
      </div>
    </div>
  )
}
