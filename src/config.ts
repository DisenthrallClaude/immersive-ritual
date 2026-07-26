/**
 * 全站可调参数集中地。
 *
 * 调参的人不该被迫读实现，所以任何"手感"相关的数字都必须住在这里：
 * 阈值、时长、颜色、速度、粒子量。实现文件里只允许出现从这里读来的值，
 * 或者纯粹的数学常量。
 */

// ─────────────────────────────────────────────────────────────
// 色彩：只有四个色相，全部层次靠明度/饱和度/发光强度拉开。
// 引入第五种色相会立刻把画面从"仪式"拉回"网页"。
// ─────────────────────────────────────────────────────────────
export const COLOR = {
  black: 0x000000,
  blood: 0x8b0000,
  gold: 0xc9a961,
  bone: 0xe8e8e8,
} as const;

export const COLOR_CSS = {
  black: '#000000',
  blood: '#8B0000',
  gold: '#C9A961',
  bone: '#E8E8E8',
} as const;

// ─────────────────────────────────────────────────────────────
// 手部追踪
// ─────────────────────────────────────────────────────────────
export const VISION = {
  video: { width: 1280, height: 720 },
  /** 追踪独立于渲染跑 30fps —— 渲染 60fps 靠插值补齐，见 core/ticker */
  trackHz: 30,
  landmarker: {
    numHands: 2,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  },
  /**
   * One Euro Filter。EMA 在快速挥手时的滞后会直接毁掉手感，
   * 而 One Euro 的截止频率随速度自适应：慢时重滤波去抖，快时放行降延迟。
   */
  oneEuro: { minCutoff: 1.0, beta: 0.007, dCutoff: 1.0 },
  /** 超过这个时长没有手 → 阵法进入休眠 */
  lostGraceMs: 400,
  /** 骨架渐隐时长 */
  skeletonFadeMs: 600,
  /** 手重新出现后判定"稳定"所需时长，用于 DORMANT → CALIBRATING */
  stableForCalibrationMs: 1200,
} as const;

// ─────────────────────────────────────────────────────────────
// 手势判据
//
// 全部以掌骨长度 L = dist(landmark0, landmark9) 归一化，
// 否则手一往后退，所有像素阈值同时失效。
//
// 注意 OPEN 的指尖阈值是"每根手指一个值"而不是统一值：
// 张开手时 腕→中指尖 ≈ 2.2L，而 腕→小指尖 只有 ≈1.65L、
// 腕→拇指尖 只有 ≈1.3L。用一个统一的 1.9L 会导致小指和拇指
// 永远判不出张开。数组顺序 [拇指, 食指, 中指, 无名指, 小指]。
// ─────────────────────────────────────────────────────────────
export const GESTURE = {
  open: {
    tipEnter: [1.15, 1.9, 2.0, 1.85, 1.5],
    tipExit: [1.0, 1.7, 1.8, 1.65, 1.35],
    /** 相邻指根→指尖向量之间的最小平均张角（弧度），防止"并拢的伸直手"误判 */
    spreadEnter: 0.14,
    spreadExit: 0.1,
    holdFrames: 6,
  },
  fist: {
    /** 四指尖到掌心的距离阈值 */
    tipEnter: 0.9,
    tipExit: 1.1,
    /** 拇指内扣：拇指尖到无名指根的距离 */
    thumbEnter: 1.05,
    thumbExit: 1.3,
    holdFrames: 6,
  },
  point: {
    /** 食指 8-6-5 三点夹角下限（度） */
    straightDeg: 160,
    straightExitDeg: 145,
    /** 其余三指指尖到掌心的距离上限 */
    curled: 1.05,
    curledExit: 1.25,
    holdFrames: 8,
  },
  pinch: {
    enter: 0.35,
    exit: 0.45,
    /** 中/无名/小指不能同时蜷起来，否则和握拳无法区分 */
    othersOpen: 1.05,
    holdFrames: 5,
  },
  circle: {
    /** 轨迹窗口帧数（按追踪帧算，30fps → 3 秒） */
    windowFrames: 90,
    /** 累计转角达标线（度） */
    totalDeg: 340,
    /** 半径变异系数上限，超过说明画的是不规则形状而非圆 */
    radiusCv: 0.35,
    /** 方向一致性：同向增量占比下限 */
    directionRatio: 0.82,
    /** 参与判定的最小采样点数 */
    minSamples: 24,
    /** 半径下限（以 L 为单位），太小的抖动不算画圆 */
    minRadius: 0.55,
  },
  seal: {
    enter: 1.2,
    exit: 1.5,
    /** 双掌法线相对夹角下限（度）—— 相对而立才算合印 */
    normalDeg: 140,
    normalExitDeg: 120,
    holdFrames: 12,
  },
} as const;

