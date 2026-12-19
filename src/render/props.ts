import * as THREE from 'three'
import { type TerrainGrid, TerrainModel, LAKE } from '../world/terrain.ts'
import { type RoadSamples, ROAD_HALF_WIDTH, SHOULDER, LAKE_LEVEL, STRETCHES } from '../world/road.ts'
import { Simplex2, mulberry32 } from '../world/noise.ts'
import { type Model, instance } from './models.ts'

const UP = new THREE.Vector3(0, 1, 0)
const EDGE = ROAD_HALF_WIDTH + SHOULDER

/** Unit vector pointing to the right of the road at sample i. */
function right(road: RoadSamples, i: number): [number, number] {
  return [-road.tz[i], road.tx[i]]
}

/** A point beside the road: side +1 is right, -1 is left. */
function beside(road: RoadSamples, i: number, side: number, offset: number): THREE.Vector3 {
  const [rx, rz] = right(road, i)
  return new THREE.Vector3(road.x[i] + rx * side * offset, road.y[i], road.z[i] + rz * side * offset)
}

/**
 * A matrix that stretches a model's +X span (`length` metres) from p0 to p1,
 * keeps it upright, and turns its +Z side toward `face`.
 */
function spanMatrix(p0: THREE.Vector3, p1: THREE.Vector3, length: number, face: THREE.Vector3, keepFace: boolean): THREE.Matrix4 {
  let a = p0
  let b = p1
  const z = face.clone().setY(0).normalize()
  let x = b.clone().sub(a).divideScalar(length)
  const det = new THREE.Matrix4().makeBasis(x, UP, z).determinant()
  if (det < 0) {
    // Mirrored: either swap the ends (keeps the facing side) or flip the facing.
    if (keepFace) { a = p1; b = p0; x = b.clone().sub(a).divideScalar(length) }
    else z.negate()
  }
  const m = new THREE.Matrix4().makeBasis(x, UP, z)
  m.setPosition(a)
  return m
}

/** Wooden guard rails wherever the ground falls away beside the road. */
export function guardRails(road: RoadSamples, grid: TerrainGrid): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = []
  const seg = 4
  for (const side of [-1, 1]) {
    const drops = new Uint8Array(road.count)
    for (let i = 0; i < road.count; i++) {
      // The carved bench is flat for ~10 m; look past it for the fall.
      const a = beside(road, i, side, 11)
      const b = beside(road, i, side, 17)
      const fall = Math.max(road.y[i] - TerrainModel.sample(grid, a.x, a.z), (road.y[i] - TerrainModel.sample(grid, b.x, b.z)) * 0.7)
      drops[i] = fall > 1.6 ? 1 : 0
    }
    for (let i = 20; i + seg < road.count - 20; i += seg) {
      if (!drops[i] && !drops[i + seg] && !drops[i + seg / 2]) continue
      const p0 = beside(road, i, side, EDGE + 0.35)
      const p1 = beside(road, i + seg, side, EDGE + 0.35)
      p0.y -= 0.06
      p1.y = road.y[i + seg] - 0.06
      // The log rail is on the model's +Z side: turn it toward the road.
      const [rx, rz] = right(road, i)
      out.push(spanMatrix(p0, p1, 4, new THREE.Vector3(-rx * side, 0, -rz * side), true))
    }
  }
  return out
}

/** Dry-stone walls in runs through the meadow and up on the pass. */
export function walls(road: RoadSamples, grid: TerrainGrid): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = []
  const noise = new Simplex2(77)
  const meadowTo = STRETCHES[1].from * road.length
  const passFrom = STRETCHES[4].from * road.length
  const seg = 3
  for (const side of [-1, 1]) {
    for (let i = 4; i + seg < road.count - 4; i += seg) {
      const along = i * road.step
      if (along > meadowTo - 20 && along < passFrom) continue
      if (noise.noise(along / 90, side * 5) < -0.05) continue
      const off = 7.5 + 1.5 * noise.noise(along / 140, side * 9 + 3)
      const p0 = beside(road, i, side, off)
      const p1 = beside(road, i + seg, side, off)
      p0.y = TerrainModel.sample(grid, p0.x, p0.z) - 0.08
      p1.y = TerrainModel.sample(grid, p1.x, p1.z) - 0.08
      if (Math.abs(p0.y - road.y[i]) > 2.5 || Math.abs(p1.y - p0.y) > 1.2) continue
      // Stay clear of the road where it bends back on itself.
      const k0 = (p0.z - grid.z0) / grid.spacing
      const k1 = (p0.x - grid.x0) / grid.spacing
      const d = grid.roadDist[Math.round(k0) * grid.nx + Math.round(k1)]
      if (d < off - 1.5) continue
      const [rx, rz] = right(road, i)
      out.push(spanMatrix(p0, p1, 3.1, new THREE.Vector3(rx, 0, rz), false))
    }
  }
  return out
}

