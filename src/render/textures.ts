import * as THREE from 'three'

/**
 * Photoscanned ground and road textures (CC0, Poly Haven: leafy_grass,
 * forest_ground_04, aerial_rocks_02, gravel_ground_01, asphalt_02).
 */
export interface GroundTextures {
  grass: [THREE.Texture, THREE.Texture]
  forest: [THREE.Texture, THREE.Texture]
  rock: [THREE.Texture, THREE.Texture]
  gravel: [THREE.Texture, THREE.Texture]
  asphalt: { diff: THREE.Texture; nor: THREE.Texture; rough: THREE.Texture }
}

const loader = new THREE.TextureLoader()

async function load(name: string, color: boolean): Promise<THREE.Texture> {
  const t = await loader.loadAsync(`${import.meta.env.BASE_URL}textures/${name}.jpg`)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.anisotropy = 8
  return t
}

export async function loadGroundTextures(): Promise<GroundTextures> {
  const pair = (n: string) => Promise.all([load(`${n}_diff`, true), load(`${n}_nor`, false)])
  const [grass, forest, rock, gravel, diff, nor, rough] = await Promise.all([
    pair('grass'), pair('forest'), pair('rock'), pair('gravel'),
    load('asphalt_diff', true), load('asphalt_nor', false), load('asphalt_rough', false),
  ])
  return { grass, forest, rock, gravel, asphalt: { diff, nor, rough } }
}
