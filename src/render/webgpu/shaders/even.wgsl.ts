import { EVEN_BLUR, EVEN_REACH, EVEN_RINGS, EVEN_SIDE } from "../../even";
import { WGSL as P } from "../../params";
import BALL from "./ball.wgsl";
import COMMON from "./common.wgsl";
import CORNERS from "./corners.wgsl";

const REACH = EVEN_REACH.toFixed(3);

// drawn light in rgb, meant light in a
export const GATHER = /* wgsl */ `${COMMON}${CORNERS}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var sceneTex: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var fieldTex: texture_2d<f32>;
@group(0) @binding(4) var fieldSampler: sampler;
${BALL}
@fragment fn gather(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let step = 2.0 * ${REACH} / ${EVEN_SIDE}.0;
  let q = at.xy * step - ${REACH};
  var shown = vec3f(0.0);
  for (var j = -2; j <= 2; j++) { for (var i = -2; i <= 2; i++) {
    let uv = (${P.centre} + (q + vec2f(f32(i), f32(j)) * 0.2 * step) * ${P.radius}) / ${P.size};
    let x = textureSampleLevel(sceneTex, smp, uv, 0.0).rgb * ${P.exposure};
    shown += x / max(1.0, max(x.r, max(x.g, x.b)));
  } }
  let c = q / ${P.breath};
  let turned = vec2f(${P.spinCos} * c.x + ${P.spinSin} * c.y, ${P.spinCos} * c.y - ${P.spinSin} * c.x);
  let t = textureSampleLevel(fieldTex, fieldSampler, turned / ${P.fieldSpan}, 0.0).rg;
  return vec4f(shown / 25.0, ballLight(length(c)) * mix(t.r, t.g, ${P.melt}));
}`;

export const BLUR = /* wgsl */ `${CORNERS}
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
fn blur(at: vec2f, along: vec2i) -> vec4f {
  var sum = vec4f(0.0);
  var all = 0.0;
  for (var i = -5; i <= 5; i++) {
    let w = exp(-0.5 * f32(i * i) / ${(EVEN_BLUR ** 2).toFixed(4)});
    sum += w * textureLoad(src, clamp(vec2i(at) + i * along, vec2i(0), vec2i(${EVEN_SIDE - 1})), 0);
    all += w;
  }
  return sum / all;
}
@fragment fn across(@builtin(position) at: vec4f) -> @location(0) vec4f { return blur(at.xy, vec2i(1, 0)); }
@fragment fn downward(@builtin(position) at: vec4f) -> @location(0) vec4f { return blur(at.xy, vec2i(0, 1)); }
// mean around the middle at each radius
@fragment fn ring(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let r = at.x / ${EVEN_RINGS}.0;
  var sum = vec4f(0.0);
  for (var k = 0; k < 96; k++) {
    let a = f32(k) * 6.283185307 / 96.0;
    sum += textureSampleLevel(src, smp, 0.5 + 0.5 * r * vec2f(cos(a), sin(a)), 0.0);
  }
  return sum / 96.0;
}`;
