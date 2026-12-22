import { CODE_BITS } from "../code/frame";
import { ANGULAR, ANGULAR_FROM, PILOT, RADIAL, TWIST, WAVES, type Wave } from "../code/layout";

const ORDERS = ANGULAR + 1;

// per ring, (cos, sin) of orders 0..ANGULAR over the ring's mean
export interface Rings {
  count: number;
  re: Float64Array;
  im: Float64Array;
}

export const makeRings = (count: number): Rings => ({
  count,
  re: new Float64Array(count * ORDERS),
  im: new Float64Array(count * ORDERS),
});

const TRIG = new Map<number, { cos: Float64Array; sin: Float64Array }>();
function trig(around: number) {
  let t = TRIG.get(around);
  if (!t) {
    t = { cos: new Float64Array(ORDERS * around), sin: new Float64Array(ORDERS * around) };
    for (let m = 0; m < ORDERS; m++)
      for (let j = 0; j < around; j++) {
        t.cos[m * around + j] = Math.cos((m * j * Math.PI * 2) / around);
        t.sin[m * around + j] = Math.sin((m * j * Math.PI * 2) / around);
      }
    TRIG.set(around, t);
  }
  return t;
}

// each ring is divided by its own mean, so glow and exposure drop out
export function ringsOf(grid: Float32Array, around: number, out: Rings) {
  const { cos, sin } = trig(around);
  for (let i = 0; i < out.count; i++) {
    let mean = 0;
    for (let j = 0; j < around; j++) mean += grid[i * around + j] as number;
    mean /= around;
    const by = mean > 1e-6 ? 2 / (mean * around) : 0;
    for (let m = ANGULAR_FROM; m <= ANGULAR; m++) {
      let c = 0;
      let s = 0;
      for (let j = 0; j < around; j++) {
        const v = grid[i * around + j] as number;
        c += v * (cos[m * around + j] as number);
        s += v * (sin[m * around + j] as number);
      }
      out.re[i * ORDERS + m] = c * by;
      out.im[i * ORDERS + m] = s * by;
    }
  }
}

export interface Found {
  c: Float64Array;
  s: Float64Array;
  mirror: boolean;
  // likeliest first, each is this or half a turn on
  turns: number[];
  // 0..1, how equal the waves are in strength, grain is about 0.83, a clean code 1
  even: number;
}

const AT = (m: number, n: number) => m * (RADIAL + 1) + n;

const TURNS = 4;

// code waves are all equally strong, one this far over the median is a light gradient and drowns the rest
const TOO_STRONG = 1.7;
const STRENGTHS = new Float64Array(CODE_BITS / 2);

// the further over, the less is left of it
function calm(c: Float64Array, s: Float64Array) {
  let count = 0;
  for (let m = ANGULAR_FROM; m <= ANGULAR; m++)
    for (let n = 1; n <= RADIAL; n++) {
      if (m === PILOT.m && n === PILOT.n) continue;
      STRENGTHS[count++] = Math.hypot(c[AT(m, n)] as number, s[AT(m, n)] as number);
    }
  STRENGTHS.sort();
  const most = TOO_STRONG * (STRENGTHS[count >> 1] as number);
  for (let m = ANGULAR_FROM; m <= ANGULAR; m++)
    for (let n = 1; n <= RADIAL; n++) {
      const o = AT(m, n);
      const strength = Math.hypot(c[o] as number, s[o] as number);
      if (!(strength > most)) continue;
      const by = (most / strength) ** 3;
      c[o] = (c[o] as number) * by;
      s[o] = (s[o] as number) * by;
    }
}

const QUARTER = (() => {
  const step = 0.008;
  const steps = Math.ceil(Math.PI / step);
  const cos = new Float64Array(steps * ORDERS);
  const sin = new Float64Array(steps * ORDERS);
  for (let k = 0; k < steps; k++)
    for (let m = 0; m < ORDERS; m++) {
      cos[k * ORDERS + m] = Math.cos(m * k * step);
      sin[k * ORDERS + m] = Math.sin(m * k * step);
    }
  return { step, steps, cos, sin };
})();

