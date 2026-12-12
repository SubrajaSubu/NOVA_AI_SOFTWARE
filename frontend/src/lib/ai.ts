import { API_BASE } from './config'

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface FilePayload {
  name: string
  mime_type: string
  data: string // base64
}

export interface Usage {
  input_tokens: number
  output_tokens: number
}

const networkError = (e: unknown) =>
  e instanceof TypeError ? new Error("Can't reach the Nova server. Is the backend running on port 8000?") : e

async function readError(res: Response): Promise<Error> {
  try {
    const body = await res.json()
    if (typeof body.detail === 'string') return new Error(body.detail)
    if (Array.isArray(body.detail) && body.detail[0]?.msg) return new Error(String(body.detail[0].msg).replace(/^Value error, /, ''))
  } catch {
    /* not JSON */
  }
  if (res.status === 401) return new Error('Your session expired. Please log in again.')
  return new Error(`Request failed (${res.status}).`)
}

/** Streams a reply from POST /v1/chat (server-sent events). */
export async function streamChat(opts: {
  token: string
  messages: ChatTurn[]
  model?: string
  attachment?: FilePayload
  voice?: boolean
  signal: AbortSignal
  onDelta: (text: string) => void
}): Promise<{ usage?: Usage }> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opts.token}` },
      body: JSON.stringify({ messages: opts.messages, model: opts.model || undefined, attachment: opts.attachment, voice: opts.voice }),
      signal: opts.signal,
    })
  } catch (e) {
    throw networkError(e)
  }
  if (!res.ok || !res.body) throw await readError(res)

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let usage: Usage | undefined
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    const events = buffer.split('\n\n')
    buffer = events.pop() ?? ''
    for (const ev of events) {
      const line = ev.split('\n').find((l) => l.startsWith('data:'))
      if (!line) continue
      const data = JSON.parse(line.slice(5).trim())
      if (data.type === 'delta') opts.onDelta(data.text)
      else if (data.type === 'error') throw new Error(data.message)
      else if (data.type === 'done') usage = data.usage
    }
  }
  return { usage }
}

export async function fetchModels(token: string): Promise<{ models: string[]; default: string; configured: boolean }> {
  try {
    const res = await fetch(`${API_BASE}/v1/chat/models`, { headers: { Authorization: `Bearer ${token}` } })
    if (!res.ok) throw await readError(res)
    return res.json()
  } catch (e) {
    throw networkError(e)
  }
}
