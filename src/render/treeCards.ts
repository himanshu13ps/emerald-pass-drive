import * as THREE from 'three'

/**
 * Tree cards: each tree is three crossed vertical quads, and each quad shows
 * a different view of a photoscanned fir (Poly Haven fir_tree_01, CC0)
 * rendered in Blender with ambient occlusion baked in, plus a matching
 * normal map. Atlas layout: rows are the three trees, columns the three
 * view angles; every tile is 512x1024 and spans the tree's height, with the
 * trunk centred and the frame bottom 0.1 m below the ground.
 */

export const CARD_KINDS = 3

let material: THREE.MeshStandardMaterial | null = null
const windUniform = { value: 0 }

export function setTreeWind(time: number): void {
  windUniform.value = time
}

export async function loadTreeCardMaterial(): Promise<THREE.MeshStandardMaterial> {
  if (material) return material
  const loader = new THREE.TextureLoader()
  const base = `${import.meta.env.BASE_URL}textures/`
  const [map, nor] = await Promise.all([loader.loadAsync(`${base}fir_cards.webp`), loader.loadAsync(`${base}fir_cards_nor.webp`)])
  map.colorSpace = THREE.SRGBColorSpace
  nor.colorSpace = THREE.NoColorSpace
  for (const t of [map, nor]) {
    t.anisotropy = 4
    t.generateMipmaps = true
    t.minFilter = THREE.LinearMipmapLinearFilter
  }
  const mat = new THREE.MeshStandardMaterial({
    map, normalMap: nor, normalScale: new THREE.Vector2(0.9, 0.9),
    alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9, metalness: 0,
  })
  mat.name = 'tree_cards'
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = windUniform
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  // Gentle sway, stronger toward the crown; phase from the tree's position.
  #ifdef USE_INSTANCING
  vec2 seed = instanceMatrix[3].xz;
  #else
  vec2 seed = vec2(0.0);
  #endif
  float sway = sin(uWind * 0.9 + dot(seed, vec2(0.05, 0.07))) * 0.5 + sin(uWind * 2.3 + seed.x) * 0.15;
  transformed.xz += vec2(0.8, 0.5) * sway * 0.012 * position.y * position.y;`)
  }
  material = mat
  return mat
}

/** Unit-height geometry for one tree kind: three quads at 60 degree steps. */
export function cardGeometry(kind: number): THREE.BufferGeometry {
  const pos: number[] = []
  const uv: number[] = []
  const nrm: number[] = []
  const idx: number[] = []
  const bottom = -0.1 / 15 // frame starts slightly below the ground
  const half = 0.25 // tile is half as wide as it is tall
  for (let c = 0; c < 3; c++) {
    const a = (c * Math.PI) / 3
    const rx = Math.cos(a)
    const rz = -Math.sin(a)
    const u0 = c / 3
    const u1 = (c + 1) / 3
    const v0 = 1 - (kind + 1) / 3
    const v1 = 1 - kind / 3
    const first = pos.length / 3
    pos.push(-rx * half, bottom, -rz * half, rx * half, bottom, rz * half, -rx * half, 1 + bottom, -rz * half, rx * half, 1 + bottom, rz * half)
    uv.push(u0, v0, u1, v0, u0, v1, u1, v1)
    // Normals lean outward from the trunk a little, so the crown shades
    // like a volume rather than three flat sheets.
    for (let k = 0; k < 4; k++) nrm.push(-rz, 0.35, rx)
    idx.push(first, first + 1, first + 2, first + 1, first + 3, first + 2)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
  g.setIndex(idx)
  return g
}
