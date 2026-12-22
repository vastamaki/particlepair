import { LIGHT_AT } from "../../params";

// needs the params bound as u
export default /* wgsl */ `fn ballLight(r: f32) -> f32 {
  if (r >= 1.0) { return 0.0; }
  let x = r * 96.0 - 0.5;
  let i = i32(clamp(floor(x), 0.0, 94.0));
  let f = clamp(x - f32(i), 0.0, 1.0);
  return mix(u.p[${LIGHT_AT} + i / 4][i % 4], u.p[${LIGHT_AT} + (i + 1) / 4][(i + 1) % 4], f);
}
`;
