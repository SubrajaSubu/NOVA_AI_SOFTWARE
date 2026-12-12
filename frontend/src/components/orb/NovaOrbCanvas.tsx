import { Canvas, useFrame } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { LevelRef, OrbState } from './types'

/* Nova's holographic core: a noise-displaced energy sphere, a wireframe shell,
   rotating HUD arcs and a particle halo. Colour and motion follow `state`. */

const PALETTE: Record<OrbState, [string, string, string]> = {
  idle: ['#38bdf8', '#4f46e5', '#7dd3fc'],
  listening: ['#2dd4bf', '#0ea5e9', '#5eead4'],
  thinking: ['#c084fc', '#6366f1', '#d8b4fe'],
  speaking: ['#22d3ee', '#6366f1', '#a5f3fc'],
}

const vertexShader = /* glsl */ `
uniform float uTime;
uniform float uAmp;
varying vec3 vNormal;
varying vec3 vView;
varying float vDisp;
vec3 hash3(vec3 p) {
  p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
}
float noise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dot(hash3(i), f), dot(hash3(i + vec3(1,0,0)), f - vec3(1,0,0)), u.x),
                 mix(dot(hash3(i + vec3(0,1,0)), f - vec3(0,1,0)), dot(hash3(i + vec3(1,1,0)), f - vec3(1,1,0)), u.x), u.y),
             mix(mix(dot(hash3(i + vec3(0,0,1)), f - vec3(0,0,1)), dot(hash3(i + vec3(1,0,1)), f - vec3(1,0,1)), u.x),
                 mix(dot(hash3(i + vec3(0,1,1)), f - vec3(0,1,1)), dot(hash3(i + vec3(1,1,1)), f - vec3(1,1,1)), u.x), u.y), u.z);
}
void main() {
  float n = noise(normal * 1.7 + vec3(uTime * 0.55)) + 0.5 * noise(normal * 3.4 - vec3(uTime * 0.8));
  vDisp = n;
  vec3 pos = position + normal * n * uAmp;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`