// ─────────────────────────────────────────────────────────────
// 仪式流程
// ─────────────────────────────────────────────────────────────
export const RITE = {
  /** 每一阶段的要求：手势、需要保持的时长/次数、完成后的能量值 */
  stages: [
    { id: 'RITE_1', name: '展开', gesture: 'OPEN', holdMs: 2000, energy: 25 },
    { id: 'RITE_2', name: '锁印', gesture: 'PINCH', locks: 3, energy: 50 },
    { id: 'RITE_3', name: '绘轮', gesture: 'CIRCLE', energy: 75 },
    { id: 'RITE_4', name: '凝聚', gesture: 'FIST', holdMs: 1500, energy: 90 },
    { id: 'RITE_5', name: '结印', gesture: 'SEAL', holdMs: 1500, energy: 100 },
  ],
  /** 阶段内多久没有维持正确手势就反噬 */
  backlashAfterMs: 2500,
  /** 反噬表现持续时长 */
  backlashMs: 1500,
  /** 反噬时能量回退倍速 */
  backlashDrainRate: 3,
  /** 连续几次反噬 → 熄灭 */
  extinguishAfter: 3,
  /** 熄灭后停留多久重置 */
  extinguishHoldMs: 3000,
  /** 底座上一圈符印的数量 */
  sigilCount: 12,
  /** 共鸣态无手势多久后神兽入静息 */
  restAfterIdleMs: 30000,
} as const;

// ─────────────────────────────────────────────────────────────
// 觉醒序列分镜（秒）。改这里就能重新配速整段高潮。
// ─────────────────────────────────────────────────────────────
export const AWAKEN = {
  flash: 0.0, // 暗红闪烁三帧
  silence: 0.12, // 绝对黑寂
  ignite: 0.4, // 阵法从核心亮起，过曝，震颤
  burst: 0.9, // 炸裂为碎片，径向模糊拉满
  riftAppear: 1.6, // 垂直裂缝出现
  riftOpen: 2.2, // 裂缝撑开
  beastDissolveIn: 2.8, // 神兽溶解显形
  roar: 4.4, // 双眼点亮 + 咆哮 + 冲击波
  settle: 5.2, // 进入共鸣态
  total: 5.2,
  /** 溶解着色器从"不存在"到"实体"的时长 */
  dissolveDuration: 2.4,
} as const;

// ─────────────────────────────────────────────────────────────
// 开场
// ─────────────────────────────────────────────────────────────
export const INTRO = {
  /** 逐字渗出的字间隔 */
  charStaggerMs: 180,
  lines: ['以骨为引，以手为媒', '重叙之日，神兽觉醒'],
  subtitle: 'REMAINS · THE DAY OF RETELLING',
  /** 两行之间的停顿 */
  lineGapMs: 620,
  /** 副标题浮现时长 */
  subtitleMs: 2200,
  /** 掌印提示出现后到请求摄像头权限之间的停顿 */
  palmHoldMs: 900,
} as const;

// ─────────────────────────────────────────────────────────────
// 3D 阵法
// ─────────────────────────────────────────────────────────────
export const FORMATION = {
  /** 各层半径（世界单位，1 单位 ≈ 祭坛半径的 1/2） */
  radius: { outer: 3.05, rune: [2.35, 1.95, 1.6], trigram: 1.25, core: 0.34 },
  /**
   * 各层离地高度。祭坛归一化后高 1.0，所以所有环都必须在 1.05 以上，
   * 否则会插进台面里——这类"数值上很小、观感上致命"的穿模，
   * 是把参数摊在配置里的主要理由。
   */
  height: { outer: 1.12, rune: [1.34, 1.58, 1.82], trigram: 2.12, core: 1.72, sigils: 0.03 },
  /** 祭坛归一化目标高度 */
  altarHeight: 1.0,
  /** 各层基础角速度 rad/s，正为顺时针（绕 -Y） */
  spin: { outer: 0.02, rune: [-0.055, 0.034, -0.021], trigram: 0.012 },
  /** 卦象层倾角（度） */
  trigramTilt: 23,
  /** 能量核心心跳周期（秒） */
  corePulse: 1.15,
  /** OPEN 时各层间距的放大倍数 */
  expandScale: 1.6,
  /** FIST 时的收拢倍数 */
  collapseScale: 0.55,
  /** 阵法对手势的响应时间常数（秒）—— 越小越跟手，0.06 ≈ 60ms 内到位 */
  responseTau: 0.06,
  /** 休眠态：转速与自发光的衰减比例 */
  dormant: { spin: 0.15, emissive: 0.3 },
  floaters: { scrolls: 5, candles: 6, coins: 7, bones: 9 },
  /** 符文图集：网格数 × 每格像素 */
  runeAtlas: { grid: 8, cell: 128 },
} as const;

