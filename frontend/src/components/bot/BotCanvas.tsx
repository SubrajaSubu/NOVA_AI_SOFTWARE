import { Canvas, useFrame } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { mouthLevel } from '../../lib/voice'
import { armGeometry, forearmGeometry, HEAD, headGeometry, torsoGeometry } from './botGeometry'
import { blendPose, poseFor, REST, type ArmPose } from './poses'
import type { BotState, LevelRef } from './types'

/* Nova: a hovering holographic robot. Its face is a screen drawn in the head shader (eyes, smile, voice wave); arms,
   head and body are posed every frame from the current state. The voice wave follows mouthLevel in lib/voice. */

// [armour, shade, light]
const PALETTE: Record<BotState, [string, string, string]> = {
  idle: ['#38a8ff', '#3a35d8', '#7dd3fc'],
  listening: ['#19d3b8', '#0a6cd8', '#5eead4'],
  thinking: ['#a274ff', '#4338ca', '#d8b4fe'],
  speaking: ['#35c4ff', '#5a3df0', '#a5f3fc'],
}

const partVertex = /* glsl */ `
varying vec3 vRest, vNormal, vView;
varying float vHeight;
uniform float uTime, uGlitch;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  // Projection glitch: a thin slice slips sideways for a moment.
  world.x += step(0.93, sin(world.y * 9.0 + uTime * 31.0)) * uGlitch * 0.09;
  vec4 mv = viewMatrix * world;
  vRest = position; vHeight = world.y;
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`

