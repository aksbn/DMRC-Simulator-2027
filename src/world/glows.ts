import * as THREE from 'three';
import { climate } from './daylight';

/** Many small lights drawn as soft points: street lamps, headlights, tail lights. */
export class GlowPoints {
  readonly points: THREE.Points;
  private readonly position: THREE.BufferAttribute;
  private readonly tint: THREE.BufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private count = 0;

  constructor(capacity: number) {
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.tint = new THREE.BufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage); // colour and size in metres
    g.setAttribute('position', this.position); g.setAttribute('tint', this.tint);
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { strength: { value: 0 }, fog: climate.fog, rain: climate.rain },
      vertexShader: `
        attribute vec4 tint; varying vec3 vTint; varying float vFade; uniform float fog, rain;
        void main() {
          vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p;
          float away = length(p.xyz);
          vTint = tint.rgb;
          // Fog swells each light into a halo, then swallows it.
          vFade = exp(-away * mix(0.0011, 0.017, fog) - away * 0.002 * rain);
          gl_PointSize = clamp(tint.w * (1.0 + 2.6 * fog + 0.8 * rain) * projectionMatrix[1][1] * 460.0 / max(-p.z, 0.1), 1.6, 130.0);
        }`,
      fragmentShader: `
        varying vec3 vTint; varying float vFade; uniform float strength;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
          float core = smoothstep(0.34, 0.0, d), halo = pow(1.0 - d, 2.6);
          gl_FragColor = vec4((vTint * halo * 0.75 + mix(vTint, vec3(1.0), 0.6) * core * 1.9) * strength * vFade, 1.0);
        }`,
    });
    this.points = new THREE.Points(g, this.material); this.points.frustumCulled = false; this.points.visible = false; this.points.renderOrder = 3;
  }

  begin() { this.count = 0; }
  add(x: number, y: number, z: number, r: number, g: number, b: number, size: number) {
    if (this.count >= this.position.count) return;
    this.position.setXYZ(this.count, x, y, z); this.tint.setXYZW(this.count++, r, g, b, size);
    this.position.needsUpdate = this.tint.needsUpdate = true;
  }
  end(strength: number) { this.points.geometry.setDrawRange(0, this.count); this.points.visible = this.count > 0 && strength > 0.02; this.material.uniforms.strength.value = strength; }
}

/** Soft pools of light lying on the road. */
export class Pools {
  readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly material: THREE.ShaderMaterial;
  private count = 0;

  constructor(private readonly capacity: number, colour: string, private readonly level: number) {
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { colour: { value: new THREE.Color(colour) }, strength: { value: 0 }, fog: climate.fog, wet: climate.wet },
      vertexShader: 'varying vec2 vP; varying float vAway; void main() { vP = uv * 2.0 - 1.0; vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vAway = length(p.xyz); gl_Position = projectionMatrix * p; }',
      fragmentShader: `
        varying vec2 vP; varying float vAway; uniform vec3 colour; uniform float strength, fog, wet;
        void main() { float d = dot(vP, vP); if (d > 1.0) discard; float f = 1.0 - d; gl_FragColor = vec4(colour * strength * f * f * (1.0 + 0.7 * wet) * exp(-vAway * mix(0.0009, 0.016, fog)), 1.0); }`,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), this.material, capacity);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.count = 0; this.mesh.renderOrder = 2;
  }

  begin() { this.count = 0; }
  /** `w` and `l` are half-width and half-length in metres. */
  add(x: number, y: number, z: number, yaw: number, w: number, l: number) {
    if (this.count >= this.capacity) return;
    this.mesh.setMatrixAt(this.count++, this.m.compose(this.p.set(x, y, z), this.q.setFromAxisAngle(this.up, yaw), this.s.set(w, 1, l)));
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  end(strength: number) { this.mesh.count = this.count; this.mesh.visible = this.count > 0 && strength > 0.02; this.material.uniforms.strength.value = strength * this.level; }
}