const fragmentShader = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uTime;
varying vec3 vNormal;
varying vec3 vView;
varying float vDisp;
void main() {
  float fres = pow(1.0 - max(dot(vNormal, vView), 0.0), 2.4);
  vec3 col = mix(uColorB, uColorA, clamp(vDisp * 1.4 + 0.5, 0.0, 1.0));
  float bands = 0.5 + 0.5 * sin(vDisp * 30.0 + uTime * 2.2);
  vec3 c = col * (0.18 + 0.32 * bands) + uColorA * fres * 1.8;
  gl_FragColor = vec4(c, 0.5 + fres * 0.5);
}`

// Fixed particle positions on a spherical shell (generated once at module load).
const PARTICLES = (() => {
  const n = 900
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const r = 2.5 + Math.random() * 1.4
    const th = Math.random() * Math.PI * 2
    const ph = Math.acos(2 * Math.random() - 1)
    arr.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * 0.75, r * Math.sin(ph) * Math.sin(th)], i * 3)
  }
  return arr
})()

const RINGS = [
  { r: 1.62, tube: 0.007, arc: Math.PI * 1.65, tilt: [1.25, 0, 0], speed: 0.35 },
  { r: 1.8, tube: 0.014, arc: Math.PI * 0.55, tilt: [1.4, 0.35, 0], speed: -0.8 },
  { r: 1.98, tube: 0.005, arc: Math.PI * 1.9, tilt: [0.95, -0.45, 0.2], speed: 0.22 },
  { r: 2.2, tube: 0.022, arc: Math.PI * 0.2, tilt: [1.57, 0, 0], speed: 1.2 },
  { r: 2.2, tube: 0.022, arc: Math.PI * 0.2, tilt: [1.57, 0, Math.PI], speed: 1.2 },
] as const

function Scene({ state, levelRef }: { state: OrbState; levelRef?: LevelRef }) {
  const root = useRef<THREE.Group>(null)
  const core = useRef<THREE.Mesh>(null)
  const shell = useRef<THREE.LineSegments>(null)
  const rings = useRef<THREE.Group>(null)
  const dust = useRef<THREE.Points>(null)

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uAmp: { value: 0.12 },
      uColorA: { value: new THREE.Color(PALETTE.idle[0]) },
      uColorB: { value: new THREE.Color(PALETTE.idle[1]) },
    }),
    [],
  )
  const accent = useMemo(() => new THREE.Color(PALETTE.idle[2]), [])
  const shellGeo = useMemo(() => new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1.32, 2)), [])
  const tmp = useMemo(() => [new THREE.Color(), new THREE.Color(), new THREE.Color()], [])

  useFrame((s, dt) => {
    const t = s.clock.elapsedTime
    const k = Math.min(1, dt * 4)
    const lvl = levelRef?.current ?? 0
    const talk = state === 'speaking' ? Math.abs(Math.sin(t * 8.5) * Math.sin(t * 3.1 + 1)) : 0
    const ampTarget = { idle: 0.12, listening: 0.16 + lvl * 0.8, thinking: 0.3, speaking: 0.16 + talk * 0.32 }[state]

    uniforms.uTime.value = t
    uniforms.uAmp.value += (ampTarget - uniforms.uAmp.value) * k
    tmp[0].set(PALETTE[state][0])
    tmp[1].set(PALETTE[state][1])
    tmp[2].set(PALETTE[state][2])
    uniforms.uColorA.value.lerp(tmp[0], k)
    uniforms.uColorB.value.lerp(tmp[1], k)
    accent.lerp(tmp[2], k)

    const spin = state === 'thinking' ? 2.4 : state === 'idle' ? 1 : 1.5
    if (core.current) {
      core.current.rotation.y += dt * 0.25 * spin
      core.current.scale.setScalar(1 + talk * 0.05 + lvl * 0.12 + Math.sin(t * 1.6) * 0.012)
    }
    if (shell.current) {
      shell.current.rotation.y -= dt * 0.12 * spin
      shell.current.rotation.x += dt * 0.05 * spin
    }
    rings.current?.children.forEach((ring, i) => {
      ring.rotation.z += dt * RINGS[i].speed * spin
    })
    if (dust.current) dust.current.rotation.y += dt * 0.03 * spin
    if (root.current) {
      // Gentle parallax towards the pointer.
      root.current.rotation.x += (-s.pointer.y * 0.25 - root.current.rotation.x) * k * 0.5
      root.current.rotation.y += (s.pointer.x * 0.35 - root.current.rotation.y) * k * 0.5
    }
  })

  return (
    <group ref={root}>
      <mesh ref={core}>
        <icosahedronGeometry args={[1, 48]} />
        <shaderMaterial
          uniforms={uniforms}
          vertexShader={vertexShader}
          fragmentShader={fragmentShader}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <mesh>
        <sphereGeometry args={[0.42, 32, 32]} />
        <meshBasicMaterial color={accent} toneMapped={false} />
      </mesh>
      <lineSegments ref={shell} geometry={shellGeo}>
        <lineBasicMaterial color={accent} transparent opacity={0.16} toneMapped={false} />
      </lineSegments>
      <group ref={rings}>
        {RINGS.map((r, i) => (
          <mesh key={i} rotation={r.tilt as unknown as [number, number, number]}>
            <torusGeometry args={[r.r, r.tube, 8, 160, r.arc]} />
            <meshBasicMaterial color={accent} transparent opacity={0.85} toneMapped={false} />
          </mesh>
        ))}
      </group>
      <points ref={dust}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[PARTICLES, 3]} />
        </bufferGeometry>
        <pointsMaterial
          size={0.022}
          color={accent}
          transparent
          opacity={0.7}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </points>
    </group>
  )
}

export default function NovaOrbCanvas({ state, levelRef }: { state: OrbState; levelRef?: LevelRef }) {
  return (
    <Canvas dpr={[1, 1.75]} camera={{ position: [0, 0, 6.2], fov: 42 }} gl={{ antialias: true, powerPreference: 'high-performance' }}>
      <color attach="background" args={['#04060d']} />
      <Scene state={state} levelRef={levelRef} />
      <EffectComposer>
        <Bloom intensity={1.15} luminanceThreshold={0.08} luminanceSmoothing={0.35} mipmapBlur />
      </EffectComposer>
    </Canvas>
  )
}