// KIND: 0 armour, 1 head with face screen, 2 torso with chest core, 3 dark joint, 4 light
const partFragment = /* glsl */ `
uniform float uTime, uTalk, uBlink, uHappy, uThink, uListen;
uniform vec3 uCoat, uShade, uAccent;
uniform vec2 uLook;
varying vec3 vRest, vNormal, vView;
varying float vHeight;

float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float lit(float d) { return smoothstep(0.006, -0.006, d) + 0.3 * exp(-max(d, 0.0) * 34.0); }

vec3 screen(vec2 p, float edge, float facing) {
  vec3 c = mix(vec3(0.004, 0.010, 0.030), uShade * 0.10, 0.5 + 0.5 * p.y);
  vec2 e = p - uLook * vec2(0.050, 0.035) - vec2(0.0, 0.045);
  e.x = abs(e.x) - 0.185;
  float open = max(0.10, (1.0 - uBlink) * (1.0 + 0.16 * uListen));
  float eye = box(e, vec2(0.050, 0.083 * open), 0.048 * min(open, 1.0));
  float arc = max(abs(length(e + vec2(0.0, 0.035)) - 0.066) - 0.019, -(e.y + 0.028));
  float light = lit(mix(eye, arc, step(0.5, uHappy)));
  // Mouth: a smile that turns into a voice wave while talking.
  vec2 m = p - uLook * vec2(0.032, 0.020) - vec2(0.0, -0.135);
  float talk = clamp(uTalk, 0.0, 1.0);
  float cell = floor(m.x / 0.030 + 0.5);
  float bar = (0.012 + talk * 0.085 * abs(sin(cell * 1.9 + uTime * 13.0)) ) * smoothstep(0.17, 0.02, abs(cell * 0.030));
  float wave = box(vec2(m.x - cell * 0.030, m.y), vec2(0.0095, bar), 0.009);
  float smile = max(abs(m.y + 0.018 - m.x * m.x * 3.0) - 0.011, abs(m.x) - 0.095);
  float mouth = mix(lit(smile), lit(wave), smoothstep(0.03, 0.12, talk));
  float dot3 = clamp(floor(m.x / 0.075 + 0.5), -1.0, 1.0);
  float pulse = 0.5 + 0.5 * sin(uTime * 5.0 - dot3 * 1.3);
  float dots = lit(length(vec2(m.x - dot3 * 0.075, m.y)) - 0.016 - 0.008 * pulse) * (0.45 + 0.55 * pulse);
  light += mix(mouth, dots, uThink);
  c += mix(uAccent, vec3(1.0), 0.25) * light * (0.88 + 0.12 * sin(p.y * 420.0));
  // Glass reflection and a lit frame.
  c += uAccent * 0.10 * smoothstep(0.02, 0.0, abs(p.x * 0.5 + p.y - 0.20)) * step(0.0, p.y);
  c += uAccent * 0.75 * smoothstep(0.10, 0.0, abs(edge - 0.97));
  return c + uCoat * pow(1.0 - facing, 3.0) * 0.5;
}

void main() {
#if KIND == 4
  gl_FragColor = vec4(uAccent * (1.0 + uTalk * 0.6), 1.0);
#else
  vec3 n = normalize(vNormal), v = normalize(vView);
  float facing = clamp(dot(n, v), 0.0, 1.0);
  float rim = pow(1.0 - facing, 2.6);
  vec3 l = normalize(vec3(-0.5, 0.8, 0.65));
  float key = max(dot(n, l), 0.0);
  float fill = max(dot(n, normalize(vec3(0.9, -0.1, 0.3))), 0.0);
  float spec = pow(max(dot(n, normalize(l + v)), 0.0), 46.0);
  vec3 armour = mix(mix(uShade, uCoat, clamp(vHeight * 0.45 - 0.15, 0.0, 1.0)), vec3(0.86, 0.95, 1.0), 0.34);
  #if KIND == 3
  armour = uShade * 0.30;
  #endif
  vec3 c = armour * (0.06 + 0.56 * key + 0.13 * fill) + vec3(0.8, 0.95, 1.0) * spec * 0.5;
  c += mix(uAccent, uCoat, 0.4) * rim * 0.85;
  // Hologram: fine slices and a band of light travelling up.
  float slice = abs(fract(vHeight * 24.0) - 0.5) / max(fwidth(vHeight * 24.0), 1e-4);
  c += uAccent * (1.0 - smoothstep(0.2, 1.3, slice)) * (0.05 + 0.14 * rim);
  float away = (vHeight - (fract(uTime * 0.15) * 3.8 - 0.4)) * 9.0;
  c += uAccent * exp(-away * away) * 0.26;
  #if KIND == 1
  vec2 q = abs(vRest.xy - vec2(0.0, -0.005)) / vec2(0.455, 0.290);
  float edge = pow(pow(q.x, 3.4) + pow(q.y, 3.4), 1.0 / 3.4);
  if (vRest.z > 0.0 && edge < 1.0) c = screen(vRest.xy, edge, facing);
  #endif
  #if KIND == 2
  if (vRest.z > 0.0) {
    float d = length(vRest.xy - vec2(0.0, 1.30));
    float beat = 0.75 + 0.25 * sin(uTime * 2.2) + uTalk * 0.7;
    c = mix(c, vec3(0.01, 0.02, 0.06), smoothstep(0.125, 0.115, d));
    c += uAccent * beat * (smoothstep(0.062, 0.030, d) + 0.9 * smoothstep(0.012, 0.0, abs(d - 0.098)));
  }
  c += uAccent * 0.8 * smoothstep(0.010, 0.0, abs(vRest.y - 0.93));
  #endif
  c *= 0.90 + 0.10 * sin(gl_FragCoord.y * 1.5 - uTime * 5.0);
  gl_FragColor = vec4(c, 1.0);
#endif
}`

const uvVertex = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const beamFragment = /* glsl */ `
uniform float uTime; uniform vec3 uAccent; varying vec2 vUv;
void main() {
  float rays = 0.55 + 0.45 * sin(vUv.x * 75.0 + sin(uTime * 0.6) * 3.0) * sin(vUv.x * 31.0 - uTime * 0.5);
  gl_FragColor = vec4(uAccent * pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.6) * rays * 0.17, 1.0);
}`
const jetFragment = /* glsl */ `
uniform float uTime; uniform vec3 uAccent; varying vec2 vUv;
void main() {
  float flow = 0.6 + 0.4 * sin(vUv.y * 26.0 + uTime * 11.0);
  gl_FragColor = vec4(uAccent * pow(clamp(vUv.y, 0.0, 1.0), 2.0) * flow * 0.5, 1.0);
}`
const ringFragment = /* glsl */ `uniform vec3 uAccent; void main() { gl_FragColor = vec4(uAccent * 0.75, 1.0); }`
const barVertex = /* glsl */ `void main() { gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`
const barFragment = /* glsl */ `uniform vec3 uCoat; void main() { gl_FragColor = vec4(uCoat * 0.8, 1.0); }`

