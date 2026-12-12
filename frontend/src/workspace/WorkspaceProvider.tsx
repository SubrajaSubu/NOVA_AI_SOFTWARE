import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/context'
import { NAVIGATE_EVENT, runFactoryCommand, spoken } from '../factory/assistant'
import { fetchModels, streamChat } from '../lib/ai'
import { demoReply, streamText } from '../lib/demoBrain'
import { monthKey, uid } from '../lib/util'
import {
  DEFAULT_SETTINGS,
  WorkspaceContext,
  type Conversation,
  type Msg,
  type Settings,
  type UsageStats,
  type Workspace,
} from './context'

/** State persisted in localStorage under a per-user key. */
function useStored<T>(key: string, initial: T, merge = false) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      if (!raw) return initial
      const parsed = JSON.parse(raw)
      return merge ? { ...initial, ...parsed } : parsed
    } catch {
      return initial
    }
  })
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(value))
  }, [key, value])
  return [value, setValue] as const
}

const titleFrom = (text: string) => {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length > 42 ? `${t.slice(0, 40)}…` : t || 'New chat'
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { user, mode, getToken } = useAuth()
  const prefix = `nova:${user?.id ?? 'anon'}:`
  const [conversations, setConversations] = useStored<Conversation[]>(`${prefix}conversations`, [])
  const [settings, setSettings] = useStored<Settings>(`${prefix}settings`, DEFAULT_SETTINGS, true)
  const [usage, setUsage] = useStored<UsageStats>(`${prefix}usage`, { month: monthKey(), messages: 0, inputTokens: 0, outputTokens: 0 })
  const [waitlist, setWaitlist] = useStored<string[]>(`${prefix}waitlist`, [])
  const [models, setModels] = useState<string[]>(mode === 'demo' ? ['nova-demo'] : [])
  const [modelsError, setModelsError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const convRef = useRef(conversations)
  useEffect(() => {
    convRef.current = conversations
  }, [conversations])

  useEffect(() => {
    if (mode !== 'supabase') return
    let cancelled = false
    getToken()
      .then((token) => (token ? fetchModels(token) : Promise.reject(new Error('Not signed in'))))
      .then((r) => {
        if (cancelled) return
        setModels(r.models)
        setModelsError(r.configured ? null : 'The server has no GEMINI_API_KEY yet, so chat replies will fail.')
      })
      .catch((e: Error) => !cancelled && setModelsError(e.message))
    return () => {
      cancelled = true
    }
  }, [mode, getToken])

  const patchConv = useCallback(
    (id: string, fn: (c: Conversation) => Conversation) =>
      setConversations((all) => all.map((c) => (c.id === id ? fn(c) : c))),
    [setConversations],
  )
  const patchMsg = useCallback(
    (convId: string, msgId: string, fn: (m: Msg) => Msg) =>
      patchConv(convId, (c) => ({ ...c, messages: c.messages.map((m) => (m.id === msgId ? fn(m) : m)) })),
    [patchConv],
  )

  const newConversation = useCallback(
    (opts: { voice?: boolean } = {}) => {
      const conv: Conversation = { id: uid(), title: opts.voice ? 'Voice session' : 'New chat', messages: [], updatedAt: Date.now(), voice: opts.voice }
      setConversations((all) => [conv, ...all])
      convRef.current = [conv, ...convRef.current]
      return conv.id
    },
    [setConversations],
  )

  const ask = useCallback<Workspace['ask']>(
    async (convId, text, opts = {}) => {
      const prior = convRef.current.find((c) => c.id === convId)?.messages ?? []
      const userMsg: Msg = { id: uid(), role: 'user', content: text, createdAt: Date.now(), attachment: opts.attachment?.name }
      const reply: Msg = { id: uid(), role: 'assistant', content: '', createdAt: Date.now(), pending: true }
      patchConv(convId, (c) => ({
        ...c,
        title: c.messages.length === 0 && !c.voice ? titleFrom(text) : c.title,
        messages: [...c.messages, userMsg, reply],
        updatedAt: Date.now(),
      }))

      abortRef.current?.abort()
      const ctrl = new AbortController()
      abortRef.current = ctrl
      setBusyId(convId)
      let acc = ''
      const onDelta = (d: string) => {
        acc += d
        const snapshot = acc
        patchMsg(convId, reply.id, (m) => ({ ...m, content: snapshot }))
      }
      try {
        let tokens = { input_tokens: 0, output_tokens: 0 }
        // Software Factory commands ("build me an app for ...", "approve the prototype"): answered by the factory,
        // everything else falls through to normal chat unchanged. Approvals only open the review dialog.
        const cmd = opts.attachment ? null : await runFactoryCommand(text, { getToken, email: user?.email, name: user?.name })
        if (ctrl.signal.aborted) throw new DOMException('Aborted', 'AbortError')
        if (cmd) {
          await streamText(opts.voice ? spoken(cmd.reply) : cmd.reply, onDelta, ctrl.signal)
          if (cmd.go && cmd.navigate) window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: cmd.navigate }))
        } else if (mode === 'demo') {
          await streamText(demoReply(text, user?.name ?? '', opts.voice), onDelta, ctrl.signal)
        } else {
          const token = await getToken()
          if (!token) throw new Error('Your session expired. Please log in again.')
          const history = [...prior.filter((m) => !m.error && !m.pending && m.content), userMsg]
            .slice(-20)
            .map(({ role, content }) => ({ role, content }))
          const r = await streamChat({ token, messages: history, model: settings.model || undefined, attachment: opts.attachment, voice: opts.voice, signal: ctrl.signal, onDelta })
          if (r.usage) tokens = r.usage
        }
        patchMsg(convId, reply.id, (m) => ({ ...m, pending: false, content: acc || '_No reply._' }))
        setUsage((u) => {
          const base = u.month === monthKey() ? u : { month: monthKey(), messages: 0, inputTokens: 0, outputTokens: 0 }
          return { ...base, messages: base.messages + 1, inputTokens: base.inputTokens + tokens.input_tokens, outputTokens: base.outputTokens + tokens.output_tokens }
        })
        return acc
      } catch (e) {
        if (ctrl.signal.aborted) {
          patchMsg(convId, reply.id, (m) => ({ ...m, pending: false, content: acc ? `${acc} …` : '_Stopped._' }))
        } else {
          const message = e instanceof Error ? e.message : 'Something went wrong.'
          patchMsg(convId, reply.id, (m) => ({ ...m, pending: false, error: true, content: message }))
        }
        return ''
      } finally {
        if (abortRef.current === ctrl) abortRef.current = null
        setBusyId((b) => (b === convId ? null : b))
      }
    },
    [mode, user?.name, user?.email, getToken, settings.model, patchConv, patchMsg, setUsage],
  )

  const value = useMemo<Workspace>(
    () => ({
      conversations,
      settings,
      usage: usage.month === monthKey() ? usage : { month: monthKey(), messages: 0, inputTokens: 0, outputTokens: 0 },
      models,
      modelsError,
      busyId,
      newConversation,
      deleteConversation: (id) => setConversations((all) => all.filter((c) => c.id !== id)),
      renameConversation: (id, title) => patchConv(id, (c) => ({ ...c, title: title.trim() || c.title })),
      clearHistory: () => setConversations([]),
      updateSettings: (patch) => setSettings((s) => ({ ...s, ...patch })),
      ask,
      stop: () => abortRef.current?.abort(),
      waitlist,
      toggleWaitlist: (slug) => setWaitlist((w) => (w.includes(slug) ? w.filter((s) => s !== slug) : [...w, slug])),
    }),
    [conversations, settings, usage, models, modelsError, busyId, newConversation, setConversations, patchConv, setSettings, ask, waitlist, setWaitlist],
  )

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}
