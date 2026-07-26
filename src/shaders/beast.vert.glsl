// 神兽的顶点位移（注入 MeshStandardMaterial）。
//
// 模型是一具静态网格：没有骨骼、没有动画剪辑。它的"活"必须完全在
// 这里被制造出来，而且不能靠整体缩放糊弄——整体缩放读作"图片在呼吸"，
// 只有沿法线的、按部位加权的位移才读作"胸腔在起伏"。
//
// 三层叠加：
//   呼吸  低频正弦，振幅按部位加权（胸腹最大、头次之、爪尖几乎不动）
//   游动  极低频的三维噪声，让整具身体像悬在气流里缓慢起伏
//   咆哮  沿法线的爆发式膨胀，只在那一拍出现
//
// 周期上刻意叠了一个不整除的次谐波：完全规整的 3.2 秒正弦会被眼睛
// 认出来是循环，加一点不规则之后它就变成"活物的呼吸"。

// ---PARS---
uniform float uTime;
uniform float uBreathAmp;
uniform float uBreathPeriod;
uniform float uBreathIrregular;
uniform float uSwim;
uniform float uRoar;
uniform vec3 uBoundsMin;
uniform vec3 uBoundsSize;

varying vec3 vLocalPos;
varying vec3 vLocalNormal;
varying float vBodyWeight;

// 部位权重：q 是顶点在模型包围盒里的归一化坐标
float partWeight(vec3 q) {
  // 胸腹：高度中段的一个高斯峰
  float torso = exp(-pow((q.y - 0.5) / 0.26, 2.0));
  // 头部：顶端，权重约为胸腹的一半
  float head = smoothstep(0.74, 0.96, q.y) * 0.5;
  // 四肢末端：越靠近底部越不动，否则爪子会像在踩水
  float feet = smoothstep(0.0, 0.16, q.y);
  return (0.22 + torso * 0.78 + head) * feet;
}

// ---BODY---
  vec3 q = (position - uBoundsMin) / max(uBoundsSize, vec3(1e-4));
  float w = partWeight(q);
  vBodyWeight = w;
  vLocalPos = position;
  vLocalNormal = objectNormal;

  vec3 n = normalize(objectNormal);
  float TAU_ = 6.28318530718;

  // 呼吸：主周期 + 一条不整除的次谐波
  float ph = uTime * TAU_ / max(uBreathPeriod, 0.1);
  float breath = sin(ph) * (1.0 - uBreathIrregular)
               + sin(ph * 1.618 + 1.3) * uBreathIrregular * 0.6
               + sin(ph * 0.37 + 2.1) * uBreathIrregular * 0.4;
  transformed += n * breath * uBreathAmp * w;

  // 游动：低频三维噪声，沿法线推，整具身体像被水流托着
  float swim = snoise(position * 0.85 + vec3(0.0, uTime * 0.16, uTime * 0.11));
  transformed += n * swim * uSwim * w;

  // 咆哮：爆发式膨胀，末梢比躯干更夸张，读起来是"炸开"而不是"变胖"
  float roarW = mix(1.35, 0.85, w);
  transformed += n * uRoar * roarW;
