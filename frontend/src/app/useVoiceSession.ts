import { useCallback, useEffect, useRef, useState } from 'react'
import type { BotState } from '../components/bot/types'
import { canSpeak, speak, useMicLevel, useSpeechRecognition } from '../lib/voice'
import { useWorkspace } from '../workspace/context'

/** One spoken conversation with Nova: listen, think, answer aloud. Used by voice mode and the dashboard. */
export function useVoiceSession({ handsFree = false, initialReply = '' }: { handsFree?: boolean; initialReply?: string } = {}) {
  const ws = useWorkspace()
  const mic = useSpeechRecognition()
  const [state, setState] = useState<BotState>('idle')
  const [heard, setHeard] = useState('')
  const [reply, setReply] = useState(initialReply)
  const [error, setError] = useState('')
  const convId = useRef<string | null>(null)
  const stopSpeech = useRef<() => void>(() => {})
  const active = useRef(true)
  const asking = useRef(false)
  const level = useMicLevel(state === 'listening')

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      stopSpeech.current()
      // Only cancel our own question, never a chat reply that is still streaming.
      if (asking.current) ws.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const say = useCallback(
    (text: string, onEnd?: () => void) => {
      setReply(text)
      if (!canSpeak()) return setState('idle')
      stopSpeech.current()
      stopSpeech.current = speak(text, {
        voiceURI: ws.settings.voiceURI,
        onStart: () => setState('speaking'),
        onEnd: () => {
          if (!active.current) return
          setState('idle')
          onEnd?.()
        },
      })
    },
    [ws.settings.voiceURI],
  )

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
        asking.current = true
        const answer = await ws.ask(convId.current, text, { voice: true })
        asking.current = false
        if (!active.current) return
        if (!answer) {
          setState('idle')
          const conv = ws.conversations.find((c) => c.id === convId.current)
          setReply(conv?.messages.at(-1)?.content || 'Sorry, something went wrong. Please try again.')
          return
        }
        say(answer, () => {
          if (handsFree) setTimeout(() => active.current && listenRef.current(), 350)
        })
      },
      (msg) => {
        setError(msg)
        setState('idle')
      },
    )
  }, [mic, ws, handsFree, say])

  // Lets the hands-free loop call the latest `listen`.
  const listenRef = useRef(listen)
  useEffect(() => {
    listenRef.current = listen
  }, [listen])

  /** Stops whatever Nova is doing. */
  const interrupt = useCallback(() => {
    if (state === 'listening') return mic.stop()
    if (state === 'speaking') stopSpeech.current()
    if (state === 'thinking') ws.stop()
    setState('idle')
  }, [state, mic, ws])

  /** The microphone button: start when idle, otherwise stop. */
  const toggle = useCallback(() => (state === 'idle' ? listen() : interrupt()), [state, listen, interrupt])

  return { state, heard: state === 'listening' ? mic.interim || '…' : heard, reply, error, level, say, interrupt, toggle, conversationId: convId }
}
