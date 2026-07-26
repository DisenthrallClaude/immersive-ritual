/**
 * 页面骨架与 HUD。
 *
 * 所有质感元素——裂纹遮罩、水墨、颗粒、掌印、符印按钮——都在这里
 * 用 Canvas 现画成 data URL 再注入 CSS 变量。工程里没有一个图片文件，
 * 这不是炫技，是因为这些纹理需要跟随配色和随机种子变化，
 * 打包静态图会立刻失去这份一致性。
 */

import { COPY, INTRO, QUALITY, RITE, type QualityTier } from '../config';
import { bus } from '../core/bus';
import { getTier, setTier } from '../core/quality';
import { crackMaskUrl, grainUrl, inkWashUrl, markSigilUrl, palmSigilUrl } from '../utils/textures';
import { tornDisc, tornRect } from '../utils/torn';

export interface OverlayRefs {
  root: HTMLDivElement;
  sceneCanvas: HTMLCanvasElement;
  intro: HTMLDivElement;
  introLines: HTMLDivElement[];
  introSub: HTMLDivElement;
  introPalm: HTMLDivElement;
  introPrivacy: HTMLDivElement;
  title: HTMLDivElement;
  guide: HTMLDivElement;
  stageMark: HTMLDivElement;
  silentNote: HTMLDivElement;
  silentRetry: HTMLButtonElement;
  monitorWrap: HTMLDivElement;
  monitorFrame: HTMLDivElement;
  monitorStatus: HTMLSpanElement;
  monitorCollapsed: HTMLDivElement;
  fpsBar: HTMLElement;
  confBar: HTMLElement;
  controls: HTMLDivElement;
  muteBtn: HTMLButtonElement;
  qualityBtns: Record<QualityTier, HTMLButtonElement>;
  gate: HTMLDivElement;
  memento: HTMLDivElement;
  sealBtn: HTMLButtonElement;
  omen: HTMLDivElement;
  bloodWord: HTMLDivElement;
  beastName: HTMLDivElement;
  loading: HTMLDivElement;
  loadingFill: HTMLElement;
  backlashVeil: HTMLDivElement;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  parent?: HTMLElement,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (parent) parent.appendChild(node);
  return node;
}

