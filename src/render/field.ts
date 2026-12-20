import { fieldAt, LIMBUS_INNER, LIMBUS_OUTER } from "../code/layout";
import { ballLight } from "./ball";

export const FIELD_SIZE = 256;
// code rim (code radius 1) in ball radii
const IRIS_IN_BALL = 0.66;
// in ball radii: the whole ball, so no second disc shows
export const FIELD_SPAN = 2;
export const FULL_DEPTH = 0.72;
// halo light just outside the rim vs just inside
const HALO = 0.4;

// soft edge, half the band each side so the reader's rim doesn't move
const EDGE_AT = 1;
const EDGE_HALF = 0.17;
const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

const discLight = (r: number) => 0.74 - 0.3 * r * r;

// arms get finer than a spark near the middle, fade them out there
const MEETING = 0.1;

export function bakeField(bits: ArrayLike<number> | null, depth = FULL_DEPTH): Float32Array {
  const n = FIELD_SIZE;
  const radius = new Float32Array(n * n);
  const angle = new Float32Array(n * n);
  const waves = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      // field wraps, disc centre at the corner
      let u = ((x + 0.5) / n) * FIELD_SPAN;
      let v = ((y + 0.5) / n) * FIELD_SPAN;
      if (u > FIELD_SPAN / 2) u -= FIELD_SPAN;
      if (v > FIELD_SPAN / 2) v -= FIELD_SPAN;
      radius[y * n + x] = Math.hypot(u, v) / IRIS_IN_BALL;
      angle[y * n + x] = Math.atan2(v, u);
    }
  if (bits) fieldAt(bits, radius, angle, waves);
  // keeps the brightest arms under white
  const level = 0.55 * ballLight(0.5 * IRIS_IN_BALL);
  const halo = (HALO * discLight(LIMBUS_OUTER) * level) / ballLight(LIMBUS_OUTER * IRIS_IN_BALL);
  const out = new Float32Array(n * n);
  for (let i = 0; i < out.length; i++) {
    const r = radius[i]!;
    const inside = 1 - smooth((r - (EDGE_AT - EDGE_HALF)) / (2 * EDGE_HALF));
    const shown = r >= LIMBUS_INNER ? 0 : Math.min(1, r / MEETING);
    const light = discLight(Math.min(r, 1.2)) * Math.max(0, 1 + depth * shown * waves[i]!);
    const disc = (light * level) / Math.max(0.02, ballLight(Math.min(0.97, r * IRIS_IN_BALL)));
    out[i] = halo + (disc - halo) * inside;
  }
  return out;
}
