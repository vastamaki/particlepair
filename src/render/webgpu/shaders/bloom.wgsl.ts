import CORNERS from "./corners.wgsl";

export default /* wgsl */ `${CORNERS}
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@fragment fn down(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let texel = 1.0 / vec2f(textureDimensions(src));
  // target is half the source
  let uv = at.xy * 2.0 * texel;
  var c = textureSampleLevel(src, smp, uv, 0.0).rgb * 4.0;
  c += textureSampleLevel(src, smp, uv + texel * vec2f(-1.0, -1.0), 0.0).rgb;
  c += textureSampleLevel(src, smp, uv + texel * vec2f(1.0, -1.0), 0.0).rgb;
  c += textureSampleLevel(src, smp, uv + texel * vec2f(-1.0, 1.0), 0.0).rgb;
  c += textureSampleLevel(src, smp, uv + texel * vec2f(1.0, 1.0), 0.0).rgb;
  return vec4f(c / 8.0, 1.0);
}
@fragment fn up(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let texel = 1.0 / vec2f(textureDimensions(src));
  let uv = at.xy * 0.5 * texel;
  let t = texel * 0.5;
  var c = textureSampleLevel(src, smp, uv + t * vec2f(-2.0, 0.0), 0.0).rgb + textureSampleLevel(src, smp, uv + t * vec2f(2.0, 0.0), 0.0).rgb
        + textureSampleLevel(src, smp, uv + t * vec2f(0.0, 2.0), 0.0).rgb + textureSampleLevel(src, smp, uv + t * vec2f(0.0, -2.0), 0.0).rgb;
  c += 2.0 * (textureSampleLevel(src, smp, uv + t * vec2f(-1.0, 1.0), 0.0).rgb + textureSampleLevel(src, smp, uv + t * vec2f(1.0, 1.0), 0.0).rgb
            + textureSampleLevel(src, smp, uv + t * vec2f(-1.0, -1.0), 0.0).rgb + textureSampleLevel(src, smp, uv + t * vec2f(1.0, -1.0), 0.0).rgb);
  return vec4f(c / 12.0 * 0.9, 1.0);
}`;
