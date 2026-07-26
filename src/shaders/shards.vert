// 觉醒炸裂时的金色碎片。
//
// 视觉意图：分镜要求碎片"向摄像机方向冲来并擦身而过"。
// 所以它们的速度不是均匀球面，而是被强烈地偏向相机——
// 大部分碎片会从画面两侧掠过去，少数直接穿过镜头。
// 穿过镜头的那几粒是整个爆点的关键：观众会本能地躲。
//
// 全部运动在着色器里解析求解（p = p0 + v·t + ½g·t²），
// 两万多粒不需要 CPU 碰一次。

uniform float uTime;      // 从炸裂开始计时（秒）
uniform float uSize;
uniform float uPixelRatio;
uniform vec3 uOrigin;
uniform float uSpread;

attribute vec3 aDir;      // 单位方向
attribute vec3 aParams;   // x: 速度 y: 尺寸 z: 相位

varying float vAlpha;
varying float vSpin;

void main() {
  float t = max(uTime, 0.0);
  vec3 dir = aDir;

  // 把方向朝 +Z（相机方向）压：z 分量被放大，横向被压缩
  dir.z = dir.z * 0.55 + 0.85;
  dir = normalize(dir);

  float speed = aParams.x * uSpread;
  vec3 p = uOrigin + dir * speed * t;
  // 轻微重力，让碎片在远处开始下坠而不是笔直飞走
  p.y -= 1.35 * t * t;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  float size = uSize * aParams.y * uPixelRatio;
  gl_PointSize = clamp(size / max(-mv.z, 0.08), 0.5, 90.0);

  // 生命周期：先亮起再拉长衰减；掠过相机的那一刻最亮
  float life = clamp(1.0 - t / 2.6, 0.0, 1.0);
  float ignite = smoothstep(0.0, 0.06, t);
  // 越靠近相机越亮，配合大尺寸产生"擦身而过"的冲击
  float near = smoothstep(-14.0, -1.2, mv.z);
  vAlpha = life * life * ignite * (0.35 + near * 0.9);
  // 相机后面的直接丢掉
  if (mv.z > -0.05) vAlpha = 0.0;
  vSpin = aParams.z + t * 6.0;
}
