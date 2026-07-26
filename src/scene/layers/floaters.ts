/**
 * L5 浮游物：符咒卷轴、燃烧香烛、铜钱、骨片。
 *
 * 这一层的作用不是"多点东西"，而是给光找到可以打断的对象。
 * 它们全部 castShadow，跟随掌心的那盏暗红光扫过去时，
 * 祭坛石面上会出现一排随手移动的影子——这才是空间感的来源。
 *
 * 轨道参数在构造时一次性算好存进定长数组，update 里只做三角函数，
 * 主循环内零分配。
 */

import * as THREE from 'three';
import { COLOR, FORMATION } from '../../config';
import { Rng } from '../../utils/math';
import { talismanMap } from '../assets';
import { applyStoneMaterial } from './altar';

interface Orbit {
  radius: number;
  height: number;
  speed: number;
  phase: number;
  bob: number;
  bobSpeed: number;
  spin: THREE.Vector3;
  /** 出厂值。冲击波是相对它做偏移的，不是在当前值上反复相乘。 */
  baseRadius: number;
  baseSpeed: number;
}

export class Floaters {
  readonly group = new THREE.Group();
  private objects: THREE.Object3D[] = [];
  private orbits: Orbit[] = [];
  private rng = new Rng(31337);
  /** 展开/收拢的当前系数，由主循环喂 */
  private spread = 1;

  constructor(candleTemplate: THREE.Object3D | null, shared: { time: { value: number }; energy: { value: number }; backlash: { value: number } }) {
    this.buildScrolls();
    this.buildCoins();
    this.buildBones();
    if (candleTemplate) this.buildCandles(candleTemplate, shared);
  }

  private addOrbiter(obj: THREE.Object3D, radiusRange: [number, number], heightRange: [number, number], speed: number): void {
    const r = this.rng;
    obj.castShadow = true;
    obj.receiveShadow = false;
    this.group.add(obj);
    this.objects.push(obj);
    const radius = r.range(radiusRange[0], radiusRange[1]);
    const spd = speed * r.range(0.7, 1.35) * (r.next() < 0.5 ? -1 : 1);
    this.orbits.push({
      radius,
      baseRadius: radius,
      height: r.range(heightRange[0], heightRange[1]),
      speed: spd,
      baseSpeed: spd,
      phase: r.next() * Math.PI * 2,
      bob: r.range(0.05, 0.22),
      bobSpeed: r.range(0.25, 0.7),
      spin: new THREE.Vector3(r.range(-0.5, 0.5), r.range(-0.9, 0.9), r.range(-0.5, 0.5)),
    });
  }

