import { API_BASE } from '../lib/config'
import { factoryToken } from './api'

/** What POST /v1/factory/assistant answers. `go`: open `navigate` now (the user asked to open, create or decide). */
export interface FactoryCommandResult {
  handled: boolean
  reply: string
  navigate: string | null
  go: boolean
}

/** Cheap pre-check so ordinary chat never waits on the factory. The backend makes the real decision. */
const MAYBE_FACTORY =
  /\b(projects?|factory|apps?|application|website|prototype|srs|requirements?|architecture|deploy\w*|deliver\w*|approv\w*|authori[sz]e|development|tests?|status|progress|open|show)\b/i

export const NAVIGATE_EVENT = 'nova:navigate'

/**
 * Runs a Software Factory command from NOVA chat or voice. Returns null when the message is not a factory command
 * or the factory is unreachable, so NOVA answers it as normal chat. Never records approvals.
 */
export async function runFactoryCommand(
  text: string,
  auth: { getToken: () => Promise<string | null>; email?: string; name?: string },
): Promise<FactoryCommandResult | null> {
  if (!MAYBE_FACTORY.test(text)) return null
  try {
    const token = await factoryToken(auth.getToken, auth.email, auth.name)
    const r = await fetch(`${API_BASE}/v1/factory/assistant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text: text.slice(0, 4000) }),
      signal: AbortSignal.timeout(5000),
    })
    if (!r.ok) return null
    const out = (await r.json()) as FactoryCommandResult
    return out.handled ? out : null
  } catch {
    return null
  }
}

/** Plain text for speech: no Markdown marks. */
export const spoken = (md: string) => md.replace(/[*`_#]/g, '').replace(/^- /gm, '').replace(/\n+/g, '. ')
