import * as THREE from 'three'
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, SMAAPreset,
  ToneMappingEffect, ToneMappingMode, VignetteEffect,
} from 'postprocessing'
import { N8AOPostPass } from 'n8ao'
import type { Quality } from '../game/quality.ts'

export interface Post {
  composer: EffectComposer
  setSize(w: number, h: number): void
  setCamera(c: THREE.Camera): void
}

export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, quality: Quality): Post {
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 })
  const renderPass = new RenderPass(scene, camera)
  composer.addPass(renderPass)

  let ao: InstanceType<typeof N8AOPostPass> | null = null
  if (quality.ao !== 'off') {
    ao = new N8AOPostPass(scene, camera, innerWidth, innerHeight)
    ao.configuration.aoRadius = 3.0
    ao.configuration.distanceFalloff = 1.2
    ao.configuration.intensity = 2.2
    ao.configuration.halfRes = quality.ao === 'half'
    ao.configuration.gammaCorrection = false
    ao.setQualityMode(quality.ao === 'half' ? 'Performance' : 'Medium')
    composer.addPass(ao)
  }

  const bloom = new BloomEffect({ intensity: 0.55, luminanceThreshold: 0.85, luminanceSmoothing: 0.2, mipmapBlur: true, radius: 0.7 })
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC })
  const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.42 })
  const smaa = new SMAAEffect({ preset: quality.smaaHigh ? SMAAPreset.HIGH : SMAAPreset.MEDIUM })
  composer.addPass(new EffectPass(camera, bloom, tone, vignette))
  composer.addPass(new EffectPass(camera, smaa))

  return {
    composer,
    setSize: (w, h) => composer.setSize(w, h),
    setCamera: (c) => { renderPass.mainCamera = c; if (ao) ao.camera = c as THREE.PerspectiveCamera },
  }
}
