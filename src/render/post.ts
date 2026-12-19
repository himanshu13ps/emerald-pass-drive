import * as THREE from 'three'
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, SMAAPreset,
  ToneMappingEffect, ToneMappingMode, VignetteEffect,
} from 'postprocessing'
import { N8AOPostPass } from 'n8ao'

export interface Post {
  composer: EffectComposer
  setSize(w: number, h: number): void
  setCamera(c: THREE.Camera): void
}

export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, quality: 'low' | 'high'): Post {
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 })
  const renderPass = new RenderPass(scene, camera)
  composer.addPass(renderPass)

  const ao = new N8AOPostPass(scene, camera, innerWidth, innerHeight)
  ao.configuration.aoRadius = 3.0
  ao.configuration.distanceFalloff = 1.2
  ao.configuration.intensity = 2.2
  ao.configuration.halfRes = quality === 'low'
  ao.configuration.gammaCorrection = false
  ao.setQualityMode(quality === 'low' ? 'Performance' : 'Medium')
  composer.addPass(ao)

  const bloom = new BloomEffect({ intensity: 0.55, luminanceThreshold: 0.85, luminanceSmoothing: 0.2, mipmapBlur: true, radius: 0.7 })
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC })
  const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.42 })
  const smaa = new SMAAEffect({ preset: quality === 'low' ? SMAAPreset.LOW : SMAAPreset.HIGH })
  composer.addPass(new EffectPass(camera, bloom, tone, vignette))
  composer.addPass(new EffectPass(camera, smaa))

  return {
    composer,
    setSize: (w, h) => composer.setSize(w, h),
    setCamera: (c) => { renderPass.mainCamera = c; ao.camera = c as THREE.PerspectiveCamera },
  }
}
