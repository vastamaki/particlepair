import { WGSL as P } from "../../params";
import { COUNTS } from "../counts";
import BALL from "./ball.wgsl";
import COMMON from "./common.wgsl";
import CORNERS from "./corners.wgsl";

export default /* wgsl */ `${COMMON}${CORNERS}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> grid: array<u32>;
@group(0) @binding(2) var fieldTex: texture_2d<f32>;
@group(0) @binding(3) var fieldSampler: sampler;
${BALL}@fragment fn scene(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let q = (at.xy - ${P.centre}) / ${P.radius};
  let rs = length(q);
  var sky = ${P.background};
  sky += ${P.skyGlow} * ${P.colour} * 0.006 * exp(-rs * rs * 0.6);
  sky += ${P.skyGlow} * ${P.colour} * 0.004 * exp(-pow(length(q - vec2f(1.4 * sin(${P.time} * 0.03), -0.8)), 2.0) * 0.5);
  let c = q / ${P.breath};
  let r = length(c);
  let turned = vec2f(${P.spinCos} * c.x + ${P.spinSin} * c.y, ${P.spinCos} * c.y - ${P.spinSin} * c.x);
  let t = textureSampleLevel(fieldTex, fieldSampler, turned / ${P.fieldSpan}, 0.0).rg;
  if (r < 1.0) { sky += ${P.colour} * ballLight(r) * mix(t.r, t.g, ${P.melt}) * 0.62 * 1.082 * ${P.ballGlow}; }
  let o = (u32(at.y) * u32(${P.width}) + u32(at.x)) * 3u;
  return vec4f(sky + vec3f(f32(grid[o]), f32(grid[o + 1u]), f32(grid[o + 2u])) / ${COUNTS}.0, 1.0);
}`;
