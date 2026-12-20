import { LIGHT_AT, GLSL as P, PARAM_VECS } from "../../params";

export default /* glsl */ `#version 300 es
precision highp float;
#define TAU 6.283185307
uniform vec4 uP[${PARAM_VECS}];
uniform sampler2D uField; // one repeat of the code: the old one in red, the new one in green
float field(vec2 ball) {
  vec2 turned = vec2(${P.spinCos} * ball.x + ${P.spinSin} * ball.y, ${P.spinCos} * ball.y - ${P.spinSin} * ball.x);
  vec2 t = textureLod(uField, turned / ${P.fieldSpan}, 0.0).rg;
  return mix(t.r, t.g, ${P.melt});
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float ballLight(float r) {
  if (r >= 1.0) return 0.0;
  float x = r * 96.0 - 0.5;
  int i = int(clamp(floor(x), 0.0, 94.0));
  float f = clamp(x - float(i), 0.0, 1.0);
  return mix(uP[${LIGHT_AT} + i / 4][i % 4], uP[${LIGHT_AT} + (i + 1) / 4][(i + 1) % 4], f);
}
`;
