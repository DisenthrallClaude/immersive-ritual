/**
 * 觉醒炸裂时的金色碎片。
 *
 * 分镜要求碎片"向摄像机方向冲来并擦身而过"。这里的做法是把速度方向
 * 强烈地偏向相机：大部分碎片从画面两侧掠过，少数直接穿过镜头。
 * 穿过镜头的那几粒是整个爆点的关键——观众会本能地躲一下。
 *
 * 运动在着色器里解析求解，两万四千粒 CPU 一次都不用碰。
 */

import * as THREE from 'three';
import { COLOR, PARTICLES } from '../config';
import { byTier } from '../core/quality';
import { SH } from '../shaders';
import { Rng } from '../utils/math';

export class Shards {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  private running = false;

  constructor() {
    const count = byTier(PARTICLES.shards);
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const dir = new Float32Array(count * 3);
    const params = new Float32Array(count * 3);
    const rng = new Rng(777);
    for (let i = 0; i < count; i++) {
      // 起点铺在阵法各环上，炸开时才像"阵法本身碎了"而不是凭空生出粒子
      const ring = rng.next();
      const r = ring < 0.4 ? rng.range(0.2, 1.4) : ring < 0.8 ? rng.range(1.4, 2.5) : rng.range(2.5, 3.1);
      const a = rng.next() * Math.PI * 2;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = rng.range(-0.1, 0.4);
      pos[i * 3 + 2] = Math.sin(a) * r;

      // 球面均匀方向，着色器里再朝相机压
      const z = rng.range(-1, 1);
      const t = rng.next() * Math.PI * 2;
      const s = Math.sqrt(1 - z * z);
      dir[i * 3] = s * Math.cos(t);
      dir[i * 3 + 1] = s * Math.sin(t) * 0.55 + 0.25;
      dir[i * 3 + 2] = z;

      params[i * 3] = rng.range(2.4, 11.0); // 速度
      params[i * 3 + 1] = rng.range(0.3, 1.9); // 尺寸
      params[i * 3 + 2] = rng.next() * Math.PI * 2; // 自旋相位
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
    geo.setAttribute('aParams', new THREE.BufferAttribute(params, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 200);

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: -1 },
        uSize: { value: 46 },
        uPixelRatio: { value: 1 },
        uOrigin: { value: new THREE.Vector3(0, 1.1, 0) },
        uSpread: { value: 1 },
        uGold: { value: new THREE.Color(COLOR.gold) },
        uBone: { value: new THREE.Color(COLOR.bone) },
      },
      vertexShader: SH.shardsVert,
      fragmentShader: SH.shardsFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  burst(origin: THREE.Vector3): void {
    this.mat.uniforms.uOrigin.value.copy(origin);
    this.mat.uniforms.uTime.value = 0;
    this.points.visible = true;
    this.running = true;
  }

  update(dt: number, pixelRatio: number): void {
    this.mat.uniforms.uPixelRatio.value = pixelRatio;
    if (!this.running) return;
    const u = this.mat.uniforms;
    u.uTime.value += dt;
    // 碎片寿命 2.6s，之后整组关掉，别让它白白占着绘制调用
    if (u.uTime.value > 2.8) {
      this.running = false;
      this.points.visible = false;
    }
  }

  get active(): boolean {
    return this.running;
  }
}
