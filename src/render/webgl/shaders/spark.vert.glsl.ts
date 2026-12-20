import { DEPTH, LEAN } from "../../look";
import { GLSL as P } from "../../params";
import COMMON from "./common.glsl";

export default /* glsl */ `${COMMON}
layout(location = 0) in vec4 aR;
layout(location = 1) in vec4 aS;
uniform vec4 uCloud; // spark size, light per spark, shells, -
out vec3 vColor;
void main() {
  vec4 R = aR, S = aS;
  float time = ${P.time};
  // lit for a share of its time, then comes up somewhere else in its shell
  float life = 1.0;
  if (${P.lit} < 0.999) {
    float beat = time * ${P.rate} * (0.75 + 0.5 * S.z) + S.w * 37.0;
    float nth = floor(beat);
    float x = (beat - nth) / ${P.lit};
    if (x >= 1.0) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 0.0; vColor = vec3(0.0); return; }
    life = smoothstep(0.0, 0.3, x) * (1.0 - smoothstep(0.7, 1.0, x)) / (0.7 * ${P.lit});
    R.x = fract(R.x + fract(sin(nth * 12.9898 + S.w * 78.233) * 43758.5453));
    R.y = fract(R.y + fract(sin(nth * 39.3468 + S.w * 11.135) * 24634.6345));
  }
  float twinkle = life * (1.0 + ${P.glitter} * (pow(0.5 + 0.5 * sin(time * ${P.flash} * (0.6 + 0.8 * S.z) + S.w * 90.0), 8.0) - 0.1964));
  // each shell turns as one piece about its own leaning axis, inner ones faster
  float ct = R.x * 2.0 - 1.0, st = sqrt(max(0.0, 1.0 - ct * ct));
  float rho = pow(R.w, 1.0 / 3.0) * (0.4 + 0.58 * S.x);
  float lon = R.y * TAU;
  vec3 B = rho * vec3(st * cos(lon), st * sin(lon), ct);
  float sh = (floor(rho * uCloud.z) + 0.5) / uCloud.z;
  float way = 14.0 * sh;
  vec3 axis = vec3(${LEAN.sin} * cos(way), ${LEAN.sin} * sin(way), ${LEAN.cos});
  float turn = time * ${P.swirl} * 0.1 * (0.5 / (0.22 + sh));
  B = B * cos(turn) + cross(axis, B) * sin(turn) + axis * dot(axis, B) * (1.0 - cos(turn));
  float near = 0.55 + 0.45 * B.z;
  float pick = fract(S.z * 13.0 + S.w * 5.0);
  vec3 c = pick < ${P.firstTo} ? ${P.first} : pick < ${P.secondTo} ? ${P.second} : ${P.third};
  float keep = S.y > ${P.glintFrom} ? ${P.glintBright} : ${P.glintDim};
  float rel = (0.0058 + 0.0034 * R.z) / 0.0075;
  float even = 1.0 / (rel * rel);
  float ph = time * (0.5 + R.z) + S.x * 100.0;
  float wander = (0.006 + 0.01 * R.w) * ${P.wander};
  vec3 p = vec3(B.xy + wander * vec2(sin(ph), cos(ph)), B.z * ${DEPTH.deep}) * ${P.breath};
  p.xy += p.z * ${DEPTH.rock} * vec2(sin(time * 0.43), cos(time * 0.31));
  float k = ${P.distance} / (${P.distance} - p.z);
  // lit by the code where it's seen, whatever its depth
  float f = field(p.xy * k / ${P.breath});
  float size = (0.0058 + 0.0034 * R.z) * uCloud.x * (0.75 + 0.5 * near);
  vec3 col = c * (near * 1.3) * f * keep * twinkle * even * 0.62 * uCloud.y;
  float sigma = size * 0.5 * k * ${P.radius}; // in pixels
  float sc = max(sigma, 0.62);
  // sub-pixel spot: drawn a pixel wide and dimmer, same light
  col *= (sigma * sigma) / (sc * sc);
  vec2 px = ${P.centre} + p.xy * k * ${P.radius};
  gl_Position = vec4(px / ${P.size} * 2.0 - 1.0, 0.0, 1.0);
  gl_Position.y = -gl_Position.y;
  gl_PointSize = 6.0 * sc;
  vColor = col;
}`;
