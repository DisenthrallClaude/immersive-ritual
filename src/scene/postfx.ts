/**
 * 后期管线。
 *
 * 场景先渲进一张自有的 RT（带 DepthTexture），再由 EffectComposer 接手：
 *
 *   自有 RT → [源 pass] → UnrealBloom → grade（色散/景深/径向模糊/颗粒/暗角）→ Output
 *
 * 为什么不直接用 RenderPass 起头：grade 需要读深度做景深，而 composer
 * 的两张 pingpong RT 在 clone 时共享深度附件，中间任何一次 clear 都会
 * 把深度冲掉。把场景渲进自己掌握的 RT，深度就永远是这一帧的。
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';
import { COLOR, POST } from '../config';
import { byTier } from '../core/quality';
import { SH } from '../shaders';

export class PostFX {
  readonly composer: EffectComposer;
  readonly sceneTarget: THREE.WebGLRenderTarget;
  readonly bloom: UnrealBloomPass;
  readonly grade: ShaderPass;
  private source: ShaderPass;
  private width = 1;
  private height = 1;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ) {
    const depth = new THREE.DepthTexture(width, height);
    depth.type = THREE.UnsignedIntType;
    this.sceneTarget = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      depthTexture: depth,
      samples: 0,
    });

    this.composer = new EffectComposer(this.renderer);
    this.composer.renderTarget1.texture.type = THREE.HalfFloatType;
    this.composer.renderTarget2.texture.type = THREE.HalfFloatType;

    // 源 pass：把自有 RT 的内容送进 composer 的 pingpong 链。
    // textureID 传一个不存在的名字，ShaderPass 才不会用 readBuffer 覆盖它。
    this.source = new ShaderPass(
      {
        name: 'RitualSource',
        uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms),
        vertexShader: CopyShader.vertexShader,
        fragmentShader: CopyShader.fragmentShader,
      },
      'tSourceUnused',
    );
    this.source.uniforms.tDiffuse.value = this.sceneTarget.texture;
    this.source.uniforms.opacity.value = 1;
    this.composer.addPass(this.source);

    // 阈值宁高勿低：过曝糊成一团是这类作品最常见的失败
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      POST.bloom.strength,
      POST.bloom.radius,
      POST.bloom.threshold,
    );
    this.composer.addPass(this.bloom);

    this.grade = new ShaderPass({
      name: 'RitualGrade',
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: depth },
        uResolution: { value: new THREE.Vector2(width, height) },
        uTime: { value: 0 },
        uDispersion: { value: POST.dispersion },
        uGrain: { value: POST.grain },
        uVignette: { value: new THREE.Vector2(POST.vignette.offset, POST.vignette.darkness) },
        uRadialBlur: { value: 0 },
        uRadialOrigin: { value: new THREE.Vector2(0, 0) },
        uDofEnabled: { value: 1 },
        uFocus: { value: POST.dof.focus },
        uAperture: { value: POST.dof.aperture },
        uMaxBlur: { value: POST.dof.maxBlur },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
        uBacklash: { value: 0 },
        uFlash: { value: 0 },
        uFlashColor: { value: new THREE.Color(COLOR.blood) },
        uWhiteOut: { value: 0 },
        uShock: { value: 0 },
        uShockOrigin: { value: new THREE.Vector2(0, 0) },
        uShockRadius: { value: 0 },
        uRiftOpen: { value: 0 },
        uRiftX: { value: 0.5 },
        uBlood: { value: new THREE.Color(COLOR.blood) },
      },
      vertexShader: SH.fullscreenVert,
      fragmentShader: SH.gradeFrag,
    });
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());

    this.setSize(width, height);
  }

  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    const pr = this.renderer.getPixelRatio();
    const w = Math.max(1, Math.floor(width * pr));
    const h = Math.max(1, Math.floor(height * pr));
    this.sceneTarget.setSize(w, h);
    this.composer.setSize(width, height);
    this.grade.uniforms.uResolution.value.set(w, h);
    // Bloom 的分辨率跟着走，否则窗口变化后光晕半径会漂
    this.bloom.setSize(width, height);
  }

  applyQuality(): void {
    this.grade.uniforms.uDofEnabled.value = byTier(POST_DOF) ? 1 : 0;
    this.setSize(this.width, this.height);
  }

  render(scene: THREE.Scene, dt: number): void {
    this.grade.uniforms.uTime.value += dt;
    this.grade.uniforms.uNear.value = this.camera.near;
    this.grade.uniforms.uFar.value = this.camera.far;

    this.renderer.setRenderTarget(this.sceneTarget);
    this.renderer.clear(true, true, true);
    this.renderer.render(scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.composer.render(dt);
  }

  dispose(): void {
    this.sceneTarget.dispose();
    this.composer.dispose();
  }
}

// 单独抽出来是为了让 byTier 的表在类型上闭合
const POST_DOF = { high: true, medium: false, low: false } as const;
