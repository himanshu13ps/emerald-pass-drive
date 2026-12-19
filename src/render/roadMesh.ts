import * as THREE from 'three'
import type { RoadSamples } from '../world/road.ts'
import { ROAD_HALF_WIDTH, SHOULDER } from '../world/road.ts'
import { roadSurfaceVertices, ROAD_SECTION } from '../physics/world.ts'
import type { GroundTextures } from './textures.ts'

/** Lane markings on a transparent canvas, painted over the asphalt; tiles every 24 m. */
function markingsTexture(): THREE.CanvasTexture {
  const w = 256
  const h = 1024
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  // Markings: u spans the asphalt width only.
  const px = (m: number) => (m / (2 * ROAD_HALF_WIDTH)) * w
  g.fillStyle = 'rgba(232,230,220,0.9)'
  g.fillRect(px(0.15), 0, px(0.14), h)
  g.fillRect(w - px(0.29), 0, px(0.14), h)
  g.fillStyle = 'rgba(236,196,70,0.88)'
  const dash = h / 24
  for (let m = 0; m < 24; m += 8) g.fillRect(w / 2 - px(0.06), m * dash, px(0.12), dash * 3)
  // Wear: knock out flecks of paint so the lines look old.
  g.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(0,0,0,${0.25 + Math.random() * 0.6})`
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 5)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** Asphalt photo texture under the markings; u spans 6 m, v 24 m per repeat. */
function asphaltMaterial(tex: GroundTextures): THREE.MeshStandardMaterial {
  const rep = new THREE.Vector2((2 * ROAD_HALF_WIDTH) / 3.5, 24 / 3.5)
  const nor = tex.asphalt.nor.clone()
  nor.repeat.copy(rep)
  nor.needsUpdate = true
  const rough = tex.asphalt.rough.clone()
  rough.repeat.copy(rep)
  rough.needsUpdate = true
  const mat = new THREE.MeshStandardMaterial({
    map: markingsTexture(), normalMap: nor, normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: rough, roughness: 1, metalness: 0,
  })
  const uniforms = { tAsphalt: { value: tex.asphalt.diff }, uRep: { value: rep } }
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tAsphalt;\nuniform vec2 uRep;')
      .replace('#include <map_fragment>', `
  vec4 paint = texture2D(map, vMapUv);
  vec3 asphalt = texture2D(tAsphalt, vMapUv * uRep).rgb * 0.92;
  // Darker, smoother wheel tracks in each lane.
  float lanePos = abs(vMapUv.x - 0.5) * 2.0;
  float track = smoothstep(0.12, 0.0, abs(lanePos - 0.33)) + smoothstep(0.12, 0.0, abs(lanePos - 0.72));
  asphalt *= 1.0 - 0.1 * track;
  diffuseColor.rgb *= mix(asphalt, paint.rgb, paint.a);`)
  }
  return mat
}

export function buildRoadMesh(road: RoadSamples, tex: GroundTextures): THREE.Group {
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
  const lane = new THREE.Mesh(laneGeo, asphaltMaterial(tex))
  lane.receiveShadow = true
  group.add(lane)

  // Shoulders: the full surface in a gravel colour, just under the asphalt.
  const shoulderGeo = new THREE.BufferGeometry()
  shoulderGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  shoulderGeo.setIndex(new THREE.BufferAttribute(indices, 1))
  shoulderGeo.computeVertexNormals()
  // World-projected gravel, 2.5 m per repeat.
  const suv = new Float32Array((positions.length / 3) * 2)
  for (let k = 0; k < positions.length / 3; k++) {
    suv[k * 2] = positions[k * 3] / 2.5
    suv[k * 2 + 1] = positions[k * 3 + 2] / 2.5
  }
  shoulderGeo.setAttribute('uv', new THREE.BufferAttribute(suv, 2))
  const shoulder = new THREE.Mesh(shoulderGeo, new THREE.MeshStandardMaterial({
    map: tex.gravel[0], color: 0xf2ece2, roughness: 1,
  }))
  shoulder.receiveShadow = true
  group.add(shoulder)

  return group
}
