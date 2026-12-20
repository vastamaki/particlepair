import { DEPTH, LEAN } from "../../look";
import { WGSL as P } from "../../params";
import { COUNTS } from "../counts";
import COMMON from "./common.wgsl";

export default /* wgsl */ `${COMMON}
struct Spark { r: vec4f, s: vec4f }
struct Cloud { c: vec4f, range: vec4u } // spark size, light per spark, shells, - ; first, count, -, -
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<uniform> cloud: Cloud;
@group(0) @binding(2) var<storage, read> sparks: array<Spark>;
@group(0) @binding(3) var<storage, read_write> grid: array<atomic<u32>>;
@group(0) @binding(4) var fieldTex: texture_2d<f32>;
@group(0) @binding(5) var fieldSampler: sampler;
fn field(ball: vec2f) -> f32 {
  let turned = vec2f(${P.spinCos} * ball.x + ${P.spinSin} * ball.y, ${P.spinCos} * ball.y - ${P.spinSin} * ball.x);
  let t = textureSampleLevel(fieldTex, fieldSampler, turned / ${P.fieldSpan}, 0.0).rg;
  return mix(t.r, t.g, ${P.melt});
}
@compute @workgroup_size(256)
fn splat(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= cloud.range.y) { return; }
  let spark = sparks[cloud.range.x + id.x];
  var R = spark.r; let S = spark.s;
  let time = ${P.time};
  var life = 1.0;
  if (${P.lit} < 0.999) {
    let beat = time * ${P.rate} * (0.75 + 0.5 * S.z) + S.w * 37.0;
    let nth = floor(beat);
    let x = (beat - nth) / ${P.lit};
    if (x >= 1.0) { return; }
    life = smoothstep(0.0, 0.3, x) * (1.0 - smoothstep(0.7, 1.0, x)) / (0.7 * ${P.lit});
    R.x = fract(R.x + fract(sin(nth * 12.9898 + S.w * 78.233) * 43758.5453));
    R.y = fract(R.y + fract(sin(nth * 39.3468 + S.w * 11.135) * 24634.6345));
  }
  let twinkle = life * (1.0 + ${P.glitter} * (pow(0.5 + 0.5 * sin(time * ${P.flash} * (0.6 + 0.8 * S.z) + S.w * 90.0), 8.0) - 0.1964));
  let ct = R.x * 2.0 - 1.0; let st = sqrt(max(0.0, 1.0 - ct * ct));
  let rho = pow(R.w, 1.0 / 3.0) * (0.4 + 0.58 * S.x);
  let lon = R.y * TAU;
  var B = rho * vec3f(st * cos(lon), st * sin(lon), ct);
  let sh = (floor(rho * cloud.c.z) + 0.5) / cloud.c.z;
  let way = 14.0 * sh;
  let axis = vec3f(${LEAN.sin} * cos(way), ${LEAN.sin} * sin(way), ${LEAN.cos});
  let turn = time * ${P.swirl} * 0.1 * (0.5 / (0.22 + sh));
  B = B * cos(turn) + cross(axis, B) * sin(turn) + axis * dot(axis, B) * (1.0 - cos(turn));
  let near = 0.55 + 0.45 * B.z;
  let pick = fract(S.z * 13.0 + S.w * 5.0);
  var c = ${P.third};
  if (pick < ${P.firstTo}) { c = ${P.first}; } else if (pick < ${P.secondTo}) { c = ${P.second}; }
  let keep = select(${P.glintDim}, ${P.glintBright}, S.y > ${P.glintFrom});
  let rel = (0.0058 + 0.0034 * R.z) / 0.0075;
  let even = 1.0 / (rel * rel);
  let ph = time * (0.5 + R.z) + S.x * 100.0;
  let wander = (0.006 + 0.01 * R.w) * ${P.wander};
  var p = vec3f(B.xy + wander * vec2f(sin(ph), cos(ph)), B.z * ${DEPTH.deep}) * ${P.breath};
  p = vec3f(p.xy + p.z * ${DEPTH.rock} * vec2f(sin(time * 0.43), cos(time * 0.31)), p.z);
  let k = ${P.distance} / (${P.distance} - p.z);
  let f = field(p.xy * k / ${P.breath});
  let size = (0.0058 + 0.0034 * R.z) * cloud.c.x * (0.75 + 0.5 * near);
  let sigma = size * 0.5 * k * ${P.radius};
  let sc = max(sigma, 0.62);
  // all of a spark's light, however few pixels it lands on
  let col = c * (near * 1.3) * f * keep * twinkle * even * 0.62 * cloud.c.y * (sigma * sigma) * TAU;
  let pos = ${P.centre} + p.xy * k * ${P.radius};
  let W = i32(${P.width}); let H = i32(${P.height});
  var reach = 1;
  if (sc > 0.8) { reach = min(8, i32(ceil(2.5 * sc))); }
  let base = vec2i(floor(pos)) - reach;
  let n = 2 * reach + 1;
  var wx: array<f32, 17>; var wy: array<f32, 17>;
  var sx = 0.0; var sy = 0.0;
  let inv = -0.5 / (sc * sc);
  for (var i = 0; i < n; i++) {
    let dx = f32(base.x + i) + 0.5 - pos.x; let dy = f32(base.y + i) + 0.5 - pos.y;
    wx[i] = exp(dx * dx * inv); wy[i] = exp(dy * dy * inv);
    sx += wx[i]; sy += wy[i];
  }
  let unit = col * ${COUNTS}.0 / (sx * sy);
  for (var j = 0; j < n; j++) {
    let y = base.y + j;
    if (y < 0 || y >= H) { continue; }
    for (var i = 0; i < n; i++) {
      let x = base.x + i;
      if (x < 0 || x >= W) { continue; }
      let v = unit * (wx[i] * wy[j]) + 0.5;
      let o = u32(y * W + x) * 3u;
      atomicAdd(&grid[o], u32(v.x)); atomicAdd(&grid[o + 1u], u32(v.y)); atomicAdd(&grid[o + 2u], u32(v.z));
    }
  }
}`;
