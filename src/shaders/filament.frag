// 能量丝线的流动着色。
//
// 视觉意图：一束沿管长跑动的亮段，跑到尽头被核心吸进去。
// 亮段之间必须留出足够长的暗区，否则整根管子会糊成一条均匀的亮线——
// 有间隙才看得出"在流"。丝线本体是暗红，只有流过的那一段带金。

#pragma use "noise.glsl"
#pragma use "palette.glsl"

uniform float uSpeed;
uniform float uSeed;

varying vec2 vUv;
varying float vFres;

void main() {
  // uv.x 沿管长（0 = 外端，1 = 核心端）
  float s = vUv.x;

  // 三束不同速度的流光叠加，避免节拍太规整
  float flow = 0.0;
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float phase = fract(s * (1.0 + k * 0.35) - uTime * uSpeed * (1.0 + k * 0.42) + uSeed + k * 0.37);
    // 窄头长尾：头部亮、尾部拖长，读起来有方向
    flow += pow(1.0 - phase, 9.0 - k * 2.0) * (0.5 - k * 0.12);
  }

  // 靠近核心的一端整体更亮，形成"被吸进去"的梯度
  float toCore = pow(s, 2.2);

  // 沿管长的粗细不均：让管子看起来是有机的
  float grain = 0.65 + 0.35 * snoise(vec3(s * 22.0, uSeed * 5.0, uTime * 0.4));

  // 本体必须暗到接近不可见，只留下流过的那一段发光。
  // 本体一亮，整根管子就读成一条褐色的绳子而不是能量。
  float body = (0.04 + toCore * 0.16) * grain;
  float energy = (body + flow * 1.5) * (0.35 + uEnergy * 1.1);

  vec3 col = uBlood * (body * 2.0 + toCore * 0.18);
  col += uGold * flow * 1.6 * (0.4 + uEnergy);
  col += uBone * vFres * 0.18;
  col = applyState(col, 0.9);

  float alpha = clamp(energy * 1.3 + vFres * 0.25, 0.0, 1.0) * uOpacity;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
