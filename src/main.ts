/**
 * 入口：把视觉、追踪、状态机、音频、UI 接在一起，并跑主循环。
 *
 * 两条贯穿全局的时序约定：
 *
 * 1. 追踪 30fps、渲染 60fps。手势只在追踪帧更新，渲染帧一律走插值。
 *    把渲染绑在追踪回调上是这类项目最典型的翻车方式——画面会以 30fps
 *    一跳一跳地动，而且掉一帧检测就卡一下。
 *
 * 2. 主循环里零对象分配。所有向量、颜色、临时量都在这里预分配后复用，
 *    否则每帧几十个 Vector3 会在几分钟内攒出可见的 GC 抖动，
 *    正好撞上"连续运行 5 分钟帧率无衰减"这条验收。
 */

import * as THREE from 'three';
import './ui/styles.css';

import { BEAST, COPY, FORMATION, RITE, VISION } from './config';
import { bus } from './core/bus';
import { pickTierFromProbe, onTierChange, setTier } from './core/quality';
import { Ritual, type RitualInput } from './core/ritual';
import { SilentDriver } from './core/silent';
import { clamp01, damp } from './core/tween';
import { audio } from './audio/engine';
import { Formation } from './scene/formation';
import { Stage } from './scene/stage';
import { Beast } from './scene/beast';
import { loadModel, normalizeModel } from './scene/assets';
import { Camera } from './vision/camera';
import { GestureEngine } from './vision/gestures';
import { HandTracker, LM } from './vision/handTracker';
import { projection } from './vision/projection';
import { SkeletonLayer } from './vision/skeleton';
import { buildOverlay, hideGate, showGate, stageLabel } from './ui/overlay';
import { Intro } from './ui/intro';
import { Memento } from './ui/memento';
import { Monitor } from './ui/monitor';
import { clamp, Rng } from './utils/math';
import { noise3 } from './utils/noise';

// ─────────────────────────────────────────────────────────────
// 能力检测：不达标的直接给闸门页，不要让用户看一堆报错
// ─────────────────────────────────────────────────────────────
function hasWebGL2(): boolean {
  try {
    const cv = document.createElement('canvas');
    return !!cv.getContext('webgl2');
  } catch {
    return false;
  }
}

function isMobile(): boolean {
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const narrow = Math.min(window.innerWidth, window.innerHeight) < 620;
  const ua = /Android|iPhone|iPad|iPod|Mobile|Silk/i.test(navigator.userAgent);
  return (coarse && narrow) || (ua && coarse);
}

const ui = buildOverlay();

if (isMobile()) {
  showGate(ui.gate, COPY.mobile, COPY.mobileSub, 'DESKTOP ONLY');
} else if (!hasWebGL2()) {
  showGate(ui.gate, COPY.noWebgl, COPY.noWebglSub, 'WEBGL2 REQUIRED');
} else {
  void boot();
}

