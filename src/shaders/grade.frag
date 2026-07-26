// 统一的后期调色/畸变 pass（跟在 UnrealBloom 之后）。
//
// 视觉意图：把"色散 → 景深 → 径向模糊 → 胶片颗粒 → 暗角"合并进
// 同一个 pass。分成五个独立 pass 在数学上等价，但要多写四次全屏纹理，
// 在 1080p 上白扔掉一两毫秒——而这一两毫秒正是 60fps 的余量。
//
// 各效果的克制原则：色散只在画面边缘出现（中心永远干净），颗粒
// 压在 0.06 以下（再高就是噪点滤镜而不是胶片），暗角不超过一档。
// 唯一允许"拉满"的是炸裂瞬间的径向模糊，因为那一拍本来就要过曝失控。

uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uTime;

uniform float uDispersion;
uniform float uGrain;
uniform vec2 uVignette;      // x: offset  y: darkness

uniform float uRadialBlur;   // 0..1，炸裂时拉起
uniform vec2 uRadialOrigin;

uniform float uDofEnabled;
uniform float uFocus;        // 对焦距离（世界单位）
uniform float uAperture;
uniform float uMaxBlur;
uniform float uNear;
uniform float uFar;

uniform float uBacklash;     // 反噬：边缘渗血 + 抖动
uniform float uFlash;        // 全屏闪烁强度
uniform vec3 uFlashColor;
uniform float uWhiteOut;     // 阵法点亮时的过曝

uniform float uShock;        // 冲击波强度
uniform vec2 uShockOrigin;   // NDC 空间
uniform float uShockRadius;

uniform float uRiftOpen;     // 裂缝的屏幕空间折射
uniform float uRiftX;

uniform vec3 uBlood;

varying vec2 vUv;

float linearDepth(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  // 透视深度 → 视空间距离
  float viewZ = (uNear * uFar) / ((uFar - uNear) * d - uFar);
  return -viewZ;
}

vec3 tex(vec2 uv) {
  return texture2D(tDiffuse, uv).rgb;
}

// 景深：按弥散圆半径做一次八向散景。
// 用固定的八向盘而不是随机采样，是为了让散景形状稳定——
// 随机采样在这么低的采样数下会逐帧闪烁。
// 八个方向手写展开，因为 GLSL ES 1.00 不支持数组构造式初始化。
vec3 sceneDof(vec2 uv, float aspectFix) {
  vec3 base = tex(uv);
  if (uDofEnabled < 0.5) return base;
  float dist = linearDepth(uv);
  // 只虚远景：近处失焦会让人觉得画面脏而不是有纵深
  float coc = clamp((dist - uFocus) * uAperture, 0.0, uMaxBlur);
  if (coc < 0.0015) return base;
  vec2 s = coc * vec2(aspectFix, 1.0);
  vec3 sum = base;
  sum += tex(uv + vec2(0.00, 0.85) * s);
  sum += tex(uv + vec2(0.60, 0.60) * s);
  sum += tex(uv + vec2(0.85, 0.00) * s);
  sum += tex(uv + vec2(0.60, -0.60) * s);
  sum += tex(uv + vec2(0.00, -0.85) * s);
  sum += tex(uv + vec2(-0.60, -0.60) * s);
  sum += tex(uv + vec2(-0.85, 0.00) * s);
  sum += tex(uv + vec2(-0.60, 0.60) * s);
  return sum / 9.0;
}

