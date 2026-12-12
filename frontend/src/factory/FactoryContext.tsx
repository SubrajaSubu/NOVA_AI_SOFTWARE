import { createContext, useContext, type ReactNode } from 'react'
import { useFactoryQuery, type FactoryContext as Ctx, type FactoryError } from './api'

interface Value {
  ctx: Ctx | null
  error: FactoryError | null
  loading: boolean
  reload: () => Promise<void>
}

const C = createContext<Value | null>(null)

export function FactoryProvider({ children }: { children: ReactNode }) {
  const q = useFactoryQuery<Ctx>('/context')
  return <C.Provider value={{ ctx: q.data, error: q.error, loading: q.loading, reload: q.reload }}>{children}</C.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFactory(): Value {
  const v = useContext(C)
  if (!v) throw new Error('useFactory must be used inside <FactoryProvider>')
  return v
}
