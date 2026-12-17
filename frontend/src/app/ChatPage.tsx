import { AlertTriangle, ArrowUp, Check, Copy, FileText, Mic, MicOff, Paperclip, RotateCcw, Sparkles, Square, Volume2, VolumeX, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { NovaBot } from '../components/bot/NovaBot'
import type { FilePayload } from '../lib/ai'
import { ACCEPT, readAttachment } from '../lib/files'
import { canSpeak, speak, useSpeechRecognition } from '../lib/voice'
import { firstName } from '../lib/util'
import { useWorkspace, type Msg } from '../workspace/context'
import { Markdown } from './Markdown'

const SUGGESTIONS = [
  { title: 'Write', text: 'Write a LinkedIn post announcing our new AI product launch' },
  { title: 'Learn', text: 'Explain how large language models work in simple terms' },
  { title: 'Code', text: 'Write a React hook that debounces a value' },
  { title: 'Plan', text: 'Create a 4-week study plan to learn data science' },
]

export function ChatPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const navState = location.state as { prompt?: string; attach?: boolean } | null
  const { user, mode } = useAuth()
  const ws = useWorkspace()
  const conv = ws.conversations.find((c) => c.id === id)
  const busy = ws.busyId !== null && ws.busyId === (conv?.id ?? '__none')

  const [text, setText] = useState(navState?.prompt ?? '')
  const [file, setFile] = useState<FilePayload | null>(null)
  const [error, setError] = useState('')
  const [speakingId, setSpeakingId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const stopSpeech = useRef<() => void>(() => {})
  const mic = useSpeechRecognition()

  // Unknown conversation id (e.g. deleted) -> fresh chat.
  useEffect(() => {
    if (id && !conv) navigate('/app/chat', { replace: true })
  }, [id, conv, navigate])

  useEffect(() => {
    if (navState?.attach) fileInput.current?.click()
  }, [navState])

  const lastContent = conv?.messages[conv.messages.length - 1]?.content
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [conv?.messages.length, lastContent])

  useEffect(() => () => stopSpeech.current(), [])

  // Auto-size the composer.
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`
  }, [text, mic.interim])

  function speakMsg(m: Msg) {
    stopSpeech.current()
    if (speakingId === m.id) return setSpeakingId(null)
    setSpeakingId(m.id)
    stopSpeech.current = speak(m.content, { voiceURI: ws.settings.voiceURI, onEnd: () => setSpeakingId(null) })
  }

  async function send(raw = text) {
    const msg = raw.trim()
    if (!msg || busy) return
    setError('')
    let convId = conv?.id
    if (!convId) {
      convId = ws.newConversation()
      navigate(`/app/chat/${convId}`, { replace: true })
    }
    const attachment = file ?? undefined
    setText('')
    setFile(null)
    const reply = await ws.ask(convId, msg, { attachment })
    if (reply && ws.settings.speakReplies && canSpeak()) {
      setSpeakingId('last')
      stopSpeech.current = speak(reply, { voiceURI: ws.settings.voiceURI, onEnd: () => setSpeakingId(null) })
    }
  }

  function retry(m: Msg) {
    if (!conv) return
    const idx = conv.messages.findIndex((x) => x.id === m.id)
    const prevUser = conv.messages
      .slice(0, idx)
      .reverse()
      .find((x) => x.role === 'user')
    if (prevUser) send(prevUser.content)
  }

  async function pickFile(f: File | undefined) {
    if (!f) return
    try {
      setFile(await readAttachment(f))
      setError('')
      inputRef.current?.focus()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    }
  }

  function toggleMic() {
    if (mic.listening) return mic.stop()
    const before = text
    mic.start(
      (heard) => heard && setText((before ? `${before} ` : '') + heard),
      (msg) => setError(msg),
    )
  }

  const empty = !conv || conv.messages.length === 0

  return (
    <div className="chat">
      <header className="chat-head">
        <h1 className="chat-title">{conv?.title ?? 'New chat'}</h1>
        <div className="chat-tools">
          <label className="model-pick">
            <span className="sr-only">Model</span>
            <select
              value={ws.settings.model || ws.models[0] || ''}
              onChange={(e) => ws.updateSettings({ model: e.target.value })}
              disabled={mode === 'demo' || ws.models.length === 0}
              aria-label="AI model"
            >
              {ws.models.length === 0 && <option value="">Gemini</option>}
              {ws.models.map((m) => (
                <option key={m} value={m}>
                  {m === 'nova-demo' ? 'Nova demo' : m}
                </option>
              ))}
            </select>
          </label>
          {canSpeak() && (
            <button
              type="button"
              className={`icon-btn${ws.settings.speakReplies ? ' active' : ''}`}
              onClick={() => ws.updateSettings({ speakReplies: !ws.settings.speakReplies })}
              aria-pressed={ws.settings.speakReplies}
              aria-label={ws.settings.speakReplies ? 'Stop reading replies aloud' : 'Read replies aloud'}
              title={ws.settings.speakReplies ? 'Auto-speak on' : 'Auto-speak off'}
            >
              {ws.settings.speakReplies ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </button>
          )}
        </div>
      </header>

      {ws.modelsError && mode === 'supabase' && (
        <p className="banner warn">
          <AlertTriangle size={16} /> {ws.modelsError}
        </p>
      )}

      <div className="chat-scroll">
        {empty ? (
          <div className="chat-empty">
            <NovaBot view="bust" className="chat-bot" state={busy ? 'thinking' : 'idle'} />
            <h2>How can I help, {firstName(user?.name ?? '')}?</h2>
            <div className="suggest-grid">
              {SUGGESTIONS.map((s) => (
                <button key={s.title} type="button" className="suggest card" onClick={() => send(s.text)}>
                  <strong>{s.title}</strong>
                  <span className="muted small">{s.text}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="messages" aria-live="polite">
            {conv!.messages.map((m) => (
              <li key={m.id} className={`msg ${m.role}${m.error ? ' error' : ''}`}>
                {m.role === 'assistant' && (
                  <span className="msg-avatar" aria-hidden="true">
                    <Sparkles size={16} />
                  </span>
                )}
                <div className="msg-body">
                  {m.attachment && (
                    <span className="attach-chip">
                      <FileText size={14} /> {m.attachment}
                    </span>
                  )}
                  {m.role === 'user' ? (
                    <p className="msg-text">{m.content}</p>
                  ) : m.pending && !m.content ? (
                    <span className="typing" aria-label="Nova is thinking">
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : m.error ? (
                    <p className="msg-text">
                      <AlertTriangle size={16} /> {m.content}
                    </p>
                  ) : (
                    <Markdown text={m.content} />
                  )}
                  {m.role === 'assistant' && !m.pending && (
                    <div className="msg-actions">
                      {m.error ? (
                        <button type="button" onClick={() => retry(m)}>
                          <RotateCcw size={14} /> Retry
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            aria-label="Copy reply"
                            onClick={() => {
                              navigator.clipboard?.writeText(m.content)
                              setCopiedId(m.id)
                              setTimeout(() => setCopiedId(null), 1500)
                            }}
                          >
                            {copiedId === m.id ? <Check size={14} /> : <Copy size={14} />}
                          </button>
                          {canSpeak() && (
                            <button type="button" aria-label={speakingId === m.id ? 'Stop reading' : 'Read aloud'} onClick={() => speakMsg(m)}>
                              {speakingId === m.id ? <Square size={14} /> : <Volume2 size={14} />}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
        <div ref={endRef} />
      </div>

      <form
        className="composer"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          send()
        }}
      >
        {error && (
          <p className="form-error composer-error" role="alert">
            {error}
          </p>
        )}
        {file && (
          <span className="attach-chip">
            <FileText size={14} /> {file.name}
            <button type="button" aria-label="Remove attachment" onClick={() => setFile(null)}>
              <X size={14} />
            </button>
          </span>
        )}
        <div className={`composer-box${mic.listening ? ' listening' : ''}`}>
          <input ref={fileInput} type="file" accept={ACCEPT} hidden onChange={(e) => pickFile(e.target.files?.[0])} data-testid="file-input" />
          <button type="button" className="icon-btn" aria-label="Attach a file" onClick={() => fileInput.current?.click()}>
            <Paperclip size={18} />
          </button>
          <textarea
            ref={inputRef}
            rows={1}
            value={mic.listening ? [text, mic.interim].filter(Boolean).join(' ') : text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            placeholder={mic.listening ? 'Listening…' : file ? `Ask about ${file.name}…` : 'Message Nova…'}
            aria-label="Message"
            readOnly={mic.listening}
          />
          {mic.supported && (
            <button type="button" className={`icon-btn${mic.listening ? ' recording' : ''}`} onClick={toggleMic} aria-label={mic.listening ? 'Stop dictation' : 'Dictate with your voice'}>
              {mic.listening ? <MicOff size={18} /> : <Mic size={18} />}
            </button>
          )}
          {busy ? (
            <button type="button" className="send-btn" onClick={ws.stop} aria-label="Stop generating">
              <Square size={16} />
            </button>
          ) : (
            <button type="submit" className="send-btn" disabled={!text.trim()} aria-label="Send message">
              <ArrowUp size={18} />
            </button>
          )}
        </div>
        <p className="muted small composer-hint">Nova can make mistakes. Check important information.</p>
      </form>
    </div>
  )
}
