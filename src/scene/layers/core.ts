/**
 * L4 能量核心：脉动球体 + 暗红能量丝线。
 *
 * 心跳相位由主循环统一提供，音频的低频用的是同一条相位——
 * 关掉声音看画面、关掉画面听声音，两边的节拍必须能对上。
 */

import * as THREE from 'three';
import { FORMATION } from '../../config';
import { SH } from '../../shaders';
import { noise3 } from '../../utils/noise';
import { Rng } from '../../utils/math';
import type { RitualUniforms } from './rings';

export class EnergyCore {
  readonly group = new THREE.Group();
  private sphere: THREE.Mesh;
  private sphereMat: THREE.ShaderMaterial;
  private filaments: THREE.Mesh[] = [];
  private filamentMats: THREE.ShaderMaterial[] = [];
  /** 心跳相位，0..1 循环 */
  private phase = 0;

  constructor(shared: RitualUniforms, filamentCount = 7) {
    const shell = new THREE.IcosahedronGeometry(FORMATION.radius.core, 5);
    this.sphereMat = new THREE.ShaderMaterial({
      uniforms: {
        ...(shared as unknown as Record<string, THREE.IUniform>),
        uPulse: { value: 0 },
        uAmplitude: { value: FORMATION.radius.core * 0.34 },
        uCollapse: { value: 0 },
      },
      vertexShader: SH.coreVert,
      fragmentShader: SH.coreFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sphere = new THREE.Mesh(shell, this.sphereMat);
    this.sphere.frustumCulled = false;
    this.group.add(this.sphere);

    // 丝线：沿噪声曲线从外围钻进核心
    const rng = new Rng(881);
    for (let i = 0; i < filamentCount; i++) {
      const pts: THREE.Vector3[] = [];
      const a0 = (i / filamentCount) * Math.PI * 2 + rng.jitter(0.4);
      const rOut = FORMATION.radius.rune[1] * rng.range(0.75, 1.05);
      const yOut = rng.range(-0.35, 0.6);
      const segs = 26;
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        // 半径从外到内，角度带一点缠绕
        const r = THREE.MathUtils.lerp(rOut, FORMATION.radius.core * 0.55, Math.pow(t, 0.72));
        const a = a0 + t * rng.range(0.6, 1.9);
        const y = THREE.MathUtils.lerp(yOut, 0, Math.pow(t, 0.8));
        const n = noise3.fbm(Math.cos(a) * 1.4 + i * 5, y * 1.4, t * 2.4 + i, 4);
        pts.push(
          new THREE.Vector3(
            Math.cos(a) * r + n * 0.22 * (1 - t),
            y + n * 0.3 * (1 - t),
            Math.sin(a) * r + n * 0.22 * (1 - t),
          ),
        );
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const geo = new THREE.TubeGeometry(curve, 96, 0.006 + rng.range(0, 0.005), 6, false);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          ...(shared as unknown as Record<string, THREE.IUniform>),
          uSpeed: { value: rng.range(0.22, 0.42) },
          uSeed: { value: rng.next() },
          uSway: { value: 0.055 },
        },
        vertexShader: SH.filamentVert,
        fragmentShader: SH.filamentFrag,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.filaments.push(mesh);
      this.filamentMats.push(mat);
      this.group.add(mesh);
    }
  }

  /** @returns 当前心跳相位 0..1，供音频取用 */
  update(dt: number, energy: number, collapse: number, spinScale: number): number {
    // 能量越高心跳越快，但不能快到失去"心跳"的辨识度
    const period = FORMATION.corePulse * THREE.MathUtils.lerp(1.35, 0.72, energy);
    this.phase = (this.phase + dt / period) % 1;
    this.sphereMat.uniforms.uPulse.value = this.phase;
    this.sphereMat.uniforms.uCollapse.value = collapse;

    this.sphere.rotation.y += dt * 0.11 * spinScale;
    this.sphere.rotation.x += dt * 0.05 * spinScale;
    for (let i = 0; i < this.filaments.length; i++) {
      this.filaments[i].rotation.y -= dt * (0.035 + i * 0.004) * spinScale;
    }
    return this.phase;
  }

  get pulse(): number {
    return this.phase;
  }
}
