export default /* glsl */ `#version 300 es
precision highp float;
in vec3 vColor;
out vec4 outColor;
void main() {
  vec2 uv = (gl_PointCoord * 2.0 - 1.0) * 3.0;
  float w = exp(-0.5 * dot(uv, uv));
  if (w < 0.011) discard;
  outColor = vec4(vColor * w, 0.0);
}`;
