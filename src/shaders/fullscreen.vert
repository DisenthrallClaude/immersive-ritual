// 后期全屏三角/四边形的顶点着色器。
// EffectComposer 的 ShaderPass 用的是一张覆盖屏幕的 quad，
// 这里只把 uv 透出去。
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
