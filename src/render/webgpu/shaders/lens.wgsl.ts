import { WGSL as P } from "../../params";
import COMMON from "./common.wgsl";
import CORNERS from "./corners.wgsl";

export default /* wgsl */ `${COMMON}${CORNERS}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var sceneTex: texture_2d<f32>;
@group(0) @binding(2) var bloomTex: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;
fn hash(p0: vec2f) -> f32 {
  var p = fract(p0 * vec2f(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}
@fragment fn lens(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let uv = at.xy / ${P.size};
  var light = textureSampleLevel(sceneTex, smp, uv, 0.0).rgb;
  var b = textureSampleLevel(bloomTex, smp, uv, 0.0).rgb;
  b = mix(b, luma(b) * ${P.tint}, 0.3);
  light += b * ${P.bloom} * 0.5;
  let x = max(light, vec3f(0.0)) * ${P.exposure};
  let c = x / max(1.0, max(x.r, max(x.g, x.b)));
  var display = mix(c * 12.92, 1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, step(vec3f(0.0031308), c));
  let v = (uv - 0.5) * vec2f(${P.width} / ${P.height}, 1.0);
  display *= 1.0 - ${P.vignette} * smoothstep(0.35, 1.05, length(v));
  let g = at.xy;
  display += (hash(g + fract(${P.time} * 7.31) * 113.0) - 0.5) * ${P.grain};
  display += (hash(g * 1.37 + 17.0) + hash(g.yx * 0.91 + 51.0) - 1.0) / 255.0;
  return vec4f(clamp(display, vec3f(0.0), vec3f(1.0)), 1.0);
}`;
