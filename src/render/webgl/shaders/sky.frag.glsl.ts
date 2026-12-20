import { GLSL as P } from "../../params";
import COMMON from "./common.glsl";

export default /* glsl */ `${COMMON}
out vec4 outColor;
void main() {
  vec2 px = vec2(gl_FragCoord.x, ${P.height} - gl_FragCoord.y);
  vec2 q = (px - ${P.centre}) / ${P.radius};
  float rs = length(q);
  vec3 sky = ${P.background};
  sky += ${P.skyGlow} * ${P.colour} * 0.006 * exp(-rs * rs * 0.6);
  sky += ${P.skyGlow} * ${P.colour} * 0.004 * exp(-pow(length(q - vec2(1.4 * sin(${P.time} * 0.03), -0.8)), 2.0) * 0.5);
  vec2 c = q / ${P.breath};
  float r = length(c);
  if (r < 1.0) sky += ${P.colour} * ballLight(r) * field(c) * 0.62 * 1.082 * ${P.ballGlow};
  outColor = vec4(sky, 1.0);
}`;
