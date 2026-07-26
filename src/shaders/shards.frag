// 碎片的着色：不是圆点，是有朝向的薄片。
// 圆点会读成"火花"，薄片才读成"阵法被崩碎的实体"。

uniform vec3 uGold;
uniform vec3 uBone;

varying float vAlpha;
varying float vSpin;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  // 按自旋角把点坐标转一下，再各向异性缩放 → 得到一枚旋转的细长薄片
  float s = sin(vSpin), co = cos(vSpin);
  vec2 r = vec2(c.x * co - c.y * s, c.x * s + c.y * co);
  r.y *= 3.4;
  float d = length(r);
  if (d > 0.5) discard;

  float body = smoothstep(0.5, 0.05, d);
  // 沿薄片长轴的高光，像是金属边反光
  float spec = exp(-abs(r.y) * 26.0) * smoothstep(0.5, 0.0, abs(r.x));

  vec3 col = uGold * body + uBone * spec * 0.85;
  float a = (body * 0.9 + spec * 0.6) * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(col * a, a);
}
