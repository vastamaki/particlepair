import { EVEN_BLUR, EVEN_REACH, EVEN_RINGS, EVEN_SIDE } from "../../even";
import { GLSL as P } from "../../params";
import COMMON from "./common.glsl";

const REACH = EVEN_REACH.toFixed(3);

// drawn light in rgb, meant light in a
export const GATHER_FS = /* glsl */ `${COMMON}
uniform sampler2D uScene;
out vec4 outColor;
void main() {
  float step = 2.0 * ${REACH} / ${EVEN_SIDE}.0;
  vec2 q = gl_FragCoord.xy * step - ${REACH};
  vec3 shown = vec3(0.0);
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 uv = (${P.centre} + (q + vec2(i, j) * 0.2 * step) * ${P.radius}) / ${P.size};
    vec3 x = textureLod(uScene, vec2(uv.x, 1.0 - uv.y), 0.0).rgb * ${P.exposure};
    shown += x / max(1.0, max(x.r, max(x.g, x.b)));
  }
  vec2 c = q / ${P.breath};
  outColor = vec4(shown / 25.0, ballLight(length(c)) * field(c));
}`;

export const BLUR_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform ivec2 uAlong;
out vec4 outColor;
void main() {
  vec4 sum = vec4(0.0);
  float all = 0.0;
  for (int i = -5; i <= 5; i++) {
    float w = exp(-0.5 * float(i * i) / ${(EVEN_BLUR ** 2).toFixed(4)});
    sum += w * texelFetch(uSrc, clamp(ivec2(gl_FragCoord.xy) + i * uAlong, ivec2(0), ivec2(${EVEN_SIDE - 1})), 0);
    all += w;
  }
  outColor = sum / all;
}`;

// mean around the middle at each radius
export const RING_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uSrc;
out vec4 outColor;
void main() {
  float r = gl_FragCoord.x / ${EVEN_RINGS}.0;
  vec4 sum = vec4(0.0);
  for (int k = 0; k < 96; k++) {
    float a = float(k) * 6.283185307 / 96.0;
    sum += textureLod(uSrc, 0.5 + 0.5 * r * vec2(cos(a), sin(a)), 0.0);
  }
  outColor = sum / 96.0;
}`;
