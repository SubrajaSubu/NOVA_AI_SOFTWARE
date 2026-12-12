import { firstName, partOfDay } from './util'

/**
 * Offline replies for demo mode (no Supabase/Gemini configured yet).
 * Handles a few everyday intents so voice and chat can be tried end to end.
 */
export function demoReply(input: string, name: string, voice = false): string {
  const t = input.toLowerCase()
  const now = new Date()
  const who = firstName(name)

  if (/\b(hi|hello|hey|namaste|good (morning|afternoon|evening))\b/.test(t))
    return `Good ${partOfDay()}, ${who}. Nova is online and ready. What would you like to work on?`
  if (/\btime\b/.test(t)) return `It's ${now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`
  if (/\b(date|day|today)\b/.test(t))
    return `Today is ${now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.`
  if (/\b(who|what) are you\b|\byour name\b/.test(t))
    return "I'm Nova, the assistant built into your Nova AI workspace. I can chat, read your documents and talk with you by voice."
  if (/\bjoke\b/.test(t)) return 'Why did the neural network cross the road? It was trained on the other side.'
  if (/\b(thank|thanks)\b/.test(t)) return `Anytime, ${who}.`
  if (/\b(what can you do|help|features)\b/.test(t))
    return voice
      ? 'I can answer questions, summarise documents, and talk with you hands-free. Agents and team workspaces are coming soon.'
      : [
          'Here is what I can do in this workspace:',
          '',
          '- **Chat** about anything, with history saved per conversation',
          '- **Ask your documents**: attach a PDF or image with the 📎 button',
          '- **Voice mode**: talk to me hands-free and hear answers aloud',
          '- **Choose your model** in the chat header',
          '',
          '_Agents with guardrails and team workspaces are coming soon._',
        ].join('\n')

  return voice
    ? "I'm running in demo mode, so I can only handle simple things like the time, the date or a greeting. Connect Gemini on the server to unlock full answers."
    : [
        `You said: _"${input.trim().slice(0, 200)}"_`,
        '',
        "I'm running in **demo mode**, so my answers are limited to simple things like the time, the date and greetings.",
        '',
        'To get full AI answers:',
        '1. Create a free Supabase project and add its URL and publishable key to `frontend/.env`',
        '2. Add your `GEMINI_API_KEY` to `backend/.env` and start the backend',
      ].join('\n')
}

/** Emits `text` in small chunks so demo replies stream like real ones. */
export async function streamText(text: string, onDelta: (t: string) => void, signal: AbortSignal, delay = 18) {
  const tokens = text.match(/\S+\s*|\s+/g) ?? []
  await new Promise((r) => setTimeout(r, 350))
  for (const tok of tokens) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
    onDelta(tok)
    await new Promise((r) => setTimeout(r, delay))
  }
}
