// 二维 SDF 库。
//
// 视觉意图：阵法的所有线条都用 SDF 画，不用几何体。
// 原因是这些环会被拉近到几乎贴脸、也会被推远到只剩几像素，
// 几何线条在这两端分别是"锯齿"和"闪烁"；SDF 的宽度是在像素域里
// 定义的，无级缩放都保持一像素半的实心感，边缘发光也能精确控制。

#define PI 3.14159265359
#define TAU 6.28318530718

float sdCircle(vec2 p, float r) { return length(p) - r; }

float sdRing(vec2 p, float r, float w) { return abs(length(p) - r) - w; }

float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

float sdSegment(vec2 p, vec2 a, vec2 b, float w) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - w;
}

// iq 的 n 角星。m ∈ (2, n) 控制尖锐度，越接近 2 越尖。
float sdStar(vec2 p, float r, float n, float m) {
  float an = PI / n;
  float en = PI / m;
  vec2 acs = vec2(cos(an), sin(an));
  vec2 ecs = vec2(cos(en), sin(en));

  float bn = mod(atan(p.x, p.y), 2.0 * an) - an;
  p = length(p) * vec2(cos(bn), abs(sin(bn)));
  p -= r * acs;
  p += ecs * clamp(-dot(p, ecs), 0.0, r * acs.y / ecs.y);
  return length(p) * sign(p.x);
}

// 把 SDF 变成一条抗锯齿的线。fwidth 让线宽在任何缩放下都稳定。
float strokeAA(float d, float halfWidth) {
  float w = fwidth(d) * 1.2 + 1e-5;
  return 1.0 - smoothstep(halfWidth - w, halfWidth + w, abs(d));
}

// 线外的柔光。SDF 的距离本身就是"离线多远"，直接拿来当衰减，
// 比高斯模糊便宜几个数量级。
float glowAA(float d, float radius) {
  return exp(-max(abs(d), 0.0) / max(radius, 1e-4));
}

// 沿角度把圆环切成 n 段并留出断口，用来避免出现完整的数学圆。
float arcMask(float ang, float segments, float gap, float seed) {
  float s = ang / TAU * segments;
  float f = fract(s);
  float idx = floor(s);
  float g = gap * (0.55 + 0.9 * fract(sin(idx * 12.9898 + seed) * 43758.5453));
  return smoothstep(0.0, 0.06, f - g * 0.5) * smoothstep(0.0, 0.06, (1.0 - g * 0.5) - f);
}