const BARS = 72
const DUST = 240
// Random seeds for the rising particles (made once).
const SEEDS = Float32Array.from({ length: DUST * 4 }, () => Math.random())
const DUST_POSITIONS = new Float32Array(DUST * 3)
const dustVertex = /* glsl */ `
attribute vec4 aSeed; uniform float uTime; varying float vA;
void main() {
  float h = fract(aSeed.x + uTime * (0.025 + aSeed.y * 0.05));
  float a = aSeed.z * 6.2832 + uTime * 0.12 * (aSeed.w - 0.3);
  float r = 0.9 + aSeed.w * 1.4;
  vA = sin(h * 3.1416) * (0.4 + 0.6 * aSeed.y);
  vec4 mv = modelViewMatrix * vec4(cos(a) * r, h * 3.3, sin(a) * r, 1.0);
  gl_PointSize = (9.0 + aSeed.y * 18.0) / -mv.z;
  gl_Position = projectionMatrix * mv;
}`
const dustFragment = /* glsl */ `
uniform vec3 uAccent; varying float vA;
void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(uAccent * max(vA, 0.0) * smoothstep(0.5, 0.0, d), 1.0); }`

const RINGS = [
  { r: 1.16, w: 0.012, arc: Math.PI * 2, speed: 0 },
  { r: 1.28, w: 0.035, arc: Math.PI * 0.6, speed: 0.5 },
  { r: 1.28, w: 0.035, arc: Math.PI * 0.35, speed: 0.5 },
  { r: 1.72, w: 0.01, arc: Math.PI * 1.7, speed: -0.25 },
  { r: 1.82, w: 0.028, arc: Math.PI * 0.3, speed: -0.6 },
]
const SIDES = [1, -1] as const
const glow = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false } as const

/** Pointer position relative to the robot, from anywhere on the page (-1 to 1). */
function usePointer(box: React.RefObject<HTMLDivElement | null>) {
  const pointer = useRef({ x: 0, y: 0, at: -1e9 })
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const r = box.current?.getBoundingClientRect()
      if (!r) return
      const clamp = (v: number) => Math.max(-1, Math.min(1, v))
      pointer.current = { x: clamp((e.clientX - r.left - r.width / 2) / 600), y: clamp((r.top + r.height * 0.35 - e.clientY) / 400), at: performance.now() }
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => window.removeEventListener('pointermove', move)
  }, [box])
  return pointer
}

type Pointer = ReturnType<typeof usePointer>