async function boot(): Promise<void> {
  // ── 场景装配 ────────────────────────────────────────────
  const stage = new Stage(ui.sceneCanvas);
  const formation = new Formation();
  stage.scene.add(formation.group);

  const beast = new Beast();
  stage.scene.add(beast.group);

  const skeleton = new SkeletonLayer();
  document.body.insertBefore(skeleton.canvas, document.getElementById('ui'));

  const monitor = new Monitor(ui.monitorFrame);
  const memento = new Memento();

  const camera = new Camera();
  const tracker = new HandTracker();
  const gestures = new GestureEngine();
  const silent = new SilentDriver();

  let silentMode = false;
  let cameraReady = false;
  let captureRequested = false;
  let beastLoading = false;

  // 预分配的临时量：主循环里绝不 new
  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();
  const rayOrigin = new THREE.Vector3();
  const rayDir = new THREE.Vector3();
  const shakeRng = new Rng(555);
  const baseCamPos = new THREE.Vector3(...stage.camPos.toArray());

  const input: RitualInput = {
    handsActive: 0,
    open: false, fist: false, point: false, pinch: false, seal: false,
    pinchStarted: false,
    circleProgress: 0, circleCompleted: false,
    openProgress: 0, fistProgress: 0, sealProgress: 0,
    pointDirX: 0,
    palmNdcX: null, palmNdcY: null,
  };
  let prevPinchAny = false;
  let silentCircle = 0;

  // 主循环状态。声明必须在启动 rAF 之前——frame() 是提升的函数声明，
  // 但它读到的这些 let 不是，先跑起来会撞上暂时性死区。
  let last = performance.now();
  let fpsAccum = 0;
  let fpsCount = 0;
  let fpsShown = 60;
  let lastPulse = 0;
  let skeletonMaster = 0;

  // ── 尺寸 ────────────────────────────────────────────────
  function resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    stage.setSize(w, h);
    skeleton.resize(w, h, Math.min(window.devicePixelRatio, 2));
    projection.resize(w, h, cameraReady ? camera.aspect : 16 / 9);
  }
  window.addEventListener('resize', resize);
  resize();

  onTierChange(() => {
    stage.applyQuality();
    resize();
  });

  // ── 首次交互解锁音频（浏览器自动播放策略）────────────────
  const unlockAudio = () => {
    void audio.unlock();
    window.removeEventListener('pointerdown', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
  };
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);

  ui.muteBtn.addEventListener('click', () => {
    audio.setMuted(!audio.muted);
    ui.muteBtn.classList.toggle('off', audio.muted);
  });

  // ── 屏幕坐标 → 世界坐标 ─────────────────────────────────
  /** NDC 射线打到 y = planeY 的水平面上 */
  function ndcToPlane(ndcX: number, ndcY: number, planeY: number, out: THREE.Vector3): boolean {
    rayOrigin.setFromMatrixPosition(stage.camera.matrixWorld);
    rayDir.set(ndcX, ndcY, 0.5).unproject(stage.camera).sub(rayOrigin).normalize();
    if (Math.abs(rayDir.y) < 1e-5) return false;
    const t = (planeY - rayOrigin.y) / rayDir.y;
    if (t < 0) return false;
    out.copy(rayDir).multiplyScalar(t).add(rayOrigin);
    return true;
  }

  // ── 仪式钩子 ────────────────────────────────────────────
  const ritual = new Ritual({
    onStageEnter(index) {
      const stageDef = RITE.stages[index];
      ui.guide.textContent = COPY.guide[stageDef.id] ?? '';
      ui.guide.classList.add('on');
      ui.guide.classList.remove('warn');
      ui.stageMark.textContent = stageLabel(index);
      ui.stageMark.classList.add('on');
      audio.boneFriction(0.7);
    },
    onStageComplete(index) {
      audio.stageUp(index);
    },
    onBacklash(count) {
      ui.guide.textContent = COPY.guide.BACKLASH;
      ui.guide.classList.add('warn');
      audio.startBacklash();
      bus.emit('backlash', { count });
    },
    onExtinguish() {
      audio.stopBacklash();
      audio.extinguish();
      ui.bloodWord.classList.add('on');
      ui.guide.classList.remove('on');
      ui.stageMark.classList.remove('on');
      formation.extinguish();
      window.setTimeout(() => ui.bloodWord.classList.remove('on'), RITE.extinguishHoldMs - 400);
    },
    onRuneLock(count) {
      // 捏合点打到符文环所在的高度，取最近的一枚
      if (input.palmNdcX === null || input.palmNdcY === null) return false;
      if (!ndcToPlane(input.palmNdcX, input.palmNdcY, FORMATION.height.rune[1], tmpV)) return false;
      const ok = formation.lockNearestRune(tmpV, tmpV2);
      if (ok) {
        audio.runeLock(count - 1);
        formation.shockwave(tmpV2, 0.18);
      }
      return ok;
    },
    onAwakenBeat(beat) {
      bus.emit('awaken:beat', { beat, t: ritual.awakenTime });
      switch (beat) {
        case 'flash':
          ui.guide.classList.remove('on');
          ui.stageMark.classList.remove('on');
          ui.monitorWrap.classList.remove('on');
          break;
        case 'ignite':
          audio.boneFriction(1.4);
          break;
        case 'burst':
          formation.shatter(tmpV.set(0, FORMATION.height.core, 0));
          formation.setLayersVisible(false);
          audio.burst();
          break;
        case 'riftAppear':
          formation.rift.show(true);
          break;
        case 'settle':
          formation.setLayersVisible(true);
          formation.gatherRemnant();
          ui.beastName.textContent = beast.def.name;
          ui.beastName.classList.add('on');
          ui.omen.textContent = memento.pickOmen();
          ui.omen.classList.add('on');
          ui.guide.textContent = COPY.guide.RESONANCE;
          ui.guide.classList.add('on');
          captureRequested = true;
          window.setTimeout(() => {
            ui.omen.classList.remove('on');
            ui.memento.classList.add('on');
          }, 3600);
          break;
      }
    },
    onManifest() {
      beast.group.visible = true;
      bus.emit('manifest', { name: beast.def.name });
    },
    onRoar() {
      beast.roar();
      audio.roar();
      formation.shockwave(beast.headPosition, 1);
    },
    onPreloadBeast() {
      void ensureBeast();
    },
  });

  async function ensureBeast(): Promise<void> {
    if (beastLoading || beast.loaded) return;
    beastLoading = true;
    ui.loading.classList.add('on');
    await beast.load((f) => {
      ui.loadingFill.style.width = `${Math.round(f * 100)}%`;
    });
    ui.loading.classList.remove('on');
    beast.dissolve = 0;
    beast.group.visible = false;
  }

  // ── 反噬的 UI 层 ────────────────────────────────────────
  bus.on('state:enter', ({ to, from }) => {
    if (from === 'BACKLASH') audio.stopBacklash();
    if (to === 'DORMANT') {
      ui.guide.textContent = COPY.guide.DORMANT;
      ui.guide.classList.add('on');
      ui.guide.classList.remove('warn');
      ui.stageMark.classList.remove('on');
    }
    if (to === 'CALIBRATING') {
      ui.guide.textContent = COPY.guide.CALIBRATING;
      ui.guide.classList.add('on');
      ui.guide.classList.remove('warn');
    }
  });

  ui.silentRetry.addEventListener('click', () => {
    void retryCamera();
  });

  ui.sealBtn.addEventListener('click', () => {
    if (memento.ready) memento.download();
    else captureRequested = true;
    ui.sealBtn.textContent = COPY.mementoSaved;
    window.setTimeout(() => (ui.sealBtn.textContent = COPY.mementoBtn), 1600);
  });

  // ── 开场立刻起演 ────────────────────────────────────────
  //
  // 顺序在这里是有讲究的：开场动画必须先跑，模型、WASM、追踪器模型
  // 全部在它背后并行下载。反过来先 await 资源再演开场，用户会先盯着
  // 几秒纯黑——而那几秒恰恰是首屏印象最贵的部分。
  const intro = new Intro(ui);
  ritual.fsm.go('INTRO');
  const introDone = intro.run();

  const assetsReady = Promise.allSettled([loadModel(BEAST.altar), loadModel(BEAST.candle)]);
  const trackerReady = tracker.init().catch(() => undefined);

  // 渲染循环也立刻开始：阵法在没有祭坛的时候一样转得起来，
  // 等模型到了再挂进去，用户看到的是"东西陆续显形"而不是"卡住"。
  requestAnimationFrame(frame);

  const [altarGltf, candleGltf] = await assetsReady;
  if (altarGltf.status === 'fulfilled') {
    // 祭坛台面抬到 y≈0.55，正好托住阵法各层
    formation.attachAltar(normalizeModel(altarGltf.value, FORMATION.altarHeight, 0, 1).root);
  }
  formation.attachFloaters(
    candleGltf.status === 'fulfilled' ? normalizeModel(candleGltf.value, 0.72, 0, 1).root : null,
  );

  // 首帧探针决定画质档：实测比 UA 嗅探准得多
  stage.camera.updateMatrixWorld(true);
  setTier(pickTierFromProbe(stage.probe(3)));

  // ── 开场结束 → 权限 ─────────────────────────────────────
  await introDone;
  ui.title.classList.add('on');
  ui.controls.classList.add('on');
  ritual.fsm.go('PERMISSION');
  intro.setWaiting(COPY.permissionAsk);

  const cam = await camera.start(VISION.video.width, VISION.video.height);
  await trackerReady;

  if (cam.ok && tracker.ready) {
    cameraReady = true;
    projection.resize(window.innerWidth, window.innerHeight, camera.aspect);
    ui.monitorWrap.classList.add('on');
  } else {
    silentMode = true;
    bus.emit('silent', {});
    ui.silentNote.classList.add('on');
    showGate(
      ui.gate,
      COPY.silent,
      cam.reason === 'denied' ? COPY.permissionDenied : COPY.privacy,
      'NO HAND · THE RITE PROCEEDS',
      {
        label: COPY.retryCamera,
        onClick: () => {
          void retryCamera();
        },
      },
    );
    // 闸门页只停留片刻，之后让位给自动演示
    window.setTimeout(() => hideGate(ui.gate), 3400);
  }

  intro.dismiss();
  ritual.fsm.go('DORMANT');
  // 静默模式下方的引导语留给"法阵自己在做什么"，
  // "无手可引"那句常驻在画面上方，两者不重复
  ui.guide.textContent = COPY.guide.DORMANT;
  if (!silentMode) ui.guide.classList.add('on');

  async function retryCamera(): Promise<void> {
    const again = await camera.start(VISION.video.width, VISION.video.height);
    if (!again.ok) return;
    if (!tracker.ready) await tracker.init().catch(() => undefined);
    if (!tracker.ready) return;
    cameraReady = true;
    silentMode = false;
    projection.resize(window.innerWidth, window.innerHeight, camera.aspect);
    ui.monitorWrap.classList.add('on');
    ui.silentNote.classList.remove('on');
    ui.guide.textContent = COPY.guide.DORMANT;
    ui.guide.classList.add('on');
    hideGate(ui.gate);
    ritual.reset();
  }

  // ── 主循环 ──────────────────────────────────────────────
  function frame(now: number): void {
    requestAnimationFrame(frame);
    // 上限 50ms：切回标签页时的巨大 dt 会让所有阻尼一步跳到位
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    fpsAccum += dt;
    fpsCount++;
    if (fpsAccum >= 0.5) {
      fpsShown = fpsCount / fpsAccum;
      fpsAccum = 0;
      fpsCount = 0;
    }

    // ── 输入 ──────────────────────────────────────────────
    if (cameraReady && camera.ready) {
      const fresh = tracker.detect(camera.video, camera.aspect, now);
      tracker.expire(now);
      if (fresh) gestures.update(tracker.hands);
      readGestures();
    } else if (silentMode) {
      const active = ritual.stageIndex === 2;
      silentCircle = silent.circleAdvance(dt, silentCircle, active);
      Object.assign(input, silent.update(dt, ritual.stageIndex, silentCircle, ritual.fsm.is('RESONANCE')));
    }

    // ── 状态机 ────────────────────────────────────────────
    const out = ritual.update(dt, input);
    ritual.advanceShock(dt);

    // ── 场景 ──────────────────────────────────────────────
    formation.update(
      dt,
      {
        energy: out.energy01,
        dormant: out.dormant,
        backlash: out.backlash,
        expand: out.expand,
        collapse: out.collapse,
        pointBias: out.pointBias,
        spinScale: out.spinScale,
        opacity: out.formationOpacity,
        remnant: out.remnant,
      },
      stage.renderer.getPixelRatio(),
    );
    formation.syncSigils(out.energy01);
    formation.setGroundBlood(out.backlash * 0.8);
    formation.rift.open = out.riftOpen;
    formation.rift.faceCamera(stage.camera);

    updateBeast(dt, out.energy01);
    updatePalmLight(dt);
    updateCamera(dt, out.shake);
    updatePost(out);

    skeletonMaster = damp(skeletonMaster, out.skeletonAlpha, 0.14, dt);
    skeleton.update(tracker.hands, gestures, dt, cameraReady ? skeletonMaster : 0);

    // ── 音频 ──────────────────────────────────────────────
    audio.setAmbience(out.energy01, out.dormant);
    const pulse = formation.pulse;
    if (pulse < lastPulse) audio.heartbeat(out.energy01 * (1 - out.dormant * 0.7));
    lastPulse = pulse;

    // ── 渲染 ──────────────────────────────────────────────
    stage.render(dt);

    // 抓帧必须紧跟 render，让出事件循环之后绘制缓冲就没了
    if (captureRequested) {
      captureRequested = false;
      memento.capture(ui.sceneCanvas, beast.def.name);
    }

    // ── HUD ───────────────────────────────────────────────
    monitor.draw(cameraReady ? camera.video : null, tracker.hands);
    ui.monitorStatus.textContent = Monitor.statusText(tracker.activeCount);
    ui.monitorStatus.classList.toggle('lost', tracker.activeCount === 0);
    ui.fpsBar.style.width = `${clamp((fpsShown / 60) * 100, 0, 100)}%`;
    ui.confBar.style.width = `${clamp(tracker.confidence * 100, 0, 100)}%`;
    ui.backlashVeil.style.opacity = `${out.backlash * 0.9}`;
  }

  /** 把手势引擎的状态摊平成状态机要的那份快照 */
  function readGestures(): void {
    const hands = tracker.hands;
    input.handsActive = tracker.activeCount;
    input.open = gestures.any('OPEN');
    input.fist = gestures.any('FIST');
    input.point = gestures.any('POINT');
    input.pinch = gestures.any('PINCH');
    input.seal = gestures.seal;
    input.pinchStarted = input.pinch && !prevPinchAny;
    prevPinchAny = input.pinch;
    input.circleProgress = gestures.circleProgress;
    input.circleCompleted = gestures.circleCompleted;
    input.openProgress = gestures.progressOf('OPEN');
    input.fistProgress = gestures.progressOf('FIST');
    input.sealProgress = gestures.progressOf('SEAL');

    // 指向方向：食指从指根到指尖的水平分量
    const ph = gestures.pointingHand(hands);
    if (ph) {
      input.pointDirX = clamp((ph.m[LM.INDEX_TIP * 3] - ph.m[LM.INDEX_MCP * 3]) * 6, -1, 1);
    } else {
      input.pointDirX = 0;
    }

    // 掌心：优先取正在做手势的那只手，否则取第一只
    let hand = hands[0].active ? hands[0] : hands[1].active ? hands[1] : null;
    if (input.pinch) {
      for (let i = 0; i < 2; i++) if (hands[i].active && gestures.perHand[i].pinch.active) hand = hands[i];
    }
    if (hand) {
      // palm 存在度量空间（x 已乘 aspect），换回归一化再转 NDC
      const nx = hand.palm[0] / projection.videoAspect;
      input.palmNdcX = projection.ndcX(nx);
      input.palmNdcY = projection.ndcY(hand.palm[1]);
    } else {
      input.palmNdcX = null;
      input.palmNdcY = null;
    }
  }

  /** 跟随掌心的暗红光。它投在祭坛石面上的移动阴影是全场说服力最高的细节。 */
  function updatePalmLight(dt: number): void {
    const has = input.palmNdcX !== null && input.palmNdcY !== null;
    const target = has ? 5.2 : 0;
    stage.palmLight.intensity = damp(stage.palmLight.intensity, target, 0.24, dt);
    if (!has) return;
    // 手的横向 → 光的横向；手的纵向 → 光的前后。
    // 映射到光源自己的高度上，影子才会横着扫过台面而不是原地缩放。
    const x = input.palmNdcX! * 4.6;
    const z = 1.4 - input.palmNdcY! * 3.4;
    stage.palmLight.position.set(
      damp(stage.palmLight.position.x, x, 0.1, dt),
      4.3,
      damp(stage.palmLight.position.z, z, 0.1, dt),
    );
    stage.palmLight.target.position.set(x * 0.45, 0.2, z * 0.45);
    stage.palmLight.target.updateMatrixWorld();
  }

  function updateCamera(dt: number, shake: number): void {
    stage.camPos.copy(baseCamPos);
    if (ritual.fsm.is('MANIFEST', 'RESONANCE')) {
      // 神兽出场时相机后撤并抬高视点，把它整个收进画面
      stage.camPos.z = baseCamPos.z + 1.9;
      stage.camPos.y = baseCamPos.y + 0.45;
      stage.camTarget.set(0, 2.25, 0);
    } else {
      stage.camTarget.set(0, 1.5, 0);
    }
    if (shake > 0.001) {
      const t = performance.now() * 0.001;
      stage.camPos.x += noise3.noise(t * 27, 0, 0) * shake * 0.16;
      stage.camPos.y += noise3.noise(0, t * 31, 0) * shake * 0.13;
      stage.camPos.z += noise3.noise(0, 0, t * 23) * shake * 0.09;
      // 高频抖动叠一层随机，纯噪声的震颤太"顺滑"，不像爆炸
      stage.camPos.x += shakeRng.jitter(shake * 0.035);
      stage.camPos.y += shakeRng.jitter(shake * 0.03);
    }
    stage.updateCamera(dt);
  }

  function updatePost(out: ReturnType<Ritual['update']>): void {
    const u = stage.post.grade.uniforms;
    u.uWhiteOut.value = out.whiteOut;
    u.uFlash.value = out.flash;
    u.uRadialBlur.value = out.radialBlur;
    u.uBacklash.value = out.backlash;
    u.uShock.value = out.shock;
    u.uShockRadius.value = out.shockRadius;
    u.uRiftOpen.value = out.riftOpen * 0.85;
    u.uRiftX.value = formation.rift.screenX(stage.camera, tmpV);
    // 炸裂那一拍 bloom 短暂放开，其余时间守住阈值不许过曝
    stage.post.bloom.strength = 0.9 + out.whiteOut * 1.4 + out.energy01 * 0.18;
  }

  /** 共鸣态的自由交互 */
  function updateBeast(dt: number, energy: number): void {
    beast.dissolve = ritual.dissolve;
    if (!ritual.fsm.is('RESONANCE')) {
      beast.setEyes(ritual.eyeGlow, ritual.eyeHue);
      beast.update(dt, energy);
      return;
    }

    // 静息：30 秒无手势后缓缓闭眼
    const idle = beast.idleSeconds;
    const restT = clamp01((idle - RITE.restAfterIdleMs / 1000) / 3);
    let glow = 1 - restT * 0.88;
    let hue = 1;

    if (input.open && input.palmNdcX !== null) {
      beast.lookAt(input.palmNdcX, input.palmNdcY!);
    }
    if (input.fist) {
      beast.setClawRaise(1);
      glow = 1;
    } else {
      beast.setClawRaise(0);
    }
    if (input.pinch && input.palmNdcX !== null) {
      if (ndcToPlane(input.palmNdcX, input.palmNdcY!, BEAST.hoverY, tmpV)) {
        beast.dragTo(clamp(tmpV.x, -3.4, 3.4), BEAST.hoverY + input.palmNdcY! * 1.1, clamp(tmpV.z, -2.4, 2.4));
      }
    } else if (!input.fist) {
      beast.releaseDrag();
    }
    if (input.seal && !beast.roaring) {
      ritual.triggerRoar();
      hue = 1;
      glow = 1;
    }

    beast.setEyes(glow, hue);
    ritual.setResonanceEyes(glow, hue);
    beast.update(dt, energy);
  }

  // 觉醒开始前把神兽准备好；万一用户手速极快，这里兜住
  bus.on('state:enter', ({ to }) => {
    if (to === 'BREAK') void ensureBeast();
  });
}
