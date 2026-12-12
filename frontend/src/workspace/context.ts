import { createContext, useContext } from 'react'
import type { FilePayload } from '../lib/ai'

export interface Msg {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: number
  attachment?: string
  pending?: boolean
  error?: boolean
}

export interface Conversation {
  id: string
  title: string
  messages: Msg[]
  updatedAt: number
  voice?: boolean
}

export interface Settings {
  voiceGreeting: boolean
  speakReplies: boolean
  handsFree: boolean
  voiceURI: string
  model: string
}

export interface UsageStats {
  month: string
  messages: number
  inputTokens: number
  outputTokens: number
}

export const DEFAULT_SETTINGS: Settings = {
  voiceGreeting: true,
  speakReplies: false,
  handsFree: true,
  voiceURI: '',
  model: '',
}

export const FREE_MONTHLY_MESSAGES = 100

export interface Workspace {
  conversations: Conversation[]
  settings: Settings
  usage: UsageStats
  models: string[]
  modelsError: string | null
  busyId: string | null
  newConversation(opts?: { voice?: boolean }): string
  deleteConversation(id: string): void
  renameConversation(id: string, title: string): void
  clearHistory(): void
  updateSettings(patch: Partial<Settings>): void
  ask(convId: string, text: string, opts?: { attachment?: FilePayload; voice?: boolean }): Promise<string>
  stop(): void
  waitlist: string[]
  toggleWaitlist(slug: string): void
}

export const WorkspaceContext = createContext<Workspace | null>(null)

export function useWorkspace(): Workspace {
  const ctx = useContext(WorkspaceContext)
  if (!ctx) throw new Error('useWorkspace must be used inside <WorkspaceProvider>')
  return ctx
}
