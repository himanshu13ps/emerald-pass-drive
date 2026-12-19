import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

/** One drawable part of a model: geometry in model space plus its material. */
export interface Part {
  geometry: THREE.BufferGeometry
  material: THREE.Material
}

export type Model = Part[]

const loader = new GLTFLoader()

/** Loads a .glb and returns each named node as a list of parts with transforms baked in. */
export async function loadModels(file: string): Promise<Map<string, Model>> {
  const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${file}`)
  const out = new Map<string, Model>()
  gltf.scene.updateMatrixWorld(true)
  for (const child of gltf.scene.children) {
    const parts: Model = []
    child.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const g = mesh.geometry.clone()
      // Bake the node transform, but not its placement in the file.
      const m = new THREE.Matrix4().copy(mesh.matrixWorld)
      m.premultiply(new THREE.Matrix4().makeTranslation(-child.position.x, -child.position.y, -child.position.z))
      g.applyMatrix4(m)
      // Blender writes a blank default layer first; the painted colours are the second.
      const painted = g.getAttribute('color_1')
      if (painted) {
        g.setAttribute('color', painted)
        g.deleteAttribute('color_1')
      }
      const mat = mesh.material as THREE.MeshStandardMaterial
      mat.vertexColors = g.hasAttribute('color')
      parts.push({ geometry: g, material: mat })
    })
    out.set(child.name, parts)
  }
  return out
}

/** Instanced copies of a model, one InstancedMesh per part. */
export function instance(model: Model, matrices: THREE.Matrix4[], opts: { cast?: boolean; receive?: boolean; colors?: THREE.Color[] } = {}): THREE.Group {
  const group = new THREE.Group()
  if (matrices.length === 0) return group
  for (const part of model) {
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, matrices.length)
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m))
    if (opts.colors) opts.colors.forEach((c, i) => mesh.setColorAt(i, c))
    mesh.castShadow = opts.cast ?? true
    mesh.receiveShadow = opts.receive ?? true
    mesh.computeBoundingSphere()
    group.add(mesh)
  }
  return group
}
