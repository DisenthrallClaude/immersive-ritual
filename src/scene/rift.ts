/**
 * 空间中央的垂直裂缝。
 *
 * 分镜里它出现在碎片散尽之后、神兽显形之前，是"从哪里来"的答案。
 * 几何上只是一张永远面向相机的方片；难点全在着色器：要在一块 #000
 * 的背景上表现出"比黑更黑"。做法是靠对比——边缘立刻拉起腐蚀金高光
 * 与暗红丝线，把中间压下去；同时把裂缝的屏幕位置交给后期，
 * 让 grade pass 在它两侧做折射，这样"空间被撕开"才是真的被撕开。
 */

import * as THREE from 'three';
import { SH } from '../shaders';
import type { RitualUniforms } from './layers/rings';

export class Rift {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor(shared: RitualUniforms, width = 3.4, height = 5.2) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        ...(shared as unknown as Record<string, THREE.IUniform>),
        uOpen: { value: 0 },
        uSeed: { value: 0.61 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: SH.riftFrag,
      transparent: true,
      depthWrite: false,
      // 裂缝内部要压暗，所以不能用加性混合
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  set open(v: number) {
    this.mat.uniforms.uOpen.value = v;
    // 可见性只看撑开量。早先这里还或上了共享的 uOpacity，结果整个仪式
    // 全程都能看到一条竖直的金色细缝——那是裂缝在 uOpen=0 时的最小宽度。
    this.mesh.visible = v > 0.001;
  }

  get open(): number {
    return this.mat.uniforms.uOpen.value as number;
  }

  show(visible: boolean): void {
    this.mesh.visible = visible;
  }

  /** 永远正对相机：裂缝是"看向另一侧"的洞，侧面看到它有厚度就穿帮了 */
  faceCamera(camera: THREE.Camera): void {
    this.mesh.quaternion.copy(camera.quaternion);
  }

  /** 裂缝中心在屏幕上的横向位置 0..1，供后期做折射 */
  screenX(camera: THREE.Camera, tmp: THREE.Vector3): number {
    tmp.setFromMatrixPosition(this.mesh.matrixWorld);
    tmp.project(camera);
    return tmp.x * 0.5 + 0.5;
  }
}