// trig tables by number of bands
const TWISTS = new Map<number, { cos: Float64Array; sin: Float64Array; across: Float64Array }>();
function twists(bands: number) {
  let t = TWISTS.get(bands);
  if (!t) {
    t = {
      cos: new Float64Array(bands * ORDERS),
      sin: new Float64Array(bands * ORDERS),
      across: new Float64Array(bands * (RADIAL + 1)),
    };
    for (let i = 0; i < bands; i++) {
      const x = (i + 0.5) / bands;
      for (let m = 0; m < ORDERS; m++) {
        t.cos[i * ORDERS + m] = Math.cos(m * TWIST * x);
        t.sin[i * ORDERS + m] = Math.sin(m * TWIST * x);
      }
      for (let n = 1; n <= RADIAL; n++) t.across[i * (RADIAL + 1) + n] = (2 * Math.cos(n * Math.PI * x)) / bands;
    }
    TWISTS.set(bands, t);
  }
  return t;
}

// c(m, n) and s(m, n), picture against cos and sin of m·(θ − hand·TWIST·x), times cos(nπx)
// pick maps a band to a fractional ring index, so the same rings can be read at any size
function coefficients(rings: Rings, bands: number, pick: (band: number) => number, hand: 1 | -1) {
  const { cos, sin, across } = twists(bands);
  const c = new Float64Array(ORDERS * (RADIAL + 1));
  const s = new Float64Array(ORDERS * (RADIAL + 1));
  for (let i = 0; i < bands; i++) {
    const at = Math.max(0, Math.min(rings.count - 1.0001, pick(i)));
    const lo = Math.floor(at) * ORDERS;
    const f = at - Math.floor(at);
    // m = 1 is glare and gradients, never code
    for (let m = ANGULAR_FROM; m <= ANGULAR; m++) {
      const a = (rings.re[lo + m] as number) * (1 - f) + (rings.re[lo + ORDERS + m] as number) * f;
      const b = (rings.im[lo + m] as number) * (1 - f) + (rings.im[lo + ORDERS + m] as number) * f;
      // Σ g·cos(m(θ − α)) = a·cos mα + b·sin mα;  Σ g·sin(m(θ − α)) = b·cos mα − a·sin mα
      const cosine = cos[i * ORDERS + m] as number;
      const sine = hand * (sin[i * ORDERS + m] as number);
      const cc = a * cosine + b * sine;
      const ss = b * cosine - a * sine;
      for (let n = 1; n <= RADIAL; n++) {
        const k = across[i * (RADIAL + 1) + n] as number;
        c[AT(m, n)] = (c[AT(m, n)] as number) + cc * k;
        s[AT(m, n)] = (s[AT(m, n)] as number) + ss * k;
      }
    }
  }
  calm(c, s);
  let energy = 0;
  for (let m = ANGULAR_FROM; m <= ANGULAR; m++)
    for (let n = 1; n <= RADIAL; n++) {
      if (m === PILOT.m && n === PILOT.n) continue;
      energy += (c[AT(m, n)] as number) ** 2 + (s[AT(m, n)] as number) ** 2;
    }
  return { c, s, energy };
}

const COARSE = 4;

// only `even` of wavesOf, coarser and much faster
export function evenOf(rings: Rings, bands: number, pick: (band: number) => number, hand: 1 | -1 | 0): number {
  let best = 0;
  for (const way of hand ? [hand] : ([1, -1] as const)) {
    const { c, s, energy } = coefficients(rings, bands, pick, way);
    if (!(energy > 0)) continue;
    let most = 0;
    // repeats every quarter turn, only the pilot tells those apart
    for (let k = 0; k <= QUARTER.steps / 2; k += COARSE) {
      let sum = 0;
      for (let m = ANGULAR_FROM; m <= ANGULAR; m++) {
        const cos = QUARTER.cos[k * ORDERS + m] as number;
        const sin = QUARTER.sin[k * ORDERS + m] as number;
        for (let n = 1; n <= RADIAL; n++) {
          if (m === PILOT.m && n === PILOT.n) continue;
          const cm = c[AT(m, n)] as number;
          const sm = s[AT(m, n)] as number;
          sum += Math.abs(cm * cos + sm * sin) + Math.abs(sm * cos - cm * sin);
        }
      }
      if (sum > most) most = sum;
    }
    best = Math.max(best, most / Math.sqrt(CODE_BITS * energy));
  }
  return best;
}

