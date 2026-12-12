import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined

/** Supabase client, or null when not configured (the app then runs in local demo mode). */
export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null

/** FastAPI base URL. In development Vite proxies /api to http://localhost:8000. */
export const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? '/api').replace(/\/$/, '')