// ─────────────────────────────────────────────────────────────
// 神兽
// ─────────────────────────────────────────────────────────────
export interface BeastDef {
  file: string;
  name: string;
  /**
   * 模型自身的朝向：绕 Y 转多少度才能让它的"正脸"对上相机（+Z）。
   * 只用于推断头部位置与安放双眼，**不**用来摆姿态。
   */
  facing: number;
  /**
   * 呈现角度：真正施加到模型上的绕 Y 旋转。
   *
   * 这两个值必须分开。这批模型有一半是"侧面立绘"式的——夫诸的包围盒
   * 只有 0.19 厚，把它的脸转向相机等于让观众看一张纸的侧边。
   * 剪影才是这类模型的全部信息量，所以呈现角一律取 0（也就是
   * 逐个渲染检查时看到的那个最佳角度），朝向另行记录。
   */
  yaw: number;
  /** 相对基准的体量微调 */
  scale: number;
  /** 眼睛在头部包围盒里的横向分离系数 */
  eyeSpread: number;
}

/**
 * facing 是把每只模型都渲染出来逐个看过之后定的，不是猜的：
 * 大部分面向 +Z，飞廉/夫诸/梼杌 面向 +X，文鳐 面向 -X。
 */
export const BEASTS: BeastDef[] = [
  { file: 'baize', name: '白泽', facing: 0, yaw: 0, scale: 1.0, eyeSpread: 0.3 },
  { file: 'feilian', name: '飞廉', facing: -90, yaw: 0, scale: 1.0, eyeSpread: 0.26 },
  { file: 'fuzhu', name: '夫诸', facing: -90, yaw: 0, scale: 1.0, eyeSpread: 0.24 },
  { file: 'jiuweihu', name: '九尾狐', facing: 0, yaw: 0, scale: 0.95, eyeSpread: 0.28 },
  { file: 'qilin', name: '麒麟', facing: 0, yaw: 0, scale: 1.0, eyeSpread: 0.3 },
  { file: 'qingluan', name: '青鸾', facing: 0, yaw: 0, scale: 0.9, eyeSpread: 0.22 },
  { file: 'qiongqi', name: '穷奇', facing: 0, yaw: 0, scale: 1.0, eyeSpread: 0.26 },
  { file: 'taowu', name: '梼杌', facing: -90, yaw: 0, scale: 1.0, eyeSpread: 0.3 },
  { file: 'wenyao', name: '文鳐', facing: 90, yaw: 0, scale: 1.0, eyeSpread: 0.24 },
  { file: 'zhuque', name: '朱雀', facing: 0, yaw: 0, scale: 0.9, eyeSpread: 0.22 },
];

export const BEAST = {
  dir: 'models/opt/',
  fallbackDir: 'models/',
  altar: 'altar',
  candle: 'candle',
  /** 神兽归一化后的目标高度（世界单位） */
  targetHeight: 2.3,
  /** 悬浮于阵法之上的高度 */
  hoverY: 1.95,
  breath: { period: 3.2, amplitude: 0.012, irregularity: 0.22 },
  drift: { amplitude: 0.09, speed: 0.055 },
  roar: { scalePulse: 0.12, inflate: 0.05, duration: 1.1 },
} as const;

// ─────────────────────────────────────────────────────────────
// 后期
// 过曝是廉价感的头号来源，阈值宁高勿低。
// ─────────────────────────────────────────────────────────────
export const POST = {
  bloom: { threshold: 0.72, strength: 0.9, radius: 0.6 },
  /** 色散：画面角落处 RGB 通道的偏移量占屏幕宽度的比例。1080p 下约 2.5px。 */
  dispersion: 0.0022,
  grain: 0.038,
  vignette: { offset: 0.86, darkness: 1.05 },
  /** 景深：聚焦在阵法中心，外环轻微失焦 */
  dof: { focus: 8.4, aperture: 0.0165, maxBlur: 1.0 },
  /** 觉醒炸裂时的径向模糊峰值 */
  radialBlurMax: 0.42,
} as const;

