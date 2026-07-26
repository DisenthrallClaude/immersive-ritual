// L4 能量核心的顶点位移。
//
// 视觉意图：核心不能是一个球。它要读作"被压在里面的东西"——
// 表面沿法线做多频噪声起伏，低频给它心跳，高频给它不安。
// 心跳周期与音频的低频同源（uPulse 由主循环喂同一个相位），
// 关掉画面听声音、关掉声音看画面都能对上。

#pragma use "noise.glsl"

uniform float uTime;
uniform float uPulse;    // 心跳相位 0..1
uniform float uEnergy;
uniform float uAmplitude;
uniform float uCollapse; // FIST 时向内压缩

varying vec3 vNormalW;
varying vec3 vViewDir;
varying float vDisp;
varying vec3 vLocal;

void main() {
  vec3 n = normalize(normal);
  float t = uTime * 0.35;

  float low = snoise(position * 1.35 + vec3(0.0, t, 0.0));
  float mid = snoise(position * 3.1 - vec3(t * 1.7, 0.0, t));
  float high = snoise(position * 7.4 + vec3(t * 2.6));

  // 心跳：不是正弦，是"收缩快、回弹慢"的双段，才像心脏而像不像呼吸
  float beat = pow(abs(sin(uPulse * 3.14159265)), 0.35);
  float disp = (low * 0.62 + mid * 0.28 + high * 0.12);
  disp *= uAmplitude * (0.55 + uEnergy * 0.9) * (0.75 + beat * 0.55);
  disp -= uCollapse * 0.22;

  vDisp = disp;
  vLocal = position;

  vec3 p = position + n * disp;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vNormalW = normalize(mat3(modelMatrix) * n);
  vViewDir = normalize(cameraPosition - world.xyz);
  gl_Position = projectionMatrix * viewMatrix * world;
}
