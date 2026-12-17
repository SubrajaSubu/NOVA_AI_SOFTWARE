import { useCallback, useEffect, useRef, useState } from 'react'

/* Minimal typings for the Web Speech API (not in every TS DOM lib). */
interface RecognitionResult {
  isFinal: boolean
  0: { transcript: string }
}
interface RecognitionEvent {
  resultIndex: number
  results: ArrayLike<RecognitionResult>
}
interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((e: RecognitionEvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type RecognitionCtor = new () => Recognition

function recognitionCtor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export const canListen = () => typeof window !== 'undefined' && recognitionCtor() !== null
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window

/** Speech-to-text. `start` calls `onEnd` with the final transcript ('' if nothing was heard). */
export function useSpeechRecognition() {
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const rec = useRef<Recognition | null>(null)

  const start = useCallback((onEnd: (text: string) => void, onError?: (msg: string) => void) => {
    const Ctor = recognitionCtor()
    if (!Ctor) {
      onError?.('Voice input is not supported in this browser. Try Chrome or Edge.')
      return
    }
    rec.current?.abort()
    const r = new Ctor()
    r.lang = navigator.language || 'en-US'
    r.interimResults = true
    r.continuous = false
    let finalText = ''
    r.onresult = (e) => {
      let partial = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]
        if (res.isFinal) finalText += res[0].transcript
        else partial += res[0].transcript
      }
      setInterim((finalText + partial).trim())
    }
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return
      onError?.(e.error === 'not-allowed' ? 'Microphone access was blocked. Allow it in the address bar.' : `Voice input error: ${e.error}`)
    }
    r.onend = () => {
      setListening(false)
      setInterim('')
      if (rec.current === r) rec.current = null
      onEnd(finalText.trim())
    }
    rec.current = r
    setListening(true)
    r.start()
  }, [])

  const stop = useCallback(() => rec.current?.stop(), [])
  const abort = useCallback(() => {
    const r = rec.current
    rec.current = null
    if (r) {
      r.onend = null
      r.abort()
    }
    setListening(false)
    setInterim('')
  }, [])

  useEffect(() => () => rec.current?.abort(), [])
  return { listening, interim, start, stop, abort, supported: canListen() }
}

export function useVoices() {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => (canSpeak() ? speechSynthesis.getVoices() : []))
  useEffect(() => {
    if (!canSpeak()) return
    const update = () => setVoices(speechSynthesis.getVoices())
    speechSynthesis.addEventListener('voiceschanged', update)
    return () => speechSynthesis.removeEventListener('voiceschanged', update)
  }, [])
  return voices
}

const PREFERRED = [/Google UK English Male/i, /Microsoft (Guy|Ryan|Andrew|Brian).*Natural/i, /Natural/i, /Google US English/i, /en-GB/i, /en-US/i]

export function pickVoice(voices: SpeechSynthesisVoice[], uri?: string) {
  if (uri) {
    const v = voices.find((x) => x.voiceURI === uri)
    if (v) return v
  }
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith('en'))
  for (const re of PREFERRED) {
    const v = english.find((x) => re.test(`${x.name} ${x.lang}`))
    if (v) return v
  }
  return english[0] ?? voices[0]
}

/** Removes Markdown so replies sound natural when read aloud. */
export function stripForSpeech(md: string) {
  return md
    .replace(/```[\s\S]*?```/g, ' (code omitted) ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/* ---------- Lip sync. Browsers do not expose the synthesised audio, so the mouth follows the text instead: the
   position comes from word-boundary events when the voice sends them and from the speaking rate otherwise. */
const CHARS_PER_MS = 0.0145
let track: { utterance: SpeechSynthesisUtterance; text: string; pos: number; at: number } | null = null

/** How open the mouth is for one letter (0 closed, 1 wide open). */
export function mouthShape(ch: string): number {
  const c = ch.toLowerCase()
  if ('mbpfv'.includes(c)) return 0
  const open: Record<string, number> = { a: 1, o: 0.85, e: 0.65, u: 0.5, i: 0.5, y: 0.4 }
  if (c in open) return open[c]
  return /[\p{L}\p{N}]/u.test(c) ? 0.28 : 0.05
}

/** Current mouth opening while Nova speaks, 0 when she is silent. Read every frame by the 3D avatar. */
export function mouthLevel(now = performance.now()): number {
  if (!track) return 0
  const i = Math.floor(track.pos + (now - track.at) * CHARS_PER_MS * track.utterance.rate)
  return i < track.text.length ? mouthShape(track.text[i]) : 0
}

/** Text-to-speech. Returns a function that stops speaking. */
export function speak(
  text: string,
  opts: { voiceURI?: string; onStart?: () => void; onEnd?: () => void; rate?: number } = {},
): () => void {
  if (!canSpeak()) {
    opts.onEnd?.()
    return () => {}
  }
  speechSynthesis.cancel()
  const clean = stripForSpeech(text)
  // Chrome stops long utterances after ~15 s, so speak sentence groups one by one.
  const chunks = clean.match(/[^.!?]+[.!?]*\s*/g)?.reduce<string[]>((acc, s) => {
    const last = acc[acc.length - 1]
    if (last && last.length + s.length < 220) acc[acc.length - 1] = last + s
    else acc.push(s)
    return acc
  }, []) ?? [clean]
  const voice = pickVoice(speechSynthesis.getVoices(), opts.voiceURI)
  let cancelled = false
  chunks.forEach((chunk, i) => {
    const u = new SpeechSynthesisUtterance(chunk)
    if (voice) u.voice = voice
    u.rate = opts.rate ?? 1.02
    u.pitch = 0.95
    u.onstart = () => {
      if (cancelled) return
      track = { utterance: u, text: chunk, pos: 0, at: performance.now() }
      if (i === 0) opts.onStart?.()
    }
    u.onboundary = (e) => {
      if (track?.utterance === u) track = { ...track, pos: e.charIndex, at: performance.now() }
    }
    u.onend = u.onerror = () => {
      if (track?.utterance === u) track = null
      if (i === chunks.length - 1 && !cancelled) opts.onEnd?.()
    }
    speechSynthesis.speak(u)
  })
  return () => {
    cancelled = true
    track = null
    speechSynthesis.cancel()
  }
}

/** Live microphone loudness (0–1) written into a ref every frame, for the 3D core. */
export function useMicLevel(active: boolean) {
  const level = useRef(0)
  useEffect(() => {
    if (!active || !navigator.mediaDevices?.getUserMedia) return
    let raf = 0
    let stream: MediaStream | null = null
    let ctx: AudioContext | null = null
    let stopped = false
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop())
        stream = s
        ctx = new AudioContext()
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 512
        ctx.createMediaStreamSource(s).connect(analyser)
        const buf = new Uint8Array(analyser.fftSize)
        const tick = () => {
          analyser.getByteTimeDomainData(buf)
          let sum = 0
          for (const v of buf) sum += ((v - 128) / 128) ** 2
          level.current = Math.min(1, Math.sqrt(sum / buf.length) * 4)
          raf = requestAnimationFrame(tick)
        }
        tick()
      })
      .catch(() => {})
    return () => {
      stopped = true
      cancelAnimationFrame(raf)
      stream?.getTracks().forEach((t) => t.stop())
      ctx?.close()
      level.current = 0
    }
  }, [active])
  return level
}