// ─────────────────────────────────────────────────────────────
// 相机：35mm 等效 —— 全画幅 24mm 高，垂直 FOV = 2·atan(24/(2·35))
// ─────────────────────────────────────────────────────────────
export const CAMERA = {
  fov: 37.85,
  near: 0.1,
  far: 200,
  position: [0, 3.3, 8.8] as [number, number, number],
  lookAt: [0, 1.5, 0] as [number, number, number],
} as const;

// ─────────────────────────────────────────────────────────────
// 粒子
// ─────────────────────────────────────────────────────────────
export const PARTICLES = {
  ashes: { high: 5000, medium: 3000, low: 1400 },
  shards: { high: 24000, medium: 12000, low: 5000 },
  dissolve: { high: 6000, medium: 3000, low: 1200 },
} as const;

// ─────────────────────────────────────────────────────────────
// 画质档位。首帧渲染耗时决定初始档位，用户可手动改。
// ─────────────────────────────────────────────────────────────
export type QualityTier = 'high' | 'medium' | 'low';

export const QUALITY = {
  /** 探针渲染耗时(ms)超过这些值就降档 */
  probeThresholds: { toMedium: 11, toLow: 24 },
  pixelRatio: { high: 2, medium: 1.5, low: 1 },
  shadow: { high: 1024, medium: 512, low: 0 },
  dof: { high: true, medium: false, low: false },
  labels: { high: '高', medium: '中', low: '低' } as Record<QualityTier, string>,
} as const;

// ─────────────────────────────────────────────────────────────
// 音频
// ─────────────────────────────────────────────────────────────
export const AUDIO = {
  masterGain: 0.55,
  drone: { freq: 42, lowpass: 220, gain: 0.32 },
  boneFriction: { band: [800, 2400] as [number, number], decay: 0.22, gain: 0.2 },
  runeLock: { partials: [523.25, 784.1, 1174.7], detune: 17, decay: 2.4, gain: 0.16 },
  backlash: { freq: 148, decay: 1.2, gain: 0.2 },
  burst: { decay: 3.4, gain: 0.5 },
  roar: { from: 190, to: 32, decay: 2.1, gain: 0.5 },
} as const;

// ─────────────────────────────────────────────────────────────
// 文案
// ─────────────────────────────────────────────────────────────
export const COPY = {
  title: '重叙日',
  titleEn: 'REMAINS',
  guide: {
    DORMANT: '抬起你的手',
    CALIBRATING: '掌骨已现，静待法启',
    RITE_1: '五指张开，撑开法阵',
    RITE_2: '拇指与食指相捏，锁定三枚符文',
    RITE_3: '以食指画一整圆',
    RITE_4: '握拳凝聚，收束于核心',
    RITE_5: '双手合印，唤其名',
    BACKLASH: '法阵反噬',
    BREAK: '',
    MANIFEST: '',
    RESONANCE: '以掌驭之',
  } as Record<string, string>,
  extinguish: '心不诚，则法不应',
  silent: '无手可引，法自行演',
  privacy: '影像只在本机运算，任何一帧都不会离开你的设备',
  permissionAsk: '请允许摄像头',
  permissionDenied: '未取得影像，法阵将自行演示',
  retryCamera: '重新授权',
  mobile: '请在桌面浏览器体验',
  mobileSub: '手部追踪需要更大的画面与更稳的算力',
  noWebgl: '此法需要 WebGL2',
  noWebglSub: '请更换支持 WebGL2 的浏览器',
  loading: '正在唤起',
  track: { two: '追踪中 · 双手', one: '追踪中 · 单手', lost: '失联' },
  mementoBtn: '取印',
  mementoSaved: '已取',
  /** 觉醒签文，觉醒瞬间随机取一条写进纪念图 */
  omens: [
    '骨在，则名不灭',
    '兽自灰中来，衔旧日之名',
    '你唤的不是它，是你自己',
    '此印一落，前尘尽启',
    '所失者未失，惟改其形',
    '重叙者不问归途',
    '灰烬记得每一次呼吸',
    '它睁眼时，你已在它眼中',
    '法成于手，亦断于手',
    '旧物有魂，待人重述',
    '今日之后，你亦为引',
    '光自裂处生',
  ],
} as const;

/** 需要打进字体子集的固定文案之外的补充字符（数字、标点、界面零碎） */
export const EXTRA_GLYPHS = '0123456789%·—…、。，：；！？「」（）帧率置信度画质高中低音静默重启退出年月日时分秒第枚阶段能量';