export function wavesOf(rings: Rings, bands: number, pick: (band: number) => number, hand: 1 | -1 | 0 = 0): Found {
  // a spinning sum knows its hand, otherwise take the one with more energy in the code's waves
  const plain = hand === -1 ? null : coefficients(rings, bands, pick, 1);
  const mirrored = hand === 1 ? null : coefficients(rings, bands, pick, -1);
  const mirror = !plain || (mirrored !== null && mirrored.energy > plain.energy);
  const { c, s, energy } = (mirror ? mirrored : plain) as NonNullable<typeof plain>;
  // pairs are (±1, ±1) at the true turn and every quarter turn from it, so |c| + |s| peaks there
  // the pilot is added in to pick among those
  const pc = c[AT(PILOT.m, PILOT.n)] as number;
  const ps = s[AT(PILOT.m, PILOT.n)] as number;
  const fit = new Float64Array(QUARTER.steps);
  const waves = new Float64Array(QUARTER.steps);
  for (let k = 0; k < QUARTER.steps; k++) {
    const pm = k * ORDERS + PILOT.m;
    let sum = 0;
    for (let m = ANGULAR_FROM; m <= ANGULAR; m++) {
      const cos = QUARTER.cos[k * ORDERS + m] as number;
      const sin = QUARTER.sin[k * ORDERS + m] as number;
      for (let n = 1; n <= RADIAL; n++) {
        if (m === PILOT.m && n === PILOT.n) continue;
        const cm = c[AT(m, n)] as number;
        const sm = s[AT(m, n)] as number;
        sum += Math.abs(cm * cos + sm * sin) + Math.abs(sm * cos - cm * sin);
      }
    }
    waves[k] = sum;
    fit[k] = sum + PILOT.amplitude * (pc * (QUARTER.cos[pm] as number) + ps * (QUARTER.sin[pm] as number));
  }
  // best few peaks, for the checksum to try
  const tops: number[] = [];
  for (let k = 0; k < QUARTER.steps; k++) {
    const before = fit[(k + QUARTER.steps - 1) % QUARTER.steps] as number;
    const after = fit[(k + 1) % QUARTER.steps] as number;
    if ((fit[k] as number) >= before && (fit[k] as number) > after) tops.push(k);
  }
  tops.sort((a, b) => (fit[b] as number) - (fit[a] as number));
  const turns = tops.slice(0, TURNS).map((k) => k * QUARTER.step);
  const mostWaves = tops.length ? (waves[tops[0] as number] as number) : 0;
  return { c, s, mirror, turns, even: energy > 0 ? mostWaves / Math.sqrt(CODE_BITS * energy) : 0 };
}

export interface WaveReading {
  // about ±1 when clean, positive means 1
  bits: Float32Array;
  // pilot can't tell this from half a turn on, see halfTurn
  turn: number;
  mirror: boolean;
  even: number;
  // share of the light one wave moves
  depth: number;
}

export function bitsOf(found: Found, rough: number): WaveReading | null {
  const { c, s, mirror } = found;
  const pc = c[AT(PILOT.m, PILOT.n)] as number;
  const ps = s[AT(PILOT.m, PILOT.n)] as number;
  const pilot = Math.hypot(pc, ps);
  if (!(pilot > 0)) return null;
  // unit from all the waves, the pilot alone is too noisy
  let power = 0;
  for (const w of WAVES) if (w.q === 0) power += (c[AT(w.m, w.n)] as number) ** 2 + (s[AT(w.m, w.n)] as number) ** 2;
  const unit = Math.sqrt(power / WAVES.length) || 1;
  const bitsAt = (turn: number, out: Float32Array) => {
    for (let i = 0; i < WAVES.length; i++) {
      const w = WAVES[i] as Wave;
      const cm = c[AT(w.m, w.n)] as number;
      const sm = s[AT(w.m, w.n)] as number;
      const k = w.m * turn;
      const value = w.q ? -cm * Math.sin(k) + sm * Math.cos(k) : cm * Math.cos(k) + sm * Math.sin(k);
      // mirrored flips every sin wave
      out[i] = (mirror && w.q ? -value : value) / unit;
    }
    return out;
  };
  const bits = new Float32Array(CODE_BITS);
  const sharpness = (turn: number) => {
    bitsAt(turn, bits);
    let sum = 0;
    for (let i = 0; i < bits.length; i++) sum += Math.abs(bits[i] as number);
    return sum;
  };
  let turn = rough;
  let best = sharpness(rough);
  for (let step = 0.005; step > 0.0005; step /= 2)
    for (const t of [turn - step, turn + step]) {
      const value = sharpness(t);
      if (value > best) {
        best = value;
        turn = t;
      }
    }
  bitsAt(turn, bits);
  return { bits, turn, mirror, even: found.even, depth: unit };
}

// odd m changes sign
export function halfTurn(bits: Float32Array): Float32Array {
  const out = new Float32Array(bits.length);
  for (let i = 0; i < WAVES.length; i++) out[i] = ((WAVES[i] as Wave).m % 2 ? -1 : 1) * (bits[i] as number);
  return out;
}
