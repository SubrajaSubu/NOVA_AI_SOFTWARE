import { createContext, useContext } from 'react'

export interface NovaUser {
  id: string
  email: string
  name: string
}

export type AuthMode = 'supabase' | 'demo'

export interface AuthApi {
  user: NovaUser | null
  loading: boolean
  mode: AuthMode
  signIn(email: string, password: string): Promise<void>
  signUp(name: string, email: string, password: string): Promise<{ needsConfirmation: boolean }>
  signOut(): Promise<void>
  resetPassword(email: string): Promise<void>
  updateName(name: string): Promise<void>
  getToken(): Promise<string | null>
}

export const AuthContext = createContext<AuthApi | null>(null)

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
