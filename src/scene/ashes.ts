/**
 * 背景常驻的金色碎屑与灰烬。
 *
 * 纯黑背景是必要的，但完全空的黑没有空气感。几千粒极暗的碎屑
 * 缓慢漂浮，就能把"黑"变成"有深度的黑"。
 *
 * 用 Points + 自定义着色器，不用 Sprite：五千个 Sprite 是五千个
 * Object3D，光是场景遍历和矩阵更新就能吃掉整个帧预算。
 * 位置全部在顶点着色器里解析计算，CPU 每帧只写一个 uTime。
 */

import * as THREE from 'three';
import { COLOR, PARTICLES } from '../config';
import { byTier } from '../core/quality';
import { SH } from '../shaders';
import { Rng } from '../utils/math';

export class Ashes {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;

  constructor() {
    const count = byTier(PARTICLES.ashes);
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count * 3);
    const scale = new Float32Array(count);
    const rng = new Rng(6060);
    for (let i = 0; i < count; i++) {
      // 圆柱形分布：中间密、外围疏，正好贴合相机的视锥
      const a = rng.next() * Math.PI * 2;
      const r = Math.pow(rng.next(), 0.62) * 16;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = rng.range(-3, 11);
      pos[i * 3 + 2] = Math.sin(a) * r - 2;
      seed[i * 3] = rng.next();
      seed[i * 3 + 1] = rng.next();
      seed[i * 3 + 2] = rng.next();
      scale[i] = rng.range(0.35, 1.8);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    geo.setAttribute('aScale', new THREE.BufferAttribute(scale, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 60);

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSize: { value: 34 },
        uPixelRatio: { value: 1 },
        uSink: { value: 0 },
        uBlast: { value: 0 },
        uBlastOrigin: { value: new THREE.Vector3(0, 1.2, 0) },
        uEnergy: { value: 0 },
        uGold: { value: new THREE.Color(COLOR.gold) },
        uBlood: { value: new THREE.Color(COLOR.blood) },
      },
      vertexShader: SH.ashesVert,
      fragmentShader: SH.ashesFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
  }

  update(dt: number, energy: number, sink: number, pixelRatio: number): void {
    const u = this.mat.uniforms;
    u.uTime.value += dt;
    u.uEnergy.value = energy;
    u.uSink.value = sink;
    u.uPixelRatio.value = pixelRatio;
    // 冲击波推力自行衰减，调用方只需在爆发那一刻打一次
    if (u.uBlast.value > 0) u.uBlast.value = Math.max(0, u.uBlast.value - dt * 0.55);
  }

  blast(origin: THREE.Vector3, strength = 1): void {
    this.mat.uniforms.uBlast.value = strength;
    this.mat.uniforms.uBlastOrigin.value.copy(origin);
  }
}