export function buildOverlay(): OverlayRefs {
  // ── 程序化纹理注入 ──────────────────────────────────────
  const root = document.documentElement;
  root.style.setProperty('--crack', `url(${crackMaskUrl(512, 21)})`);
  root.style.setProperty('--ink', `url(${inkWashUrl(512, 9)})`);
  root.style.setProperty('--grain', `url(${grainUrl(128, 17)})`);
  root.style.setProperty('--palm', `url(${palmSigilUrl(320, 41)})`);

  const breath = el('div', 'breath', document.body);
  breath.setAttribute('aria-hidden', 'true');

  const sceneCanvas = el('canvas', '', document.body);
  sceneCanvas.id = 'scene';

  const ui = el('div', '', document.body);
  ui.id = 'ui';

  // ── 开场 ────────────────────────────────────────────────
  const intro = el('div', 'intro', ui);
  const introLines = INTRO.lines.map((text) => {
    const line = el('div', 'intro-line worn', intro);
    for (const ch of text) {
      const span = el('span', 'intro-char', line);
      span.textContent = ch;
    }
    return line;
  });
  const introSub = el('div', 'intro-sub', intro);
  introSub.textContent = INTRO.subtitle;
  const introPalm = el('div', 'intro-palm', intro);
  const introPrivacy = el('div', 'intro-privacy', intro);
  introPrivacy.textContent = COPY.privacy;

  // ── HUD ─────────────────────────────────────────────────
  const hud = el('div', 'hud', ui);

  const title = el('div', 'title misprint worn', hud);
  title.setAttribute('data-text', COPY.title);
  title.textContent = COPY.title;
  const titleEn = el('small', '', title);
  titleEn.textContent = COPY.titleEn;

  const stageMark = el('div', 'stage-mark', hud);
  const guide = el('div', 'guide worn', hud);

  // 静默模式的常驻提示。规格要求这行字出现在画面上方，
  // 并且重新授权的入口必须一直在——闸门页几秒后就让位给演示了，
  // 如果入口跟着消失，用户就再没有回到手势模式的路。
  const silentNote = el('div', 'silent-note worn', hud);
  const silentText = el('span', '', silentNote);
  silentText.textContent = COPY.silent;
  const silentRetry = el('button', '', silentNote);
  silentRetry.textContent = COPY.retryCamera;

  // 监控窗
  const monitorWrap = el('div', 'monitor', hud);
  const monitorFrame = el('div', 'monitor-frame', monitorWrap);
  monitorFrame.style.clipPath = tornRect(1204, 9, 2.6);
  const statusRow = el('div', 'monitor-status', monitorWrap);
  const monitorStatus = el('span', '', statusRow);
  monitorStatus.textContent = COPY.track.lost;
  const toggle = el('button', 'monitor-toggle', statusRow);
  toggle.textContent = '收';
  const bars = el('div', 'monitor-bars', monitorWrap);
  const fpsBarWrap = el('div', 'bar fps', bars);
  const fpsBar = el('i', '', fpsBarWrap);
  const confBarWrap = el('div', 'bar conf', bars);
  const confBar = el('i', '', confBarWrap);

  const monitorCollapsed = el('div', 'monitor-collapsed', hud);
  monitorCollapsed.style.backgroundImage = `url(${markSigilUrl(96, 63)})`;
  toggle.addEventListener('click', () => {
    monitorWrap.style.display = 'none';
    monitorCollapsed.style.display = 'block';
  });
  monitorCollapsed.addEventListener('click', () => {
    monitorWrap.style.display = 'block';
    monitorCollapsed.style.display = 'none';
  });

  // 控制角
  const controls = el('div', 'controls', hud);
  const quality = el('div', 'quality', controls);
  const qualityBtns = {} as Record<QualityTier, HTMLButtonElement>;
  (['high', 'medium', 'low'] as QualityTier[]).forEach((t) => {
    const b = el('button', '', quality);
    b.textContent = QUALITY.labels[t];
    b.addEventListener('click', () => setTier(t));
    qualityBtns[t] = b;
  });
  const muteBtn = el('button', 'sigil-btn', controls);
  muteBtn.style.backgroundImage = `url(${markSigilUrl(96, 91)})`;
  muteBtn.setAttribute('aria-label', '声');

  const syncQuality = () => {
    const cur = getTier();
    for (const t of Object.keys(qualityBtns) as QualityTier[]) {
      qualityBtns[t].classList.toggle('on', t === cur);
    }
  };
  syncQuality();
  bus.on('quality', syncQuality);

  // ── 纪念图 / 签文 / 血字 / 神兽名 ────────────────────────
  const memento = el('div', 'memento', hud);
  const sealBtn = el('button', 'seal-btn', memento);
  sealBtn.textContent = COPY.mementoBtn;
  sealBtn.style.clipPath = tornDisc(818, 24, 7);

  const omen = el('div', 'omen worn', hud);
  const bloodWord = el('div', 'blood-word misprint worn', hud);
  bloodWord.setAttribute('data-text', COPY.extinguish);
  bloodWord.textContent = COPY.extinguish;
  const beastName = el('div', 'beast-name worn', hud);

  const loading = el('div', 'loading', hud);
  const track = el('div', 'track', loading);
  const loadingFill = el('i', '', track);
  const loadingLabel = el('span', '', loading);
  loadingLabel.textContent = COPY.loading;

  // ── 闸门页 ──────────────────────────────────────────────
  const gate = el('div', 'gate', ui);

  const backlashVeil = el('div', 'backlash-veil', document.body);
  const film = el('div', 'film', document.body);
  film.setAttribute('aria-hidden', 'true');

  return {
    root: ui,
    sceneCanvas,
    intro,
    introLines,
    introSub,
    introPalm,
    introPrivacy,
    title,
    guide,
    stageMark,
    silentNote,
    silentRetry,
    monitorWrap,
    monitorFrame,
    monitorStatus,
    monitorCollapsed,
    fpsBar,
    confBar,
    controls,
    muteBtn,
    qualityBtns,
    gate,
    memento,
    sealBtn,
    omen,
    bloodWord,
    beastName,
    loading,
    loadingFill,
    backlashVeil,
  };
}

/** 闸门页内容：权限被拒 / 移动端 / 无 WebGL */
export function showGate(
  gate: HTMLDivElement,
  title: string,
  body: string,
  en: string,
  action?: { label: string; onClick: () => void },
): void {
  gate.innerHTML = '';
  const h = el('h2', 'misprint worn', gate);
  h.setAttribute('data-text', title);
  h.textContent = title;
  const p = el('p', '', gate);
  p.textContent = body;
  const e = el('div', 'en', gate);
  e.textContent = en;
  if (action) {
    const btn = el('button', 'paper-btn', gate);
    btn.textContent = action.label;
    btn.style.clipPath = tornRect(555, 8, 3.2);
    btn.addEventListener('click', action.onClick);
  }
  gate.classList.add('on');
}

export function hideGate(gate: HTMLDivElement): void {
  gate.classList.remove('on');
}

/** 阶段序号：以「第 n 阶 · 共 5」的形式给一个极小的坐标感 */
export function stageLabel(index: number): string {
  if (index < 0) return '';
  return `${index + 1} / ${RITE.stages.length}`;
}
