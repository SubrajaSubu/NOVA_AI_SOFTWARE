import { ArrowLeft, Mic, MicOff, Repeat, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { NovaOrb } from '../components/orb/NovaOrb'
import type { OrbState } from '../components/orb/types'
import { canListen, canSpeak, speak, useMicLevel, useSpeechRecognition } from '../lib/voice'
import { greetingLine } from '../lib/util'
import { useWorkspace } from '../workspace/context'

const STATUS: Record<OrbState, string> = {
  idle: 'Tap the microphone and start talking',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking…',
}

export function VoicePage() {
  const { user } = useAuth()
  const ws = useWorkspace()
  const mic = useSpeechRecognition()
  const [state, setState] = useState<OrbState>('idle')
  const [heard, setHeard] = useState('')
  const [reply, setReply] = useState(greetingLine(user?.name ?? '') + ' I’m listening whenever you are ready.')
  const [error, setError] = useState('')
  const [clock, setClock] = useState(() => new Date())
  const convId = useRef<string | null>(null)
  const stopSpeech = useRef<() => void>(() => {})
  const active = useRef(true)
  const level = useMicLevel(state === 'listening')
  const handsFree = ws.settings.handsFree

  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      stopSpeech.current()
      ws.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const listen = useCallback(() => {
    setError('')
    stopSpeech.current()
    setState('listening')
    mic.start(
      async (text) => {
        if (!active.current) return
        if (!text) return setState('idle')
        setHeard(text)
        setReply('')
        setState('thinking')
        if (!convId.current) convId.current = ws.newConversation({ voice: true })
        const answer = await ws.ask(convId.current, text, { voice: true })
        if (!active.current) return
        if (!answer) {
          setState('idle')
          const conv = ws.conversations.find((c) => c.id === convId.current)
          setReply(conv?.messages.at(-1)?.content || 'Sorry, something went wrong. Please try again.')
          return
        }
        setReply(answer)
        if (!canSpeak()) return setState('idle')
        stopSpeech.current = speak(answer, {
          voiceURI: ws.settings.voiceURI,
          onStart: () => setState('speaking'),
          onEnd: () => {
            if (!active.current) return
            setState('idle')
            if (handsFree) setTimeout(() => active.current && listenRef.current(), 350)
          },
        })
      },
      (msg) => {
        setError(msg)
        setState('idle')
      },
    )
  }, [mic, ws, handsFree])

  // Lets the hands-free loop call the latest `listen`.
  const listenRef = useRef(listen)
  useEffect(() => {
    listenRef.current = listen
  }, [listen])

  function onMic() {
    if (state === 'listening') return mic.stop()
    if (state === 'speaking') {
      stopSpeech.current()
      setState('idle')
      return
    }
    if (state === 'thinking') {
      ws.stop()
      setState('idle')
      return
    }
    listen()
  }

  const live = state === 'listening' ? mic.interim || '…' : heard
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
        <NovaOrb state={state} levelRef={level} className="voice-orb" />
        <div className="voice-ring" aria-hidden="true" />
      </div>

      <div className="voice-captions" aria-live="polite">
        <p className="voice-status">{STATUS[state]}</p>
        {live && <p className="voice-heard">“{live}”</p>}
        {reply && state !== 'listening' && <p className="voice-reply">{reply}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {!canListen() && <p className="form-error">Voice input needs Chrome or Edge. You can still use text chat.</p>}
      </div>

      <div className="voice-controls">
        <button type="button" className={`mic-btn ${state}`} onClick={onMic} disabled={!canListen()} aria-label={state === 'idle' ? 'Start talking' : state === 'listening' ? 'Stop listening' : 'Stop'}>
          {state === 'idle' ? <Mic size={30} /> : state === 'listening' ? <MicOff size={30} /> : <Square size={26} />}
        </button>
        <p className="muted-light small">{state === 'idle' ? 'Tap to talk' : 'Tap to stop'}</p>
      </div>
    </div>
  )
}
