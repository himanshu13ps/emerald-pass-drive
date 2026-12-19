import * as THREE from 'three'
import type { RoadSamples } from '../world/road.ts'
import { ROAD_HALF_WIDTH, SHOULDER } from '../world/road.ts'
import { roadSurfaceVertices, ROAD_SECTION } from '../physics/world.ts'

/** Asphalt texture with edge lines and a dashed centre line; tiles every 24 m. */
function asphaltTexture(): THREE.CanvasTexture {
  const w = 256
  const h = 1024
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  g.fillStyle = '#3a3a3c'
  g.fillRect(0, 0, w, h)
  // Aggregate speckle.
  const img = g.getImageData(0, 0, w, h)
  for (let i = 0; i < img.data.length; i += 4) {
    const v = (Math.random() - 0.5) * 34
    img.data[i] += v
    img.data[i + 1] += v
    img.data[i + 2] += v
  }
  g.putImageData(img, 0, 0)
  // Lane markings: texture u spans the asphalt width only.
  const px = (m: number) => (m / (2 * ROAD_HALF_WIDTH)) * w
  g.fillStyle = 'rgba(235,235,225,0.92)'
  g.fillRect(px(0.15), 0, px(0.14), h)
  g.fillRect(w - px(0.29), 0, px(0.14), h)
  g.fillStyle = 'rgba(240,200,60,0.9)'
  const dash = h / 24
  for (let m = 0; m < 24; m += 8) g.fillRect(w / 2 - px(0.06), m * dash, px(0.12), dash * 3)
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

export function buildRoadMesh(road: RoadSamples): THREE.Group {
  const group = new THREE.Group()
  const { positions, indices } = roadSurfaceVertices(road)
  const cols = ROAD_SECTION.length

  // Asphalt: columns 1..3 (the paved lanes). Build its own strip with UVs.
  const lanePos = new Float32Array(road.count * 2 * 3)
  const laneUv = new Float32Array(road.count * 2 * 2)
  for (let i = 0; i < road.count; i++) {
    for (let s = 0; s < 2; s++) {
      const src = (i * cols + (s === 0 ? 1 : 3)) * 3
      const dst = (i * 2 + s) * 3
      lanePos[dst] = positions[src]
      lanePos[dst + 1] = positions[src + 1] + 0.01
      lanePos[dst + 2] = positions[src + 2]
      laneUv[(i * 2 + s) * 2] = s
      laneUv[(i * 2 + s) * 2 + 1] = (i * road.step) / 24
    }
  }
  const laneIdx = new Uint32Array((road.count - 1) * 6)
  for (let i = 0, q = 0; i < road.count - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3
    laneIdx[q++] = a; laneIdx[q++] = b; laneIdx[q++] = c
    laneIdx[q++] = b; laneIdx[q++] = d; laneIdx[q++] = c
  }
  const laneGeo = new THREE.BufferGeometry()
  laneGeo.setAttribute('position', new THREE.BufferAttribute(lanePos, 3))
  laneGeo.setAttribute('uv', new THREE.BufferAttribute(laneUv, 2))
  laneGeo.setIndex(new THREE.BufferAttribute(laneIdx, 1))
  laneGeo.computeVertexNormals()
  const lane = new THREE.Mesh(laneGeo, new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.82, metalness: 0 }))
  lane.receiveShadow = true
  group.add(lane)

  // Shoulders: the full surface in a gravel colour, just under the asphalt.
  const shoulderGeo = new THREE.BufferGeometry()
  shoulderGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  shoulderGeo.setIndex(new THREE.BufferAttribute(indices, 1))
  shoulderGeo.computeVertexNormals()
  const shoulder = new THREE.Mesh(shoulderGeo, new THREE.MeshStandardMaterial({ color: 0x8b8274, roughness: 1 }))
  shoulder.receiveShadow = true
  group.add(shoulder)

  // Kerb stones on both edges every 2 m, painted alternately, as instanced boxes.
  const kerbGeo = new THREE.BoxGeometry(0.22, 0.22, 1.0)
  const kerbMat = new THREE.MeshStandardMaterial({ roughness: 0.9 })
  const n = Math.floor(road.count / 2) * 2
  const kerbs = new THREE.InstancedMesh(kerbGeo, kerbMat, n)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const white = new THREE.Color(0xe8e6df)
  const grey = new THREE.Color(0x8e8b86)
  let k = 0
  const off = ROAD_HALF_WIDTH + SHOULDER + 0.15
  for (let i = 0; i + 1 < road.count && k < n; i += 2) {
    const yaw = Math.atan2(road.tx[i], road.tz[i])
    q.setFromAxisAngle(up, yaw)
    for (const side of [-1, 1]) {
      const rx = -road.tz[i] * side * off
      const rz = road.tx[i] * side * off
      m.compose(new THREE.Vector3(road.x[i] + rx, road.y[i] + 0.02, road.z[i] + rz), q, new THREE.Vector3(1, 1, 1))
      kerbs.setMatrixAt(k, m)
      kerbs.setColorAt(k, (i / 2) % 2 === 0 ? white : grey)
      k++
    }
  }
  kerbs.count = k
  kerbs.castShadow = true
  kerbs.receiveShadow = true
  group.add(kerbs)
  return group
}
