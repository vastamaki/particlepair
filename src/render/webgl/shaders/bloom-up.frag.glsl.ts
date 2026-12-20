export default /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform vec2 uSize;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec2 t = uTexel * 0.5;
  vec3 c = texture(uSrc, uv + t * vec2(-2.0, 0.0)).rgb + texture(uSrc, uv + t * vec2(2.0, 0.0)).rgb
         + texture(uSrc, uv + t * vec2(0.0, 2.0)).rgb + texture(uSrc, uv + t * vec2(0.0, -2.0)).rgb;
  c += 2.0 * (texture(uSrc, uv + t * vec2(-1.0, 1.0)).rgb + texture(uSrc, uv + t * vec2(1.0, 1.0)).rgb
            + texture(uSrc, uv + t * vec2(-1.0, -1.0)).rgb + texture(uSrc, uv + t * vec2(1.0, -1.0)).rgb);
  outColor = vec4(c / 12.0 * 0.9, 1.0);
}`;
