import { lazy, Suspense, useState } from 'react'
import type { BotState, LevelRef } from './types'

const BotCanvas = lazy(() => import('./BotCanvas'))

function webglAvailable() {
  try {
    const c = document.createElement('canvas')
    return Boolean(c.getContext('webgl2') ?? c.getContext('webgl'))
  } catch {
    return false
  }
}

const LABELS: Record<BotState, string> = {
  idle: 'Nova, a holographic robot, is ready',
  listening: 'Nova is listening',
  thinking: 'Nova is thinking',
  speaking: 'Nova is speaking',
}

/** Nova, the 3D robot. `view="bust"` frames the head for small spots. Falls back to a CSS glow without WebGL. */
export function NovaBot({ state = 'idle', levelRef, className = '', view = 'full' }: { state?: BotState; levelRef?: LevelRef; className?: string; view?: 'full' | 'bust' }) {
  const [webgl] = useState(webglAvailable)
  const fallback = <div className="bot-fallback" />
  return (
    <div className={`bot ${className}`} data-state={state} role="img" aria-label={LABELS[state]}>
      {webgl ? <Suspense fallback={fallback}><BotCanvas state={state} levelRef={levelRef} view={view} /></Suspense> : fallback}
      <div className="bot-hud" aria-hidden="true" />
    </div>
  )
}
