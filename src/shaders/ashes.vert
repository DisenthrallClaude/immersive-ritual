// 背景常驻的金色碎屑与灰烬。
//
// 视觉意图：纯黑背景是必要的，但完全空的黑会让画面失去空气感。
// 几千粒极暗的碎屑以不同速度缓慢漂浮，就能把"黑"变成"有深度的黑"。
// 用 Points + 自定义着色器而不是 Sprite：Sprite 是每粒一个 Object3D，
// 五千个的场景遍历开销本身就足以吃掉帧预算。
//
// 位置全部在着色器里算：CPU 只上传一次初始参数，之后每帧只改 uTime，
// 主循环里对这套系统的开销恒定为零次分配。

#pragma use "noise.glsl"

uniform float uTime;
uniform float uSize;
uniform float uPixelRatio;
uniform float uSink;      // 休眠时粒子下沉 0..1
uniform float uBlast;     // 冲击波把粒子推开 0..1
uniform vec3 uBlastOrigin;
uniform float uEnergy;

attribute vec3 aSeed;     // 各自的相位/频率/半径
attribute float aScale;

varying float vAlpha;
varying float vHeat;

void main() {
  vec3 p = position;

  // 三维柏林位移：整团碎屑像悬在极缓的气流里
  float t = uTime * 0.045;
  vec3 flow = vec3(
    snoise(p * 0.16 + vec3(t, 0.0, 0.0)),
    snoise(p * 0.16 + vec3(0.0, t * 1.3, 5.0)),
    snoise(p * 0.16 + vec3(9.0, 0.0, t * 0.8))
  );
  p += flow * 1.35;

  // 自身缓慢上浮 + 到顶回绕，让粒子场永远不"用完"
  float rise = mod(p.y + uTime * (0.035 + aSeed.x * 0.06) + aSeed.y * 20.0, 14.0) - 3.0;
  p.y = rise;

  // 休眠：下沉并压扁
  p.y -= uSink * (2.2 + aSeed.z * 1.5);

  // 冲击波：沿离心方向被推开，距离越近推得越狠
  vec3 away = p - uBlastOrigin;
  float d = length(away) + 1e-3;
  float push = uBlast * exp(-d * 0.22) * 9.0;
  p += (away / d) * push;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  // 近大远小；除以 -mv.z 是标准的透视缩放
  float size = uSize * aScale * uPixelRatio * (1.0 + uBlast * 1.6);
  gl_PointSize = clamp(size / max(-mv.z, 0.1), 0.6, 42.0);

  // 远处的更暗，边界处淡出，避免看到粒子在某个平面上突然消失
  float depthFade = smoothstep(-46.0, -6.0, mv.z);
  float edgeFade = 1.0 - smoothstep(8.0, 11.5, abs(p.y - 2.0));
  vAlpha = depthFade * edgeFade * (0.18 + aSeed.z * 0.5) * (0.55 + uEnergy * 0.6);
  vAlpha *= 1.0 - uSink * 0.55;
  // 少量碎屑偏红，绝大多数偏金——比例失衡是刻意的，红点是"警告"不是"装饰"
  vHeat = step(0.93, aSeed.x) + uBlast * 0.5;
}