/** Hairpin centres: strongest curvature peaks, at least 60 m apart. */
export function hairpins(road: RoadSamples): number[] {
  const peaks: number[] = []
  for (let i = 1; i < road.count - 1; i++) {
    const c = Math.abs(road.curvature[i])
    if (c < 1 / 35) continue
    if (c < Math.abs(road.curvature[i - 1]) || c < Math.abs(road.curvature[i + 1])) continue
    const last = peaks[peaks.length - 1]
    if (last !== undefined && i - last < 60 / road.step) {
      if (c > Math.abs(road.curvature[last])) peaks[peaks.length - 1] = i
      continue
    }
    peaks.push(i)
  }
  return peaks
}

/** A model-space planar UV for flat panels that came without one. */
function planarUv(g: THREE.BufferGeometry): void {
  g.computeBoundingBox()
  const b = g.boundingBox!
  const p = g.getAttribute('position')
  const uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = (p.getX(i) - b.min.x) / (b.max.x - b.min.x)
    uv[i * 2 + 1] = (p.getY(i) - b.min.y) / (b.max.y - b.min.y)
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
}

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** Yellow warning diamond with a hairpin arrow; `dir` -1 bends left, +1 right. */
function hairpinTexture(dir: number): THREE.CanvasTexture {
  return canvasTexture(256, 256, (c) => {
    c.fillStyle = '#2a2d31'
    c.fillRect(0, 0, 256, 256)
    c.translate(128, 128)
    c.rotate(Math.PI / 4)
    c.fillStyle = '#111'
    c.fillRect(-86, -86, 172, 172)
    c.fillStyle = '#f2c230'
    c.fillRect(-78, -78, 156, 156)
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.translate(128, 128)
    c.scale(dir > 0 ? -1 : 1, 1)
    c.strokeStyle = '#111'
    c.lineWidth = 15
    c.lineCap = 'butt'
    c.beginPath()
    c.moveTo(24, 62)
    c.lineTo(24, -10)
    c.arc(-6, -10, 30, 0, Math.PI, true)
    c.lineTo(-36, 34)
    c.stroke()
    c.fillStyle = '#111'
    c.beginPath()
    c.moveTo(-58, 30)
    c.lineTo(-14, 30)
    c.lineTo(-36, 62)
    c.closePath()
    c.fill()
  })
}

function bannerTexture(text: string, sub: string): THREE.CanvasTexture {
  return canvasTexture(2048, 244, (c) => {
    c.fillStyle = '#1f4a36'
    c.fillRect(0, 0, 2048, 244)
    c.strokeStyle = '#e9dcb8'
    c.lineWidth = 8
    c.strokeRect(16, 16, 2016, 212)
    c.fillStyle = '#f3ead2'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = '600 120px Georgia, "Times New Roman", serif'
    c.fillText(text, 1024, 110)
    c.font = '500 40px Georgia, "Times New Roman", serif'
    c.fillStyle = '#d9c48f'
    c.fillText(sub, 1024, 196)
  })
}

/** Gives a model's named material its own copy with a texture on it. */
function withTexture(model: Model, material: string, map: THREE.Texture): Model {
  return model.map((part) => {
    if (part.material.name !== material) return part
    const geometry = part.geometry.clone()
    planarUv(geometry)
    const m = (part.material as THREE.MeshStandardMaterial).clone()
    m.map = map
    m.color.set(0xffffff)
    // A little self-light so lettering reads even with the sun behind it.
    m.emissiveMap = map
    m.emissive.set(0xffffff)
    m.emissiveIntensity = 0.35
    return { geometry, material: m }
  })
}

/** A matrix facing oncoming traffic at sample i (model +Z toward the driver). */
function facingTraffic(road: RoadSamples, i: number, pos: THREE.Vector3, scale = 1): THREE.Matrix4 {
  const yaw = Math.atan2(-road.tx[i], -road.tz[i])
  return new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3(scale, scale, scale))
}

