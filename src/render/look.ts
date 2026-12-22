import { SPIN } from "../code/layout";
import type { Rgb } from "./colour";

export interface Cloud {
  count: number;
  size: number;
  // share of the ball's light
  share: number;
}

export interface Look {
  /** Wave swing, as a share of the local light */
  depth: number;
  /** Share of the dust's random clumps taken out, they drown the code */
  even: number;
  /** The two spark clouds */
  clouds: readonly [Cloud, Cloud];
  /** Share of sparks alight at once, and seconds per cycle of a spark */
  lit: number;
  life: number;
  /** How fast the code turns, in rad/s */
  spin: number;
  /** Glitter strength, and its speed in rad/s */
  glitter: number;
  flash: number;
  /** Share of sparks that are glints, and their share of the light */
  glints: { sparks: number; light: number };
  /** Colours with each one's share of sparks, or null to use the hue asked for */
  palette: readonly (readonly [Rgb, number])[] | null;
  /** Exposure, glow, and haze under the sparks */
  exposure: number;
  bloom: number;
  haze: number;
}

const FINE: readonly [Cloud, Cloud] = [
  { count: 700_000, size: 0.18, share: 0.58 },
  { count: 700_000, size: 0.11, share: 0.34 },
];
const DUST: readonly [Cloud, Cloud] = [
  { count: 110_000, size: 0.24, share: 0.62 },
  { count: 90_000, size: 0.15, share: 0.38 },
];

export const LOOKS = {
  /** Three-colour dust that drifts and fades */
  nebula: {
    depth: 0.085,
    even: 1,
    clouds: DUST,
    lit: 0.5,
    life: 5,
    spin: SPIN,
    glitter: 0.5,
    flash: 5,
    glints: { sparks: 0.04, light: 0.22 },
    palette: [
      [[0.08, 0.9, 0.74], 0.42],
      [[1, 0.16, 0.62], 0.31],
      [[0.22, 0.42, 1], 0.27],
    ],
    exposure: 0.5,
    bloom: 0.1,
    haze: 0,
  },
  /** Same dust, one hue */
  dust: {
    depth: 0.085,
    even: 1,
    clouds: DUST,
    lit: 0.5,
    life: 5,
    spin: SPIN,
    glitter: 0.5,
    flash: 5,
    glints: { sparks: 0.04, light: 0.22 },
    palette: null,
    exposure: 0.5,
    bloom: 0.1,
    haze: 0,
  },
  /** A million sparks, all alight */
  glow: {
    depth: 0.03,
    even: 1,
    clouds: FINE,
    lit: 1,
    life: 1,
    spin: SPIN,
    glitter: 1.5,
    flash: 9,
    glints: { sparks: 0.03, light: 0.3 },
    palette: null,
    exposure: 0.5,
    bloom: 0.115,
    haze: 0,
  },
} as const satisfies Record<string, Look>;

export type LookName = keyof typeof LOOKS;
export const LOOK_NAMES = Object.keys(LOOKS) as LookName[];
/** Look used when none is given */
export const DEFAULT_LOOK: LookName = "nebula";

export const SHAPE = {
  jitter: 1,
  // radians off the line of sight: 0 is a flat wheel, more is a ball
  lean: 1.1,
  // ball depth vs width, and how far the view rocks
  depth: 0.7,
  rock: 0.1,
  swirl: 3,
  colour: "#58a6ff",
} as const;

export const LEAN = { sin: Math.sin(SHAPE.lean).toFixed(4), cos: Math.cos(SHAPE.lean).toFixed(4) } as const;
export const DEPTH = { deep: SHAPE.depth.toFixed(4), rock: SHAPE.rock.toFixed(4) } as const;
