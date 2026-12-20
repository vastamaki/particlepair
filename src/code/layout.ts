import { CODE_BITS } from "./frame";

// code space: disc centre is (0, 0), radius 1, y down, each bit is the sign of one spiral wave
// no m = 1 wave because glare or a screen brighter on one side would flip it
// the pilot wave has a fixed sign and gives the orientation, up to half a turn

/** Bright band at the rim, the reader finds the circle at LIMBUS_OUTER */
export const LIMBUS_INNER = 0.95;
export const LIMBUS_OUTER = 1.0;

/** Radial range the waves are read from */
export const WAVES_INNER = 0.36;
export const WAVES_OUTER = 0.94;
export const ANGULAR_FROM = 2;
export const ANGULAR = 10;
export const RADIAL = 9;
export const TWIST = 2.0;
export const PILOT = { m: 2, n: 2, amplitude: 2 } as const;

/** How fast a hidden code turns in rad/s, ball and scanner must use the same rate */
export const SPIN = 0.25;

export interface Wave {
  m: number;
  n: number;
  /** 0 is the cos wave, 1 the sin wave */
  q: 0 | 1;
}

/** Bit i is the sign of WAVES[i], the pilot isn't in here */
export const WAVES: readonly Wave[] = (() => {
  const waves: Wave[] = [];
  for (let m = ANGULAR_FROM; m <= ANGULAR; m++)
    for (let n = 1; n <= RADIAL; n++) {
      if (m === PILOT.m && n === PILOT.n) continue;
      waves.push({ m, n, q: 0 }, { m, n, q: 1 });
    }
  if (waves.length !== CODE_BITS) throw new Error("the waves do not hold the frame");
  return waves;
})();

// gives the field a spread of about 1
const SCALE = 1 / Math.sqrt((CODE_BITS + PILOT.amplitude ** 2) / 4);

// goes below 0 inside the inner edge on purpose so the arms continue to the middle
const across = (radius: number) => Math.min(1, (radius - WAVES_INNER) / (WAVES_OUTER - WAVES_INNER));

/** The code's light at (radius, angle) points for ±1 bits, about -3..3 */
export function fieldAt(bits: ArrayLike<number>, radius: Float32Array, angle: Float32Array, out: Float32Array) {
  const cosM = new Float64Array(ANGULAR + 1);
  const sinM = new Float64Array(ANGULAR + 1);
  const cosN = new Float64Array(RADIAL + 1);
  for (let p = 0; p < out.length; p++) {
    const x = across(radius[p] as number);
    const phi = (angle[p] as number) - TWIST * x;
    for (let m = 1; m <= ANGULAR; m++) {
      cosM[m] = Math.cos(m * phi);
      sinM[m] = Math.sin(m * phi);
    }
    for (let n = 1; n <= RADIAL; n++) cosN[n] = Math.cos(n * Math.PI * x);
    let v = PILOT.amplitude * (cosM[PILOT.m] as number) * (cosN[PILOT.n] as number);
    for (let i = 0; i < WAVES.length; i++) {
      const w = WAVES[i] as Wave;
      v += (bits[i] as number) * ((w.q ? sinM[w.m] : cosM[w.m]) as number) * (cosN[w.n] as number);
    }
    out[p] = v * SCALE;
  }
}
