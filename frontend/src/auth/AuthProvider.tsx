import type { User } from '@supabase/supabase-js'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase } from '../lib/config'
import { AuthContext, type AuthApi, type NovaUser } from './context'
import { demoAuth } from './demoAuth'

const fromSupabase = (u: User | null | undefined): NovaUser | null =>
  u
    ? {
        id: u.id,
        email: u.email ?? '',
        name: (u.user_metadata?.full_name as string | undefined) || (u.email ?? 'there').split('@')[0],
      }
    : null

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<NovaUser | null>(() => (supabase ? null : demoAuth.current()))
  const [loading, setLoading] = useState(Boolean(supabase))

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => {
      setUser(fromSupabase(data.session?.user))
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setUser(fromSupabase(session?.user)))
    return () => data.subscription.unsubscribe()
  }, [])

  const api = useMemo<AuthApi>(() => {
    const sb = supabase
    if (sb) {
      return {
        user,
        loading,
        mode: 'supabase',
        async signIn(email, password) {
          const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password })
          if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Incorrect email or password.' : error.message)
        },
        async signUp(name, email, password) {
          const { data, error } = await sb.auth.signUp({
            email: email.trim(),
            password,
            options: { data: { full_name: name.trim() }, emailRedirectTo: `${location.origin}/login` },
          })
          if (error) throw new Error(error.message)
          return { needsConfirmation: !data.session }
        },
        async signOut() {
          await sb.auth.signOut()
        },
        async resetPassword(email) {
          const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${location.origin}/login` })
          if (error) throw new Error(error.message)
        },
        async updateName(name) {
          const { data, error } = await sb.auth.updateUser({ data: { full_name: name.trim() } })
          if (error) throw new Error(error.message)
          setUser(fromSupabase(data.user))
        },
        async getToken() {
          const { data } = await sb.auth.getSession()
          return data.session?.access_token ?? null
        },
      }
    }
    return {
      user,
      loading,
      mode: 'demo',
      async signIn(email, password) {
        setUser(await demoAuth.signIn(email, password))
      },
      async signUp(name, email, password) {
        setUser(await demoAuth.signUp(name, email, password))
        return { needsConfirmation: false }
      },
      async signOut() {
        demoAuth.signOut()
        setUser(null)
      },
      async resetPassword() {
        throw new Error('Password reset needs Supabase. In demo mode, create a new account instead.')
      },
      async updateName(name) {
        if (user) setUser(demoAuth.updateName(user.id, name))
      },
      async getToken() {
        return null
      },
    }
  }, [user, loading])

  return <AuthContext.Provider value={api}>{children}</AuthContext.Provider>
}
