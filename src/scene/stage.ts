/**
 * 渲染舞台：渲染器、相机、布光、后期。
 *
 * 布光里最关键的一盏是 palmLight —— 一盏跟着掌心走的暗红光源，
 * 它在祭坛石面上投出的、随手移动的阴影，说服力超过其余所有特效之和：
 * 那一刻用户不再觉得"我在操作一个网页"，而是"我的手在那个空间里"。
 * 用 SpotLight 而不是 PointLight，是因为点光源要渲六个面的立方阴影图，
 * 而这里的光只需要从上往下照一个方向，一张阴影图就够，省下的五次
 * 阴影渲染正好是 60fps 的余量。
 */

import * as THREE from 'three';
import { CAMERA, COLOR, QUALITY } from '../config';
import { getTier } from '../core/quality';
import { PostFX } from './postfx';

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly post: PostFX;

  /** 跟随掌心的暗红光 */
  readonly palmLight: THREE.SpotLight;
  private key: THREE.DirectionalLight;
  private fill: THREE.DirectionalLight;
  private rim: THREE.DirectionalLight;
  private ambient: THREE.AmbientLight;

  /** 相机的目标位姿，主循环用阻尼追过去 */
  readonly camTarget = new THREE.Vector3(...CAMERA.lookAt);
  readonly camPos = new THREE.Vector3(...CAMERA.position);
  private lookAtNow = new THREE.Vector3(...CAMERA.lookAt);

  private width = 1;
  private height = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false, // 后期链里已有颗粒与色散，MSAA 的收益不值它的开销
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.toneMapping = THREE.NeutralToneMapping; // ACES 会把暗红推向橙，破坏四色约束
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.lookAtNow);

    // 三点布光：全部压得很低，画面 80% 以上必须是黑的
    this.key = new THREE.DirectionalLight(0xbfc6d2, 0.78);
    this.key.position.set(-4.2, 6.5, 4.0);
    this.key.castShadow = false;
    this.scene.add(this.key);

    this.fill = new THREE.DirectionalLight(0x8b0000, 0.16);
    this.fill.position.set(5.0, 2.0, 2.5);
    this.scene.add(this.fill);

    this.rim = new THREE.DirectionalLight(0xc9a961, 0.58);
    this.rim.position.set(0.5, 3.0, -6.5);
    this.scene.add(this.rim);

    this.ambient = new THREE.AmbientLight(0x0a0c10, 1.0);
    this.scene.add(this.ambient);

    // 光锥收窄、衰减加快：早先它是一盏 57° 的泛光，把整块地面刷成褐色，
    // 阴影反而淹在亮底里看不见。窄光锥 + 快衰减之后，被照亮的只有
    // 祭坛周围一小片，影子才有对比可言。
    this.palmLight = new THREE.SpotLight(COLOR.blood, 0, 12, Math.PI * 0.2, 0.82, 1.9);
    this.palmLight.position.set(0, 4.2, 2.0);
    this.palmLight.target.position.set(0, 0, 0);
    this.palmLight.castShadow = true;
    this.palmLight.shadow.bias = -0.0022;
    this.palmLight.shadow.normalBias = 0.02;
    this.palmLight.shadow.camera.near = 0.6;
    this.palmLight.shadow.camera.far = 18;
    this.scene.add(this.palmLight);
    this.scene.add(this.palmLight.target);

    this.post = new PostFX(this.renderer, this.camera, 1, 1);
    this.applyQuality();
  }

  applyQuality(): void {
    const tier = getTier();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY.pixelRatio[tier]));
    const shadowSize = QUALITY.shadow[tier];
    if (shadowSize === 0) {
      this.palmLight.castShadow = false;
      this.renderer.shadowMap.enabled = false;
    } else {
      this.palmLight.castShadow = true;
      this.renderer.shadowMap.enabled = true;
      this.palmLight.shadow.mapSize.set(shadowSize, shadowSize);
      // 改过 mapSize 之后必须丢掉旧的阴影贴图，否则尺寸不生效
      this.palmLight.shadow.map?.dispose();
      this.palmLight.shadow.map = null;
    }
    this.post.applyQuality();
    this.setSize(this.width, this.height);
  }

  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.post.setSize(width, height);
  }

  /** 相机用阻尼追目标，避免手势直接驱动相机时的神经质抖动 */
  updateCamera(dt: number): void {
    const k = 1 - Math.exp(-dt / 0.42);
    this.camera.position.lerp(this.camPos, k);
    this.lookAtNow.lerp(this.camTarget, k);
    this.camera.lookAt(this.lookAtNow);
  }

  render(dt: number): void {
    this.post.render(this.scene, dt);
  }

  /** 主循环外的一次性探针：测几帧的渲染耗时用来选画质档 */
  probe(frames = 4): number {
    const t0 = performance.now();
    for (let i = 0; i < frames; i++) {
      this.renderer.setRenderTarget(this.post.sceneTarget);
      this.renderer.render(this.scene, this.camera);
    }
    this.renderer.setRenderTarget(null);
    // 强制同步：不读一次像素的话 GPU 还在排队，测到的只是提交耗时
    const buf = new Uint8Array(4);
    this.renderer.readRenderTargetPixels(this.post.sceneTarget, 0, 0, 1, 1, buf);
    return (performance.now() - t0) / frames;
  }
}
