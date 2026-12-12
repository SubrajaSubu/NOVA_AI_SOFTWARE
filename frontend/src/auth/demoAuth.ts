import { uid } from '../lib/util'
import type { NovaUser } from './context'

/**
 * Local demo accounts, used only when Supabase is not configured.
 * Everything lives in this browser's localStorage. NOT a security boundary:
 * it exists so the app can be explored before the Supabase project is set up.
 */
const USERS = 'nova-demo-users'
const SESSION = 'nova-demo-session'

interface Stored extends NovaUser {
  hash: string
}

const load = (): Record<string, Stored> => {
  try {
    return JSON.parse(localStorage.getItem(USERS) ?? '{}')
  } catch {
    return {}
  }
}
const save = (u: Record<string, Stored>) => localStorage.setItem(USERS, JSON.stringify(u))
const strip = ({ hash: _hash, ...u }: Stored): NovaUser => u

async function hash(email: string, password: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`nova:${email}:${password}`))
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}

export const demoAuth = {
  current(): NovaUser | null {
    const id = localStorage.getItem(SESSION)
    const found = Object.values(load()).find((u) => u.id === id)
    return found ? strip(found) : null
  },

  async signUp(name: string, email: string, password: string): Promise<NovaUser> {
    const users = load()
    const e = email.trim().toLowerCase()
    if (users[e]) throw new Error('An account with this email already exists. Log in instead.')
    const user: Stored = { id: uid(), email: e, name: name.trim(), hash: await hash(e, password) }
    users[e] = user
    save(users)
    localStorage.setItem(SESSION, user.id)
    return strip(user)
  },

  async signIn(email: string, password: string): Promise<NovaUser> {
    const e = email.trim().toLowerCase()
    const user = load()[e]
    if (!user || user.hash !== (await hash(e, password))) throw new Error('Incorrect email or password.')
    localStorage.setItem(SESSION, user.id)
    return strip(user)
  },

  signOut() {
    localStorage.removeItem(SESSION)
  },

  updateName(id: string, name: string): NovaUser | null {
    const users = load()
    const entry = Object.values(users).find((u) => u.id === id)
    if (!entry) return null
    entry.name = name.trim()
    save(users)
    return strip(entry)
  },
}