void main() {
  vec2 uv = vUv;
  float aspectFix = uResolution.y / uResolution.x;
  vec2 centered = uv - 0.5;

  // ── 屏幕空间畸变（在采样之前全部叠加到 uv 上）────────────
  // 冲击波：一圈向外推进的环形折射
  if (uShock > 0.001) {
    vec2 sc = (uShockOrigin * 0.5 + 0.5);
    vec2 d = uv - sc;
    d.x /= aspectFix;
    float r = length(d);
    float ring = exp(-pow((r - uShockRadius) * 9.0, 2.0));
    uv += normalize(d + 1e-6) * ring * uShock * 0.045 * vec2(aspectFix, 1.0);
  }

  // 裂缝：靠近裂缝的像素被向两侧撑开
  if (uRiftOpen > 0.001) {
    float dx = uv.x - uRiftX;
    float falloff = exp(-abs(dx) * 26.0);
    uv.x += sign(dx) * falloff * uRiftOpen * 0.02;
    uv.y += sin(uv.y * 60.0 + uTime * 3.0) * falloff * uRiftOpen * 0.004;
  }

  // 反噬：短促的横向撕裂抖动
  if (uBacklash > 0.001) {
    float band = floor(uv.y * 26.0);
    float jitter = (fract(sin(band * 91.7 + floor(uTime * 34.0)) * 43758.5453) - 0.5);
    uv.x += jitter * 0.012 * uBacklash;
  }

  // ── 采样 ────────────────────────────────────────────────
  vec3 col;
  if (uRadialBlur > 0.001) {
    // 炸裂：沿离心方向拖 10 抽。这一拍不做景深，运动本身已经糊掉一切
    vec2 dir = uv - (uRadialOrigin * 0.5 + 0.5);
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 10; i++) {
      float t = float(i) / 9.0;
      sum += tex(uv - dir * t * uRadialBlur * 0.42);
    }
    col = sum / 10.0;
  } else {
    col = sceneDof(uv, aspectFix);
  }

  // ── 色散：只在边缘。中心保持绝对干净 ─────────────────────
  // uDispersion 是"画面角落处的偏移量占屏幕宽度的比例"，
  // 换算成像素大约是 uDispersion × 分辨率宽 × 1.0。给到 0.002 以上
  // 就会在高对比边缘出现明显彩边，那是廉价感的另一个常见来源。
  float edge = dot(centered, centered) * 4.0;
  vec2 off = centered * uDispersion * edge * (1.0 + uRadialBlur * 6.0 + uBacklash * 4.0);
  if (dot(off, off) > 1e-10) {
    col.r = tex(uv + off).r;
    col.b = tex(uv - off).b;
  }

  // ── 过曝与闪烁 ──────────────────────────────────────────
  col = mix(col, vec3(1.0), clamp(uWhiteOut, 0.0, 1.0));
  col += uFlashColor * uFlash;

  // ── 反噬：屏幕边缘渗出的血 ──────────────────────────────
  if (uBacklash > 0.001) {
    float r = length(centered * vec2(1.0 / aspectFix, 1.0));
    // 边缘不规则：用噪声调制半径，血迹才不是一圈均匀的红晕
    float ang = atan(centered.y, centered.x);
    float wob = 0.82 + 0.18 * sin(ang * 7.0 + uTime * 1.7) * sin(ang * 3.0 - uTime * 0.9);
    float seep = smoothstep(0.34 * wob, 0.78 * wob, r);
    col = mix(col, uBlood * 1.25, seep * uBacklash * 0.85);
    col *= 1.0 - seep * uBacklash * 0.25;
  }

  // ── 暗角 ────────────────────────────────────────────────
  float vig = smoothstep(uVignette.x, uVignette.x - 0.62, length(centered) * 1.42);
  col *= mix(1.0, vig, uVignette.y);

  // ── 胶片颗粒 ────────────────────────────────────────────
  // 关键是"纯黑处不加颗粒"。这个作品八成以上的画面是 #000，
  // 如果按真实胶片那样在暗部加重颗粒，整块背景会变成一片噪点，
  // 黑的密度感立刻消失。所以颗粒强度跟着亮度起，黑处趋近于零。
  float n = fract(sin(dot(uv * uResolution + uTime * 60.0, vec2(12.9898, 78.233))) * 43758.5453);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  float grainMask = smoothstep(0.0, 0.16, lum) * (1.2 - lum * 0.55);
  col += (n - 0.5) * uGrain * grainMask;

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
