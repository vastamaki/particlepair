import { EVEN_FROM, EVEN_MOST, EVEN_REACH, EVEN_TO } from "../../even";
import { GLSL as P } from "../../params";
import COMMON from "./common.glsl";

export default /* glsl */ `${COMMON}
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uEven;
uniform sampler2D uRing;
out vec4 outColor;
float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
void main() {
  vec2 uv = gl_FragCoord.xy / ${P.size};
  vec3 light = textureLod(uScene, uv, 0.0).rgb;
  vec2 at = vec2(gl_FragCoord.x, ${P.height} - gl_FragCoord.y);
  vec2 q = (at - ${P.centre}) / ${P.radius};
  float part = ${P.even} * (1.0 - smoothstep(${EVEN_FROM}, ${EVEN_TO}, length(q) / ${P.breath}));
  if (part > 0.0) {
    vec4 here = textureLod(uEven, 0.5 + 0.5 * q / ${EVEN_REACH}, 0.0);
    vec4 ring = textureLod(uRing, vec2(length(q) / ${EVEN_REACH}, 0.5), 0.0);
    float shown = max(1e-5, here.r + here.g + here.b);
    float meant = here.a * (ring.r + ring.g + ring.b) / max(1e-5, ring.a);
    light *= mix(1.0, clamp(meant / shown, ${1 / EVEN_MOST}, ${EVEN_MOST.toFixed(1)}), part);
  }
  vec3 b = texture(uBloom, uv).rgb;
  b = mix(b, luma(b) * ${P.tint}, 0.3);
  light += b * ${P.bloom} * 0.5;
  // no tonemap since it would flatten a faint code, only overflow is scaled back
  vec3 x = max(light, 0.0) * ${P.exposure};
  vec3 c = x / max(1.0, max(x.r, max(x.g, x.b)));
  vec3 display = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  vec2 v = (uv - 0.5) * vec2(${P.width} / ${P.height}, 1.0);
  display *= 1.0 - ${P.vignette} * smoothstep(0.35, 1.05, length(v));
  display += (hash(at + fract(${P.time} * 7.31) * 113.0) - 0.5) * ${P.grain};
  // dither, stops banding in the glow
  display += (hash(at * 1.37 + 17.0) + hash(at.yx * 0.91 + 51.0) - 1.0) / 255.0;
  outColor = vec4(clamp(display, 0.0, 1.0), 1.0);
}`;
