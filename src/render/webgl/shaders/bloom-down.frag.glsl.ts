export default /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel; // of the source
uniform vec2 uSize;  // of the target
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec3 c = texture(uSrc, uv).rgb * 4.0;
  c += texture(uSrc, uv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uSrc, uv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture(uSrc, uv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture(uSrc, uv + uTexel * vec2(1.0, 1.0)).rgb;
  outColor = vec4(c / 8.0, 1.0);
}`;
