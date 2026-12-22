import { BALL_LIGHT_TABLE } from "./ball";
import type { Rgb } from "./colour";
import { FIELD_SPAN } from "./field";
import { type Look, SHAPE } from "./look";

const SLOTS = {
  size: [0, "xy"],
  width: [0, "x"],
  height: [0, "y"],
  // pixels, y down
  centre: [0, "zw"],
  radius: [1, "x"],
  time: [1, "y"],
  // 0 old code, 1 new
  melt: [1, "z"],
  fieldSpan: [1, "w"],
  breath: [2, "x"],
  distance: [2, "y"],
  wander: [2, "w"],
  glitter: [3, "x"],
  flash: [3, "y"],
  swirl: [3, "z"],
  exposure: [3, "w"],
  bloom: [4, "x"],
  vignette: [4, "y"],
  grain: [4, "z"],
  skyGlow: [4, "w"],
  background: [5, "xyz"],
  ballGlow: [5, "w"],
  tint: [6, "xyz"],
  spinCos: [7, "x"],
  spinSin: [7, "y"],
  colour: [8, "xyz"],
  lit: [8, "w"],
  rate: [7, "z"],
  // sparks above glintFrom get glintBright, the rest glintDim
  glintFrom: [7, "w"],
  glintBright: [2, "z"],
  glintDim: [6, "w"],
  // each colour with the cumulative share of sparks up to it
  first: [9, "xyz"],
  firstTo: [9, "w"],
  second: [10, "xyz"],
  secondTo: [10, "w"],
  third: [11, "xyz"],
  // 0 leaves the dust's clumps, 1 takes them out
  even: [11, "w"],
} as const satisfies Record<string, readonly [number, string]>;

type Slot = keyof typeof SLOTS;

// ball light table, four steps per vec4
export const LIGHT_AT = 12;
export const PARAM_VECS = LIGHT_AT + BALL_LIGHT_TABLE.length / 4;
export const PARAMS = PARAM_VECS * 4;

const offset = (slot: Slot) => SLOTS[slot][0] * 4 + "xyzw".indexOf(SLOTS[slot][1][0]!);
export const RADIUS_AT = offset("radius");
export const EVEN_AT = offset("even");

const names = (block: string) =>
  Object.fromEntries(
    Object.entries(SLOTS).map(([name, [vec, parts]]) => [name, `${block}[${vec}].${parts}`]),
  ) as Record<Slot, string>;
export const GLSL = names("uP");
export const WGSL = names("u.p");

/** Seconds a new code takes to melt in */
export const MELT_SECONDS = 0.6;

export interface Frame {
  width: number;
  height: number;
  time: number;
  melt: number;
  colour: Rgb;
  look: Look;
}

export const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

export function writeParams(out: Float32Array, frame: Frame) {
  const put = (slot: Slot, ...values: number[]) => out.set(values, offset(slot));
  const { look } = frame;
  const spin = look.spin * frame.time;
  const palette = look.palette ?? [[frame.colour, 1]];
  // mean spark colour, tints the sky and glow
  const mean = [0, 1, 2].map((c) => palette.reduce((sum, [rgb, share]) => sum + rgb[c]! * share, 0));
  const top = Math.max(...mean) || 1;
  const colour = mean.map((c) => c / top);
  put("size", frame.width, frame.height);
  put("centre", frame.width / 2, frame.height / 2);
  put("radius", Math.min(frame.width, frame.height) * 0.4);
  put("time", frame.time);
  put("melt", frame.melt);
  put("fieldSpan", FIELD_SPAN);
  put("breath", 1 + 0.028 * Math.sin((frame.time * 2 * Math.PI) / 7.5));
  put("distance", 4.2);
  put("wander", SHAPE.jitter);
  put("glitter", look.glitter);
  put("flash", look.flash);
  put("swirl", SHAPE.swirl);
  put("exposure", look.exposure);
  put("bloom", look.bloom);
  put("vignette", 0.4);
  put("grain", 0.003);
  put("skyGlow", 0.2);
  put("background", 0.0006, 0.0007, 0.0012);
  put("ballGlow", look.haze);
  put("tint", ...colour.map((c) => c * 1.6));
  put("colour", ...colour);
  put("lit", look.lit);
  put("rate", 1 / look.life);
  const { sparks, light } = look.glints;
  put("glintFrom", 1 - sparks);
  put("glintBright", light / sparks);
  put("glintDim", (1 - light) / (1 - sparks));
  const at = (i: number) => palette[Math.min(i, palette.length - 1)]!;
  put("first", ...at(0)[0]);
  put("firstTo", at(0)[1]);
  put("second", ...at(1)[0]);
  put("secondTo", at(0)[1] + (palette.length > 1 ? at(1)[1] : 1));
  put("third", ...at(2)[0]);
  put("even", look.even);
  put("spinCos", Math.cos(spin));
  put("spinSin", Math.sin(spin));
  out.set(BALL_LIGHT_TABLE, LIGHT_AT * 4);
}