  /** 符咒卷轴：被风吹得微微卷起的一张纸 */
  private buildScrolls(): void {
    const tex = talismanMap();
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      alphaTest: 0.12,
      side: THREE.DoubleSide,
      roughness: 0.92,
      metalness: 0,
      emissive: new THREE.Color(COLOR.blood),
      emissiveIntensity: 0.05,
    });
    for (let i = 0; i < FORMATION.floaters.scrolls; i++) {
      const geo = new THREE.PlaneGeometry(0.17, 0.5, 4, 12);
      // 沿长边弯一下：完全平的纸片会露出它只是个 quad
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const bend = this.rng.range(0.1, 0.28);
      for (let v = 0; v < pos.count; v++) {
        const y = pos.getY(v);
        const x = pos.getX(v);
        pos.setZ(v, Math.sin((y / 0.5 + 0.5) * Math.PI) * bend * 0.4 + x * bend * 0.5);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      this.addOrbiter(new THREE.Mesh(geo, mat), [1.9, 3.0], [0.7, 2.2], 0.16);
    }
  }

  /** 铜钱：外圆内方 */
  private buildCoins(): void {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, 0.11, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.moveTo(-0.035, -0.035);
    hole.lineTo(0.035, -0.035);
    hole.lineTo(0.035, 0.035);
    hole.lineTo(-0.035, 0.035);
    hole.closePath();
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1, curveSegments: 18 });
    geo.center();
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(COLOR.gold).multiplyScalar(0.42),
      roughness: 0.52,
      metalness: 0.75,
      emissive: new THREE.Color(COLOR.gold),
      emissiveIntensity: 0.06,
    });
    for (let i = 0; i < FORMATION.floaters.coins; i++) {
      this.addOrbiter(new THREE.Mesh(geo, mat), [1.5, 3.1], [0.5, 2.6], 0.22);
    }
  }

  /** 骨片：把四面体的顶点随机拉长，得到不重样的碎骨 */
  private buildBones(): void {
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(COLOR.bone).multiplyScalar(0.5),
      roughness: 0.86,
      metalness: 0.02,
    });
    for (let i = 0; i < FORMATION.floaters.bones; i++) {
      const geo = new THREE.TetrahedronGeometry(this.rng.range(0.05, 0.12), 0);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        pos.setXYZ(
          v,
          pos.getX(v) * this.rng.range(0.5, 1.5),
          pos.getY(v) * this.rng.range(0.7, 2.6),
          pos.getZ(v) * this.rng.range(0.4, 1.2),
        );
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      this.addOrbiter(new THREE.Mesh(geo, mat), [1.2, 3.2], [0.3, 2.8], 0.3);
    }
  }

  /** 香烛：直接用 candle.glb，套上和祭坛同一套石material，焰色单独加回来 */
  private buildCandles(
    template: THREE.Object3D,
    shared: { time: { value: number }; energy: { value: number }; backlash: { value: number } },
  ): void {
    for (let i = 0; i < FORMATION.floaters.candles; i++) {
      const clone = template.clone(true);
      // clone 会共享材质实例，这里要各自独立才能分别注入
      clone.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.material = (Array.isArray(m.material) ? m.material[0] : m.material).clone();
      });
      applyStoneMaterial(clone, 2.1, shared);
      const holder = new THREE.Group();
      holder.add(clone);
      const ang = (i / FORMATION.floaters.candles) * Math.PI * 2;
      const r = FORMATION.radius.outer * 0.78;
      holder.position.set(Math.cos(ang) * r, 0, Math.sin(ang) * r);
      holder.rotation.y = -ang;
      holder.castShadow = true;
      clone.traverse((o) => {
        o.castShadow = true;
        o.receiveShadow = true;
      });
      // 蜡烛立在地上不参与轨道，它们是这个空间的"家具"
      this.group.add(holder);
    }
  }

  update(dt: number, t: number, spread: number, spinScale: number): void {
    this.spread += (spread - this.spread) * Math.min(1, dt * 8);
    // 被吹散之后缓慢归位。没有这一步，共鸣态里每按一次咆哮浮游物就
    // 外扩一圈，几分钟后它们会全部飞出画面。
    for (let i = 0; i < this.orbits.length; i++) {
      const o = this.orbits[i];
      o.radius += (o.baseRadius - o.radius) * Math.min(1, dt * 0.35);
      o.speed += (o.baseSpeed - o.speed) * Math.min(1, dt * 0.45);
    }
    for (let i = 0; i < this.objects.length; i++) {
      const o = this.objects[i];
      const orb = this.orbits[i];
      const a = orb.phase + t * orb.speed * spinScale;
      const r = orb.radius * this.spread;
      o.position.set(Math.cos(a) * r, orb.height + Math.sin(t * orb.bobSpeed + orb.phase) * orb.bob, Math.sin(a) * r);
      o.rotation.x += orb.spin.x * dt * spinScale;
      o.rotation.y += orb.spin.y * dt * spinScale;
      o.rotation.z += orb.spin.z * dt * spinScale;
    }
  }

  /** 炸裂/冲击波时把浮游物吹散。相对出厂值封顶，反复触发也不会越吹越远。 */
  scatter(strength: number): void {
    for (let i = 0; i < this.orbits.length; i++) {
      const o = this.orbits[i];
      o.radius = Math.min(o.radius + o.baseRadius * strength * 0.5, o.baseRadius * 2.2);
      o.speed = Math.sign(o.baseSpeed) * Math.min(Math.abs(o.speed) + Math.abs(o.baseSpeed) * strength, Math.abs(o.baseSpeed) * 3);
    }
  }
}
