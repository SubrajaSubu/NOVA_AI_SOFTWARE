import * as THREE from 'three'

/* Shapes of the Nova robot. Units: it hovers above y = 0, is about 2.8 tall and looks along +z. */

/** Head size (half extents) and where it sits on the neck. */
export const HEAD = { rx: 0.57, ry: 0.41, rz: 0.47, pivot: 1.74, lift: 0.4 }

/** A rounded box: a sphere pushed towards a cube (power 2 is an ellipsoid, higher is boxier). */
export function roundedBox(rx: number, ry: number, rz: number, power: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 96, 64)
  const p = g.getAttribute('position')
  const n = g.getAttribute('normal')
  const v = new THREE.Vector3()
  const slope = (c: number, r: number) => (Math.sign(c) * Math.abs(c) ** (power - 1)) / r
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    v.multiplyScalar((Math.abs(v.x) ** power + Math.abs(v.y) ** power + Math.abs(v.z) ** power) ** (-1 / power))
    p.setXYZ(i, v.x * rx, v.y * ry, v.z * rz)
    v.set(slope(v.x, rx), slope(v.y, ry), slope(v.z, rz)).normalize()
    n.setXYZ(i, v.x, v.y, v.z)
  }
  return g
}

/** Smooth body of revolution through [radius, height] points, bottom to top. */
function turned(points: [number, number][], steps = 48): THREE.BufferGeometry {
  const curve = new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y)))
  return new THREE.LatheGeometry(curve.getPoints(steps).map((p) => p.setX(Math.max(0, p.x))), 64)
}

const once = (make: () => THREE.BufferGeometry) => {
  let g: THREE.BufferGeometry | null = null
  return () => (g ??= make())
}

export const headGeometry = once(() => roundedBox(HEAD.rx, HEAD.ry, HEAD.rz, 2.7))

export const torsoGeometry = once(() => {
  const g = turned([[0, 0.58], [0.14, 0.6], [0.25, 0.74], [0.37, 0.97], [0.45, 1.22], [0.43, 1.42], [0.32, 1.57], [0.17, 1.64], [0, 1.65]])
  g.scale(1, 1, 0.82)
  g.computeVertexNormals()
  return g
})

export const armGeometry = once(() => turned([[0.05, -0.36], [0.058, -0.28], [0.068, -0.14], [0.062, 0]], 16))

export const forearmGeometry = once(() => turned([[0, -0.4], [0.07, -0.39], [0.09, -0.34], [0.105, -0.2], [0.085, -0.06], [0.05, -0.01], [0, 0]], 32))
