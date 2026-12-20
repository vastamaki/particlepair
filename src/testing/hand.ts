import { rng } from "./camera";

// hand holding a phone, sums of seeded sines so the pose is a function of time

export interface Hand {
  /** drift and tremor are shares of the frame's width */
  drift: number;
  tremor: number;
  /** radians */
  roll: number;
  rollTremor: number;
  /** distance swing, as a share of the distance */
  reach: number;
  /** held tilt and its sway, radians */
  tilt: number;
  sway: number;
}

export const STILL: Hand = { drift: 0, tremor: 0, roll: 0, rollTremor: 0, reach: 0, tilt: 0, sway: 0 };
export const STEADY: Hand = {
  drift: 0.03,
  tremor: 0.003,
  roll: 0.02,
  rollTremor: 0.004,
  reach: 0.03,
  tilt: 0.1,
  sway: 0.03,
};
export const SHAKY: Hand = {
  drift: 0.07,
  tremor: 0.008,
  roll: 0.06,
  rollTremor: 0.012,
  reach: 0.07,
  tilt: 0.2,
  sway: 0.06,
};

export interface Pose {
  /** offset of the ball's middle, as shares of the frame's width */
  dx: number;
  dy: number;
  roll: number;
  scale: number;
  tiltX: number;
  tiltY: number;
}

export function hand(shake: Hand, seed = 1): (time: number) => Pose {
  const random = rng(seed * 7919 + 13);
  const wave = (low: number, high: number, parts = 2) => {
    const terms = Array.from({ length: parts }, () => ({
      f: low + (high - low) * random(),
      p: random() * Math.PI * 2,
      a: 0.6 + 0.8 * random(),
    }));
    const norm = Math.sqrt(terms.reduce((s, t) => s + t.a * t.a, 0));
    return (t: number) => terms.reduce((s, x) => s + x.a * Math.sin(2 * Math.PI * x.f * t + x.p), 0) / norm;
  };
  const slowX = wave(0.25, 1.1);
  const slowY = wave(0.25, 1.1);
  const fastX = wave(7, 11);
  const fastY = wave(7, 11);
  const rollSlow = wave(0.2, 0.9);
  const rollFast = wave(7, 11);
  const reach = wave(0.15, 0.6);
  const swayX = wave(0.2, 0.8);
  const swayY = wave(0.2, 0.8);
  const way = random() * Math.PI * 2;
  return (t) => ({
    dx: shake.drift * slowX(t) + shake.tremor * fastX(t),
    dy: shake.drift * slowY(t) + shake.tremor * fastY(t),
    roll: shake.roll * rollSlow(t) + shake.rollTremor * rollFast(t),
    scale: 1 + shake.reach * reach(t),
    tiltX: shake.tilt * Math.cos(way) + shake.sway * swayX(t),
    tiltY: shake.tilt * Math.sin(way) + shake.sway * swayY(t),
  });
}
