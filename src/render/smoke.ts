import * as THREE from 'three'

/**
 * Tyre smoke: a fixed pool of soft particles that puff out where the rear
 * tyres touch the road while they slide or spin, then rise, grow and fade.
 */
const MAX = 600
const LIFE = 2.2

export class TyreSmoke {
  readonly points: THREE.Points
  private readonly pos = new Float32Array(MAX * 3)
  private readonly vel = new Float32Array(MAX * 3)
  private readonly age = new Float32Array(MAX).fill(LIFE)
  private readonly ageAttr: THREE.BufferAttribute
  private next = 0
  private carry = 0

  constructor() {
    const g = new THREE.BufferGeometry()
    const posAttr = new THREE.BufferAttribute(this.pos, 3)
    posAttr.setUsage(THREE.DynamicDrawUsage)
    this.ageAttr = new THREE.BufferAttribute(this.age, 1)
    this.ageAttr.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('position', posAttr)
    g.setAttribute('aAge', this.ageAttr)
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uScale: { value: innerHeight / 2 } },
      vertexShader: `
        attribute float aAge;
        uniform float uScale;
        varying float vA;
        void main() {
          float t = aAge / ${LIFE.toFixed(1)};
          vA = t < 1.0 ? (1.0 - t) * smoothstep(0.0, 0.08, t) : 0.0;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = t < 1.0 ? (0.6 + 3.2 * t) * uScale / -mv.z : 0.0;
        }`,
      fragmentShader: `
        varying float vA;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d) * 2.0;
          float a = smoothstep(1.0, 0.2, r) * vA * 0.32;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vec3(0.86, 0.85, 0.83), a);
        }`,
    })
    this.points = new THREE.Points(g, mat)
    this.points.frustumCulled = false
    this.points.renderOrder = 2
  }

  /** `amount` 0..1 per emitter; emitters are world positions at the tyre contact. */
  update(dt: number, emitters: THREE.Vector3[], amount: number, carVel: THREE.Vector3): void {
    this.carry += amount * 90 * dt * emitters.length
    while (this.carry >= 1) {
      this.carry -= 1
      const e = emitters[this.next % emitters.length]
      const k = this.next % MAX
      this.pos[k * 3] = e.x + (Math.random() - 0.5) * 0.3
      this.pos[k * 3 + 1] = e.y + 0.1
      this.pos[k * 3 + 2] = e.z + (Math.random() - 0.5) * 0.3
      this.vel[k * 3] = carVel.x * 0.25 + (Math.random() - 0.5) * 1.2
      this.vel[k * 3 + 1] = 0.4 + Math.random() * 0.6
      this.vel[k * 3 + 2] = carVel.z * 0.25 + (Math.random() - 0.5) * 1.2
      this.age[k] = 0
      this.next++
    }
    const drag = Math.exp(-dt * 1.6)
    for (let k = 0; k < MAX; k++) {
      if (this.age[k] >= LIFE) continue
      this.age[k] += dt
      this.vel[k * 3] *= drag
      this.vel[k * 3 + 2] *= drag
      this.pos[k * 3] += this.vel[k * 3] * dt
      this.pos[k * 3 + 1] += this.vel[k * 3 + 1] * dt
      this.pos[k * 3 + 2] += this.vel[k * 3 + 2] * dt
    }
    this.points.geometry.attributes.position.needsUpdate = true
    this.ageAttr.needsUpdate = true
  }

  resize(): void {
    ;(this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = innerHeight / 2
  }
}
