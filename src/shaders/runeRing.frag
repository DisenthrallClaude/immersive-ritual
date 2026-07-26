// L2 符文环：一圈从程序化图集里取出的篆书感符文。
//
// 视觉意图：符文是仪式里唯一"有信息"的元素，所以它必须比线条更亮、
// 更有质感。每一枚都有自己的磨损度和轻微的角度偏移，避免看出是同一张
// 贴图在旋转复制。被捏合锁定的那一枚会脱离环带的暗淡状态整枚亮起来 ——
// 这是整个交互里反馈最重的一处，必须一眼看到。

#pragma use "sdf.glsl"
#pragma use "noise.glsl"
#pragma use "palette.glsl"

uniform sampler2D uAtlas;
uniform float uGrid;       // 图集网格数
uniform float uCount;      // 本环符文数量
uniform float uSeed;
uniform float uBandWidth;  // 环带宽度（占半径比例）
uniform float uBandRadius; // 环带中心半径（占半径比例）
uniform float uLockIndex;  // 被锁定的符文序号，-1 表示无
uniform float uLockPulse;  // 锁定动画 0..1

varying vec2 vUv;
varying float vWarp;

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float ang = atan(p.y, p.x) + PI;

  float half_ = uBandWidth * 0.5;
  float band = 1.0 - smoothstep(half_ * 0.72, half_, abs(r - uBandRadius));
  if (band <= 0.001) discard;

  // 定位到第几枚符文，以及在这枚符文格子里的局部坐标
  float slot = ang / TAU * uCount;
  float idx = floor(slot);
  float f = fract(slot);

  float rnd = hash21(vec2(idx, uSeed));
  // 每枚符文在格子里的位置和大小都略有出入
  vec2 local;
  local.x = (f - 0.5) * (1.35 + rnd * 0.2) + 0.5 + (rnd - 0.5) * 0.06;
  local.y = (r - uBandRadius) / uBandWidth * (1.3 + rnd * 0.15) + 0.5;
  if (local.x < 0.0 || local.x > 1.0 || local.y < 0.0 || local.y > 1.0) discard;

  // 从图集取一格
  float atlasIdx = mod(idx + floor(uSeed * 13.0), uGrid * uGrid);
  vec2 cell = vec2(mod(atlasIdx, uGrid), floor(atlasIdx / uGrid));
  vec2 auv = (cell + local) / uGrid;
  float ink = texture2D(uAtlas, auv).a;

  // 磨损：噪声啃掉笔画的一部分
  float wear = fbm3(vec3(p * 9.0, uSeed * 2.3), 3) * 0.5 + 0.5;
  ink *= smoothstep(0.16, 0.62, wear);
  ink *= band;

  // 环带自身的两条边线
  float edgeLine = strokeAA(sdRing(p, uBandRadius + half_, 0.0), 0.0028) * arcMask(ang, 23.0, 0.22, uSeed);
  edgeLine += strokeAA(sdRing(p, uBandRadius - half_, 0.0), 0.0022) * arcMask(ang, 19.0, 0.26, uSeed + 2.0);

  float locked = step(0.0, uLockIndex) * (1.0 - step(0.5, abs(idx - uLockIndex)));
  float lockGlow = locked * uLockPulse;

  float heat = 0.42 + uEnergy * 0.25 + lockGlow * 0.35;
  float emissive = ink * (1.5 + uEnergy * 1.1) + edgeLine * 0.7;
  emissive += lockGlow * ink * 3.2;
  // 锁定的那一枚连同它的格子底一起亮，形成一块"被拎出来"的区域
  emissive += lockGlow * band * 0.35;

  vec3 col = applyState(ritualTint(heat), emissive);
  float alpha = clamp(ink * (0.85 + lockGlow) + edgeLine * 0.6 + lockGlow * band * 0.25, 0.0, 1.0) * uOpacity;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
