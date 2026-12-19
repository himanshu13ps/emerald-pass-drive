import * as THREE from 'three'
import { Water } from 'three/addons/objects/Water.js'
import { LAKE } from '../world/terrain.ts'
import { LAKE_LEVEL } from '../world/road.ts'

/** A tileable normal map built from a sum of periodic waves. */
function waveNormals(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  const waves: Array<[number, number, number, number]> = []
  let seed = 3
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 24; i++) {
    // Integer frequencies keep the pattern tileable.
    const kx = Math.round((rnd() - 0.5) * 2 * (2 + i))
    const ky = Math.round((rnd() - 0.5) * 2 * (2 + i))
    waves.push([kx, ky, rnd() * Math.PI * 2, 1 / (1 + i * 0.6)])
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0
      let dy = 0
      for (const [kx, ky, ph, a] of waves) {
        const t = ((kx * x + ky * y) / size) * Math.PI * 2 + ph
        const c = Math.cos(t) * a
        dx += c * kx
        dy += c * ky
      }
      const n = new THREE.Vector3(-dx * 0.04, -dy * 0.04, 1).normalize()
      const k = (y * size + x) * 4
      data[k] = (n.x * 0.5 + 0.5) * 255
      data[k + 1] = (n.y * 0.5 + 0.5) * 255
      data[k + 2] = (n.z * 0.5 + 0.5) * 255
      data[k + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

export function buildWater(sunDir: THREE.Vector3, fog: boolean): Water {
  const geo = new THREE.CircleGeometry(1, 96)
  // The basin's shore is near e = 1.1 all round; the road dips below the lake
  // level only outside e = 1.3, so the water must stop short of that.
  geo.scale(LAKE.rx * 1.22, LAKE.rz * 1.22, 1)
  const water = new Water(geo, {
    textureWidth: 1024,
    textureHeight: 1024,
    waterNormals: waveNormals(),
    sunDirection: sunDir.clone(),
    sunColor: 0xffd29a,
    waterColor: 0x0c3a3a,
    distortionScale: 1.6,
    fog,
  })
  water.rotation.x = -Math.PI / 2
  water.position.set(LAKE.cx, LAKE_LEVEL, LAKE.cz)
  water.material.uniforms.size.value = 2.2
  return water
}
