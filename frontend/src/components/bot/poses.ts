import type { BotState } from './types'

/** Arm angles in radians. An arm hangs straight down at 0; `lift` and `bend` are negative towards the viewer. */
export interface ArmPose {
  lift: number
  /** Away from the body. */
  out: number
  bend: number
  turn: number
}

export const REST: ArmPose = { lift: 0, out: 0.3, bend: -0.4, turn: -0.12 }

/** Where an arm should be now. `side` is 1 for the arm on the viewer's right, -1 for the left. */
export function poseFor(state: BotState, side: 1 | -1, t: number, waving: boolean, level: number): ArmPose {
  const sway = Math.sin(t * 1.5 + side) * 0.05
  if (waving && side === 1) return { lift: -0.1, out: 2.0, bend: -0.1, turn: 0.75 + Math.sin(t * 9) * 0.38 }
  if (state === 'listening' && side === 1) return { lift: -0.15, out: 1.2, bend: -0.2, turn: 2.05 + sway } // hand to its ear
  if (state === 'thinking' && side === -1) return { lift: -0.75, out: 0.12, bend: -1.75, turn: -0.75 + sway } // hand to its chin
  if (state === 'speaking') {
    const beat = Math.sin(t * 2.4 + (side === 1 ? 0 : 1.9))
    return { lift: -0.4 - beat * 0.22, out: 0.5 + beat * 0.16, bend: -1.1 - beat * 0.3 - level * 0.12, turn: 0.25 + beat * 0.25 }
  }
  return { ...REST, out: REST.out + sway, bend: REST.bend + sway }
}

/** Moves `pose` a fraction `k` of the way to `target`, in place. */
export function blendPose(pose: ArmPose, target: ArmPose, k: number) {
  pose.lift += (target.lift - pose.lift) * k
  pose.out += (target.out - pose.out) * k
  pose.bend += (target.bend - pose.bend) * k
  pose.turn += (target.turn - pose.turn) * k
}