function Bot({ state, levelRef, calm, pointer }: { state: BotState; levelRef?: LevelRef; calm: boolean; pointer: Pointer }) {
  const body = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  const shoulders = useRef<(THREE.Group | null)[]>([])
  const elbows = useRef<(THREE.Group | null)[]>([])
  const rings = useRef<THREE.Group>(null)
  const bars = useRef<THREE.InstancedMesh>(null)
  const u = useMemo(
    () => ({
      uTime: { value: 0 },
      uGlitch: { value: 0 },
      uTalk: { value: 0 },
      uBlink: { value: 0 },
      uHappy: { value: 0 },
      uThink: { value: 0 },
      uListen: { value: 0 },
      uLook: { value: new THREE.Vector2() },
      uCoat: { value: new THREE.Color(PALETTE.idle[0]) },
      uShade: { value: new THREE.Color(PALETTE.idle[1]) },
      uAccent: { value: new THREE.Color(PALETTE.idle[2]) },
    }),
    [],
  )
  const mat = useMemo(() => {
    const make = (kind: number) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: partVertex, fragmentShader: partFragment, defines: { KIND: kind }, toneMapped: false })
    return { armour: make(0), head: make(1), torso: make(2), joint: make(3), light: make(4) }
  }, [u])
  useEffect(() => () => Object.values(mat).forEach((m) => m.dispose()), [mat])
  const tmp = useMemo(() => ({ color: new THREE.Color(), dummy: new THREE.Object3D() }), [])
  // Timers for small life signs. The robot waves when it appears, then now and then while idle.
  const life = useRef({ t: 0, blink: 2, glance: 3, lookX: 0, lookY: 0, glitch: 7, wave: 0.5, level: 0 })
  const arms = useRef<ArmPose[]>([{ ...REST }, { ...REST }])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const l = life.current
    l.t += dt
    const t = l.t
    const move = calm ? 0 : 1 // reduced motion: only the face, colours and poses change
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)

    const [coat, shade, accent] = PALETTE[state]
    u.uCoat.value.lerp(tmp.color.set(coat), ease(4))
    u.uShade.value.lerp(tmp.color.set(shade), ease(4))
    u.uAccent.value.lerp(tmp.color.set(accent), ease(4))

    const level = state === 'speaking' ? mouthLevel() : state === 'listening' ? (levelRef?.current ?? 0) : 0
    l.level += (level - l.level) * ease(18)
    u.uTalk.value = state === 'listening' ? 0 : l.level
    u.uThink.value += ((state === 'thinking' ? 1 : 0) - u.uThink.value) * ease(8)
    u.uListen.value += ((state === 'listening' ? 1 : 0) - u.uListen.value) * ease(8)
    u.uTime.value = t * move

    if (t > l.wave + 2.8) l.wave = t + 11 + Math.random() * 8
    const waving = !calm && state === 'idle' && t > l.wave
    u.uHappy.value = waving ? 1 : 0

    if (t > l.glance) {
      l.lookX = (Math.random() - 0.5) * 1.1
      l.lookY = (Math.random() - 0.5) * 0.5
      l.glance = t + 2.5 + Math.random() * 3.5
    }
    const following = performance.now() - pointer.current.at < 5000
    let lookX = waving ? 0 : following ? pointer.current.x : l.lookX
    let lookY = waving ? 0 : following ? pointer.current.y : l.lookY
    let roll = Math.sin(t * 0.6) * 0.04
    if (state === 'listening') {
      lookX *= 0.3
      lookY *= 0.3
      roll = -0.16
    } else if (state === 'thinking') {
      lookX = 0.5 + Math.sin(t * 0.8) * 0.15
      lookY = 0.75
      roll = 0.1
    } else if (state === 'speaking') {
      lookX = lookX * 0.4 + Math.sin(t * 1.2) * 0.2
      lookY = Math.sin(t * 2.3) * 0.16
      roll = Math.sin(t * 1.4) * 0.07
    }
    const k = ease(5)
    u.uLook.value.x += (lookX * move - u.uLook.value.x) * ease(9)
    u.uLook.value.y += (lookY * move - u.uLook.value.y) * ease(9)
    if (head.current) {
      const r = head.current.rotation
      r.y += (lookX * 0.5 * move - r.y) * k
      r.x += (-lookY * 0.26 * move - r.x) * k
      r.z += (roll * move - r.z) * k
    }
    if (body.current) {
      const b = body.current
      b.position.y = (0.05 + Math.sin(t * 1.5) * 0.055) * move
      b.position.x = Math.sin(t * 0.55) * 0.05 * move
      b.rotation.z = -Math.sin(t * 0.55 + 0.6) * 0.035 * move
      b.rotation.y += ((lookX * 0.16 + Math.sin(t * 0.4) * 0.1) * move - b.rotation.y) * ease(2.5)
    }

    // Blink: the eyes close for about 0.16 s.
    if (t > l.blink + 0.16) l.blink = t + 1.8 + Math.random() * 3.5
    u.uBlink.value = t > l.blink ? Math.sin(((t - l.blink) / 0.16) * Math.PI) * move : 0

    SIDES.forEach((side, i) => {
      const pose = arms.current[i]
      blendPose(pose, poseFor(state, side, t * move, waving, l.level), ease(waving ? 9 : 6))
      shoulders.current[i]?.rotation.set(pose.lift, 0, side * pose.out)
      elbows.current[i]?.rotation.set(pose.bend, 0, side * pose.turn)
    })

    if (t > l.glitch + 0.12) l.glitch = t + 6 + Math.random() * 8
    u.uGlitch.value = t > l.glitch ? move : 0

    const spin = (state === 'thinking' ? 3 : 1 + l.level) * move
    rings.current?.children.forEach((r, i) => {
      r.rotation.z += dt * RINGS[i].speed * spin
    })

    // Sound ring around the projector.
    if (bars.current) {
      for (let i = 0; i < BARS; i++) {
        const a = (i / BARS) * Math.PI * 2
        const wave = Math.abs(Math.sin(i * 0.9 + t * 7 * move) * Math.sin(i * 0.37 - t * 4.3 * move))
        const h = 0.025 + (0.02 + l.level * 0.45) * wave
        tmp.dummy.position.set(Math.cos(a) * 1.5, h / 2, Math.sin(a) * 1.5)
        tmp.dummy.rotation.y = -a
        tmp.dummy.scale.set(1, h, 1)
        tmp.dummy.updateMatrix()
        bars.current.setMatrixAt(i, tmp.dummy.matrix)
      }
      bars.current.instanceMatrix.needsUpdate = true
    }
  })

  return (
    <group>
      <group ref={body}>
        <mesh geometry={torsoGeometry()} material={mat.torso} />
        {/* Hover jet */}
        <mesh material={mat.light} position={[0, 0.6, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.15, 0.018, 10, 48]} />
        </mesh>
        <mesh position={[0, 0.35, 0]}>
          <cylinderGeometry args={[0.14, 0.3, 0.5, 40, 1, true]} />
          <shaderMaterial uniforms={u} vertexShader={uvVertex} fragmentShader={jetFragment} {...glow} side={THREE.DoubleSide} />
        </mesh>
        {/* Neck */}
        <mesh material={mat.joint} position={[0, 1.67, 0]}>
          <cylinderGeometry args={[0.13, 0.17, 0.2, 32]} />
        </mesh>
        <mesh material={mat.light} position={[0, 1.68, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.15, 0.011, 8, 48]} />
        </mesh>

        <group ref={head} position={[0, HEAD.pivot, 0]}>
          <group position={[0, HEAD.lift, 0]}>
            <mesh geometry={headGeometry()} material={mat.head} />
            {SIDES.map((s) => (
              <group key={s} position={[s * HEAD.rx, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
                <mesh material={mat.joint}>
                  <cylinderGeometry args={[0.15, 0.15, 0.1, 40]} />
                </mesh>
                <mesh material={mat.armour} position={[0, -s * 0.05, 0]}>
                  <cylinderGeometry args={[0.1, 0.1, 0.05, 32]} />
                </mesh>
                <mesh material={mat.light} position={[0, -s * 0.05, 0]} rotation={[Math.PI / 2, 0, 0]}>
                  <torusGeometry args={[0.125, 0.011, 8, 40]} />
                </mesh>
              </group>
            ))}
            <mesh material={mat.joint} position={[0, HEAD.ry + 0.1, 0]}>
              <cylinderGeometry args={[0.012, 0.022, 0.22, 12]} />
            </mesh>
            <mesh material={mat.light} position={[0, HEAD.ry + 0.23, 0]}>
              <sphereGeometry args={[0.042, 20, 16]} />
            </mesh>
          </group>
        </group>

        {SIDES.map((s, i) => (
          <group key={s} ref={(g) => { shoulders.current[i] = g }} position={[s * 0.54, 1.4, 0]}>
            <mesh material={mat.armour}>
              <sphereGeometry args={[0.135, 32, 24]} />
            </mesh>
            <mesh geometry={armGeometry()} material={mat.joint} />
            <group ref={(g) => { elbows.current[i] = g }} position={[0, -0.36, 0]}>
              <mesh material={mat.light}>
                <sphereGeometry args={[0.062, 20, 16]} />
              </mesh>
              <mesh geometry={forearmGeometry()} material={mat.armour} />
              <mesh material={mat.light} position={[0, -0.37, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.083, 0.01, 8, 32]} />
              </mesh>
              {/* Hand: palm, three fingers and a thumb */}
              <group position={[0, -0.45, 0]}>
                <mesh material={mat.joint} scale={[1, 1, 0.65]}>
                  <sphereGeometry args={[0.078, 24, 18]} />
                </mesh>
                {[-1, 0, 1].map((f) => (
                  <mesh key={f} material={mat.armour} position={[f * 0.046, -0.1 + Math.abs(f) * 0.012, 0]} rotation={[0, 0, f * 0.2]}>
                    <capsuleGeometry args={[0.021, 0.075, 6, 14]} />
                  </mesh>
                ))}
                <mesh material={mat.armour} position={[-s * 0.088, -0.02, 0.02]} rotation={[0, 0, -s * 0.9]}>
                  <capsuleGeometry args={[0.02, 0.05, 6, 14]} />
                </mesh>
              </group>
            </group>
          </group>
        ))}
      </group>

      <group ref={rings} rotation={[-Math.PI / 2, 0, 0]}>
        {RINGS.map((r, i) => (
          <mesh key={i} rotation={[0, 0, i * 2.2]}>
            <ringGeometry args={[r.r, r.r + r.w, 96, 1, 0, r.arc]} />
            <shaderMaterial uniforms={u} vertexShader={uvVertex} fragmentShader={ringFragment} {...glow} side={THREE.DoubleSide} />
          </mesh>
        ))}
      </group>
      <instancedMesh ref={bars} args={[undefined, undefined, BARS]} frustumCulled={false}>
        <boxGeometry args={[0.02, 1, 0.045]} />
        <shaderMaterial uniforms={u} vertexShader={barVertex} fragmentShader={barFragment} {...glow} />
      </instancedMesh>
      <mesh position={[0, 1.3, 0]}>
        <cylinderGeometry args={[1.75, 1.14, 2.6, 64, 1, true]} />
        <shaderMaterial uniforms={u} vertexShader={uvVertex} fragmentShader={beamFragment} {...glow} side={THREE.DoubleSide} />
      </mesh>
      <points frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[DUST_POSITIONS, 3]} />
          <bufferAttribute attach="attributes-aSeed" args={[SEEDS, 4]} />
        </bufferGeometry>
        <shaderMaterial uniforms={u} vertexShader={dustVertex} fragmentShader={dustFragment} {...glow} />
      </points>
    </group>
  )
}

export default function BotCanvas({ state, levelRef, view }: { state: BotState; levelRef?: LevelRef; view: 'full' | 'bust' }) {
  const box = useRef<HTMLDivElement>(null)
  const pointer = usePointer(box)
  const [visible, setVisible] = useState(true)
  const [calm] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  // Stop rendering while scrolled out of view, to save battery.
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting))
    if (box.current) io.observe(box.current)
    return () => io.disconnect()
  }, [])
  const bust = view === 'bust'
  return (
    <div ref={box} style={{ position: 'absolute', inset: 0 }}>
      <Canvas
        frameloop={visible ? 'always' : 'never'}
        dpr={[1, 1.5]}
        camera={{ position: bust ? [0, 2.05, 4.9] : [0, 1.8, 7.4], fov: 29 }}
        onCreated={({ camera }) => camera.lookAt(0, bust ? 1.9 : 1.36, 0)}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
      >
        <color attach="background" args={['#04060d']} />
        <Bot state={state} levelRef={levelRef} calm={calm} pointer={pointer} />
        <EffectComposer>
          <Bloom intensity={0.65} luminanceThreshold={0.3} luminanceSmoothing={0.4} mipmapBlur />
        </EffectComposer>
      </Canvas>
    </div>
  )
}
