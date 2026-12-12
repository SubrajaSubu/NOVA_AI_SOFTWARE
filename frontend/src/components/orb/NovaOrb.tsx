import { lazy, Suspense, useState } from 'react'
import type { LevelRef, OrbState } from './types'

const NovaOrbCanvas = lazy(() => import('./NovaOrbCanvas'))

function webglAvailable() {
  try {
    const c = document.createElement('canvas')
    return Boolean(c.getContext('webgl2') ?? c.getContext('webgl'))
  } catch {
    return false
  }
}

const LABELS: Record<OrbState, string> = {
  idle: 'Nova is ready',
  listening: 'Nova is listening',
  thinking: 'Nova is thinking',
  speaking: 'Nova is speaking',
}

/** The 3D assistant core. Falls back to a CSS glow when WebGL is unavailable. */
export function NovaOrb({ state = 'idle', levelRef, className = '' }: { state?: OrbState; levelRef?: LevelRef; className?: string }) {
  const [webgl] = useState(webglAvailable)
  const fallback = <div className="orb-fallback" />
  return (
    <div className={`orb ${className}`} data-state={state} role="img" aria-label={LABELS[state]}>
      {webgl ? <Suspense fallback={fallback}><NovaOrbCanvas state={state} levelRef={levelRef} /></Suspense> : fallback}
      <div className="orb-hud" aria-hidden="true" />
    </div>
  )
}