function signs(road: RoadSamples, grid: TerrainGrid, sign: Model): THREE.Group {
  const group = new THREE.Group()
  const left: THREE.Matrix4[] = []
  const rightSigns: THREE.Matrix4[] = []
  for (const h of hairpins(road)) {
    const dir = road.curvature[h] > 0 ? -1 : 1
    // Warn drivers coming up to the bend, on the outside shoulder.
    const i = Math.max(5, h - Math.round(55 / road.step))
    const p = beside(road, i, 1, EDGE + 0.9)
    p.y = Math.min(road.y[i], TerrainModel.sample(grid, p.x, p.z)) - 0.1
    ;(dir < 0 ? left : rightSigns).push(facingTraffic(road, i, p, 1.25))
  }
  group.add(instance(withTexture(sign, 'sign_face', hairpinTexture(-1)), left))
  group.add(instance(withTexture(sign, 'sign_face', hairpinTexture(1)), rightSigns))
  return group
}

function gantries(road: RoadSamples, gantry: Model): THREE.Group {
  const group = new THREE.Group()
  const km = (road.length / 1000).toFixed(2)
  const start = 15
  const finish = road.count - 15
  const at = (i: number) => new THREE.Vector3(road.x[i], road.y[i] - 0.15, road.z[i])
  group.add(instance(withTexture(gantry, 'banner', bannerTexture('EMERALD PASS', `START  ·  ${km} km to the summit`)), [facingTraffic(road, start, at(start))]))
  group.add(instance(withTexture(gantry, 'banner', bannerTexture('SUMMIT', `FINISH  ·  ${Math.round(road.y[finish] - road.y[start])} m climbed`)), [facingTraffic(road, finish, at(finish))]))
  return group
}

/** Boulders on the slopes, thicker above the treeline and on steep ground. */
function rocks(road: RoadSamples, grid: TerrainGrid, models: Model[], count: number): THREE.Group {
  const rand = mulberry32(19)
  const lists: THREE.Matrix4[][] = models.map(() => [])
  const tints: THREE.Color[][] = models.map(() => [])
  const span = { x: (grid.nx - 1) * grid.spacing, z: (grid.nz - 1) * grid.spacing }
  const startY = road.y[0]
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  let placed = 0
  for (let tries = 0; placed < count && tries < count * 40; tries++) {
    const x = grid.x0 + rand() * span.x
    const z = grid.z0 + rand() * span.z
    const ix = Math.round((x - grid.x0) / grid.spacing)
    const iz = Math.round((z - grid.z0) / grid.spacing)
    const d = grid.roadDist[iz * grid.nx + ix]
    if (d < EDGE + 2.5 || d > 450) continue
    const y = TerrainModel.sample(grid, x, z)
    if (y < LAKE_LEVEL + 0.3 && Math.hypot((x - LAKE.cx) / LAKE.rx, (z - LAKE.cz) / LAKE.rz) < 1.3) continue
    const slope = Math.hypot(
      TerrainModel.sample(grid, x + 2, z) - TerrainModel.sample(grid, x - 2, z),
      TerrainModel.sample(grid, x, z + 2) - TerrainModel.sample(grid, x, z - 2),
    ) / 4
    const alpine = Math.min(1, Math.max(0, (y - startY - 90) / 120))
    const p = 0.12 + 0.5 * Math.min(1, slope) + 0.4 * alpine + (d < 40 ? 0.25 : 0)
    if (rand() > p) continue
    let s = 0.35 + rand() ** 3 * 2.6
    if (rand() < 0.04) s *= 2.2
    const k = Math.floor(rand() * models.length)
    e.set(rand() * 0.6 - 0.3, rand() * Math.PI * 2, rand() * 0.6 - 0.3)
    q.setFromEuler(e)
    lists[k].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y - s * 0.22, z), q, new THREE.Vector3(s * (0.8 + rand() * 0.5), s * (0.7 + rand() * 0.4), s * (0.8 + rand() * 0.5))))
    const g = 0.85 + rand() * 0.3
    tints[k].push(new THREE.Color(g, g * (0.97 + rand() * 0.05), g * (0.93 + rand() * 0.08)))
    placed++
  }
  const group = new THREE.Group()
  models.forEach((m, k) => group.add(instance(m, lists[k], { colors: tints[k] })))
  return group
}

/** Everything placed beside the road: rails, walls, signs, gantries and rocks. */
export function buildProps(road: RoadSamples, grid: TerrainGrid, models: Map<string, Model>, lite: boolean): THREE.Group {
  const get = (n: string) => {
    const m = models.get(n)
    if (!m) throw new Error(`Missing model ${n}`)
    return m
  }
  const group = new THREE.Group()
  group.name = 'props'
  group.add(instance(get('guardrail'), guardRails(road, grid)))
  group.add(instance(get('wall'), walls(road, grid)))
  group.add(signs(road, grid, get('sign')))
  group.add(gantries(road, get('gantry')))
  group.add(rocks(road, grid, [0, 1, 2, 3].map((k) => get(`rock_${k}`)), lite ? 900 : 2200))
  return group
}
