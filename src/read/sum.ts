import { ANGULAR, ANGULAR_FROM, WAVES_INNER, WAVES_OUTER } from "../code/layout";
import type { Ball } from "./ball";
import type { Gray } from "./picture";
import { bitsOf, evenOf, makeRings, type Rings, ringsOf, type WaveReading, wavesOf } from "./waves";

// side of the flat picture, and how many rim radii it covers from the middle
export const SUM_SIDE = 160;
export const SUM_SPAN = 1.25;
// flat pictures are scaled so the disc averages this
const LEVEL = 100;

const RINGS = 40;
const RING_FROM = 0.32;
const RING_TO = 1.06;
const AROUND = 192;
const ORDERS = ANGULAR - ANGULAR_FROM + 1;

const RING_AT = (() => {
  const x = new Float32Array(RINGS * AROUND);
  const y = new Float32Array(RINGS * AROUND);
  for (let i = 0; i < RINGS; i++) {
    const r = RING_FROM + ((RING_TO - RING_FROM) * (i + 0.5)) / RINGS;
    for (let j = 0; j < AROUND; j++) {
      const th = (j / AROUND) * Math.PI * 2;
      x[i * AROUND + j] = ((r * Math.cos(th)) / SUM_SPAN + 1) * (SUM_SIDE / 2) - 0.5;
      y[i * AROUND + j] = ((r * Math.sin(th)) / SUM_SPAN + 1) * (SUM_SIDE / 2) - 0.5;
    }
  }
  const cos = new Float64Array(ORDERS * AROUND);
  const sin = new Float64Array(ORDERS * AROUND);
  for (let k = 0; k < ORDERS; k++)
    for (let j = 0; j < AROUND; j++) {
      cos[k * AROUND + j] = Math.cos(((k + ANGULAR_FROM) * j * Math.PI * 2) / AROUND);
      sin[k * AROUND + j] = Math.sin(((k + ANGULAR_FROM) * j * Math.PI * 2) / AROUND);
    }
  return { x, y, cos, sin };
})();

// bilinear, 0 outside
function at(picture: Float32Array, px: number, py: number) {
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  if (x0 < 0 || y0 < 0 || x0 + 1 >= SUM_SIDE || y0 + 1 >= SUM_SIDE) return 0;
  const ax = px - x0;
  const ay = py - y0;
  const i = y0 * SUM_SIDE + x0;
  return (
    (picture[i] as number) * (1 - ax) * (1 - ay) +
    (picture[i + 1] as number) * ax * (1 - ay) +
    (picture[i + SUM_SIDE] as number) * (1 - ax) * ay +
    (picture[i + SUM_SIDE + 1] as number) * ax * ay
  );
}

const COVER = new Float32Array(SUM_SIDE * SUM_SIDE);

// pixels are splatted into cells, not sampled per cell, sampling leaves a fixed
// pattern that adds up to fake rings over many frames
export function flatten(level: Gray, ball: Ball, turn: number, out: Float32Array): boolean {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  // inverse of (ball matrix * turn)
  const det = ball.a * ball.d - ball.b * ball.b;
  if (!(det > 0)) return false;
  const ia = ball.d / det;
  const ib = -ball.b / det;
  const id = ball.a / det;
  const n00 = c * ia + s * ib;
  const n01 = c * ib + s * id;
  const n10 = -s * ia + c * ib;
  const n11 = -s * ib + c * id;
  const toCell = SUM_SIDE / 2 / SUM_SPAN;
  const half = SUM_SIDE / 2 - 0.5;
  const reach = SUM_SPAN * 1.45;
  const x0 = Math.max(0, Math.floor(ball.x - reach * Math.hypot(ball.a, ball.b)));
  const x1 = Math.min(level.width - 1, Math.ceil(ball.x + reach * Math.hypot(ball.a, ball.b)));
  const y0 = Math.max(0, Math.floor(ball.y - reach * Math.hypot(ball.b, ball.d)));
  const y1 = Math.min(level.height - 1, Math.ceil(ball.y + reach * Math.hypot(ball.b, ball.d)));
  out.fill(0);
  COVER.fill(0);
  const { data, width } = level;
  // a bit less so nothing lands on 0, that means outside the picture
  const sky = ball.sky - 0.01;
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - ball.y;
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - ball.x;
      const px = half + (n00 * dx + n01 * dy) * toCell;
      const py = half + (n10 * dx + n11 * dy) * toCell;
      const i = Math.floor(px);
      const j = Math.floor(py);
      if (i < 0 || j < 0 || i + 1 >= SUM_SIDE || j + 1 >= SUM_SIDE) continue;
      const ax = px - i;
      const ay = py - j;
      const v = (data[y * width + x] as number) - sky;
      const o = j * SUM_SIDE + i;
      const w00 = (1 - ax) * (1 - ay);
      const w10 = ax * (1 - ay);
      const w01 = (1 - ax) * ay;
      const w11 = ax * ay;
      out[o] = (out[o] as number) + v * w00;
      out[o + 1] = (out[o + 1] as number) + v * w10;
      out[o + SUM_SIDE] = (out[o + SUM_SIDE] as number) + v * w01;
      out[o + SUM_SIDE + 1] = (out[o + SUM_SIDE + 1] as number) + v * w11;
      COVER[o] = (COVER[o] as number) + w00;
      COVER[o + 1] = (COVER[o + 1] as number) + w10;
      COVER[o + SUM_SIDE] = (COVER[o + SUM_SIDE] as number) + w01;
      COVER[o + SUM_SIDE + 1] = (COVER[o + SUM_SIDE + 1] as number) + w11;
    }
  }
  let sum = 0;
  let count = 0;
  for (let j = 0; j < SUM_SIDE; j++) {
    const qy = ((j + 0.5) / SUM_SIDE) * 2 * SUM_SPAN - SUM_SPAN;
    for (let i = 0; i < SUM_SIDE; i++) {
      const o = j * SUM_SIDE + i;
      const cover = COVER[o] as number;
      const v = cover > 0.2 ? (out[o] as number) / cover : 0;
      out[o] = v;
      const qx = ((i + 0.5) / SUM_SIDE) * 2 * SUM_SPAN - SUM_SPAN;
      if (qx * qx + qy * qy < 0.81) {
        sum += v;
        count++;
      }
    }
  }
  if (!(sum > 0)) return false;
  const scale = (LEVEL * count) / sum;
  for (let k = 0; k < out.length; k++) out[k] = (out[k] as number) * scale;
  return true;
}

const SECTORS = 24;
const STEPS = 60;
const REACH = 1.3;
const PROFILE = new Float64Array(SECTORS * STEPS);
const COUNTED = new Float64Array(SECTORS * STEPS);

export interface Rim {
  // 1 = where the picture took the rim to be
  radius: number;
  x: number;
  y: number;
}

// rim is where the light drops to half, in 24 directions, then a circle fit, steadier than ball.ts on real cameras
export function rimOf(flat: Float32Array): Rim | null {
  PROFILE.fill(0);
  COUNTED.fill(0);
  const half = SUM_SIDE / 2 - 0.5;
  const cell = SUM_SIDE / 2 / SUM_SPAN;
  for (let y = 0; y < SUM_SIDE; y++)
    for (let x = 0; x < SUM_SIDE; x++) {
      const v = flat[y * SUM_SIDE + x] as number;
      // outside the camera picture
      if (v === 0) continue;
      const dx = x - half;
      const dy = y - half;
      const step = Math.floor((Math.hypot(dx, dy) / cell / REACH) * STEPS);
      if (step >= STEPS) continue;
      const sector = Math.floor((Math.atan2(dy, dx) / (2 * Math.PI) + 1) * SECTORS) % SECTORS;
      const at = sector * STEPS + step;
      PROFILE[at] = (PROFILE[at] as number) + v;
      COUNTED[at] = (COUNTED[at] as number) + 1;
    }
  const rims: number[] = [];
  const angles: number[] = [];
  for (let k = 0; k < SECTORS; k++) {
    // NaN outside the picture, below 0 is just darker than the sky
    const light = (step: number) => {
      let sum = 0;
      let count = 0;
      for (let j = Math.max(0, step - 2); j <= Math.min(STEPS - 1, step + 2); j++) {
        sum += PROFILE[k * STEPS + j] as number;
        count += COUNTED[k * STEPS + j] as number;
      }
      return count > 8 ? sum / count : Number.NaN;
    };
    let inner = 0;
    let inners = 0;
    for (let step = Math.floor((0.3 / REACH) * STEPS); step < (0.6 / REACH) * STEPS; step++) {
      const l = light(step);
      if (Number.isNaN(l)) continue;
      inner += l;
      inners++;
    }
    if (!inners) continue;
    const level = (0.5 * inner) / inners;
    // from outside in, a dark arm further in is not the rim
    let rim = -1;
    for (let step = STEPS - 2; step >= (0.6 / REACH) * STEPS; step--) {
      const here = light(step);
      const next = light(step + 1);
      if (Number.isNaN(here) || Number.isNaN(next)) break;
      if (here >= level && next < level) {
        rim = ((step + 0.5 + (here - level) / (here - next)) / STEPS) * REACH;
        break;
      }
      if (next >= level) break;
    }
    if (rim < 0) continue;
    rims.push(rim);
    angles.push(((k + 0.5) / SECTORS) * 2 * Math.PI);
  }
  // a ball cut by the edge only shows an arc, circle fit is no good then
  if (rims.length < SECTORS - 3) return null;
  const middling = [...rims].sort((p, q) => p - q)[rims.length >> 1] as number;
  // r = r0 + a·cos φ + b·sin φ, outliers skipped
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const v = [0, 0, 0];
  let seen = 0;
  for (let n = 0; n < rims.length; n++) {
    const rim = rims[n] as number;
    if (Math.abs(rim - middling) > 0.08) continue;
    const phi = angles[n] as number;
    const row = [1, Math.cos(phi), Math.sin(phi)];
    for (let i = 0; i < 3; i++) {
      v[i] = (v[i] as number) + (row[i] as number) * rim;
      for (let j = 0; j < 3; j++) m[i * 3 + j] = (m[i * 3 + j] as number) + (row[i] as number) * (row[j] as number);
    }
    seen++;
  }
  if (seen < SECTORS - 6) return null;
  for (let i = 0; i < 3; i++) {
    const d = m[i * 3 + i] as number;
    if (!(Math.abs(d) > 1e-9)) return null;
    for (let j = 0; j < 3; j++) m[i * 3 + j] = (m[i * 3 + j] as number) / d;
    v[i] = (v[i] as number) / d;
    for (let k = 0; k < 3; k++) {
      if (k === i) continue;
      const f = m[k * 3 + i] as number;
      for (let j = 0; j < 3; j++) m[k * 3 + j] = (m[k * 3 + j] as number) - f * (m[i * 3 + j] as number);
      v[k] = (v[k] as number) - f * (v[i] as number);
    }
  }
  return { radius: v[0] as number, x: v[1] as number, y: v[2] as number };
}

/** Shift of the disc's middle on a screen seen from the side, in rim radii, in the camera's frame */
export interface Slant {
  x: number;
  y: number;
}

function turned(flat: Float32Array, turn: number, slant: Slant, out: Float32Array) {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const mid = SUM_SIDE / 2 - 0.5;
  const cell = SUM_SIDE / 2 / SUM_SPAN;
  const { x: ex, y: ey } = slant;
  const e2 = ex * ex + ey * ey;
  const g = Math.sqrt(1 - e2);
  const bend = e2 > 0 ? (1 - g) / e2 : 0;
  for (let j = 0; j < SUM_SIDE; j++) {
    const y = j - mid;
    for (let i = 0; i < SUM_SIDE; i++) {
      const x = i - mid;
      const ux = c * x - s * y;
      const uy = s * x + c * y;
      const along = ux * ex + uy * ey;
      const w = 1 + along / cell;
      out[j * SUM_SIDE + i] = at(
        flat,
        mid + (ex * cell + g * ux + bend * along * ex) / w,
        mid + (ey * cell + g * uy + bend * along * ey) / w,
      );
    }
  }
}

function ringWaves(picture: Float32Array, re: Float64Array, im: Float64Array) {
  const row = new Float64Array(AROUND);
  for (let i = 0; i < RINGS; i++) {
    let mean = 0;
    for (let j = 0; j < AROUND; j++) {
      const v = at(picture, RING_AT.x[i * AROUND + j] as number, RING_AT.y[i * AROUND + j] as number);
      row[j] = v;
      mean += v;
    }
    mean /= AROUND;
    const by = 1 / Math.max(mean, 0.05 * LEVEL) / AROUND;
    for (let k = 0; k < ORDERS; k++) {
      let c = 0;
      let s = 0;
      for (let j = 0; j < AROUND; j++) {
        c += (row[j] as number) * (RING_AT.cos[k * AROUND + j] as number);
        s += (row[j] as number) * (RING_AT.sin[k * AROUND + j] as number);
      }
      re[i * ORDERS + k] = c * by;
      im[i * ORDERS + k] = s * by;
    }
  }
}

// finer than the wave rings, and wider in case the size is off
const FINE_RINGS = 56;
const FINE_FROM = 0.26;
const FINE_TO = 1.16;
const FINE_AROUND = 96;
const BANDS = 40;
// size range searched, relative to what the ball's light said, overexposed balls look up to a quarter bigger
const SIZE_FROM = 0.76;
const SIZE_STEP = 0.02;
const SIZES = 16;

// agreement needed to follow the turn outright, uncoded dust stays under 0.16
const SURE = 0.22;
// below this it's just grain
const UNSURE = 0.1;
// this strong somewhere far from the last turn and we jump there
const ELSEWHERE = 0.3;
// radians
const NEAR = 0.048;

// fractional ring of each band in a ball of that size
const ringOf = (size: number) => (band: number) =>
  ((size * (WAVES_INNER + ((WAVES_OUTER - WAVES_INNER) * (band + 0.5)) / BANDS) - FINE_FROM) / (FINE_TO - FINE_FROM)) *
    FINE_RINGS -
  0.5;

/** Best size at one slant */
export interface Fit {
  slant: Slant;
  even: number;
  size: number;
  // other likely sizes
  others: number[];
}

export class FrameSum {
  readonly picture = new Float32Array(SUM_SIDE * SUM_SIDE);
  weight = 0;
  astray = 0;
  locked = false;
  private readonly frame = new Float32Array(SUM_SIDE * SUM_SIDE);
  private readonly fre = new Float64Array(RINGS * ORDERS);
  private readonly fim = new Float64Array(RINGS * ORDERS);
  score = 0;
  farScore = 0;
  turn = 0;
  // taken out of every frame before it's turned, the code turns but the slant doesn't
  private slant: Slant = { x: 0, y: 0 };
  // weighed mean turn of the frames in the sum
  private mean = 0;
  private readonly grid = new Float32Array(FINE_RINGS * FINE_AROUND);
  private readonly rings = makeRings(FINE_RINGS);

  // newest frames, kept out of the reference until lag has passed
  private readonly recent: { re: Float64Array; im: Float64Array }[] = [];
  private readonly ore = new Float64Array(RINGS * ORDERS);
  private readonly oim = new Float64Array(RINGS * ORDERS);
  private last = Number.NaN;

  // memory is the share of the sum kept per frame, spin is rad/s, lag is in frames
  constructor(
    private readonly memory: number,
    private readonly spin = 0,
    private readonly lag = 0,
  ) {}

  clear(slant: Slant = this.slant) {
    this.slant = slant;
    this.picture.fill(0);
    this.weight = 0;
    this.astray = 0;
    this.locked = false;
    this.recent.length = 0;
    this.ore.fill(0);
    this.oim.fill(0);
    this.last = Number.NaN;
    this.mean = 0;
  }

  // lined up against frames older than lag only, newer ones still share the same dust
  // and it would follow that instead of the code
  // worth is the frame's weight, 1 is a good one
  add(flat: Float32Array, time: number, worth = 1) {
    const { frame, fre, fim, ore: re, oim: im } = this;
    const gone = time - this.last;
    if (gone > 0 && gone < 0.5) this.turn += this.spin * gone;
    this.last = time;
    turned(flat, this.turn, this.slant, frame);
    if (!this.spin) ringWaves(frame, fre, fim);
    let by = 0;
    let kept = 0;
    // a spinning sum goes by the clock, not the picture
    if (!this.spin) for (let o = 0; o < re.length; o++) kept += (re[o] as number) ** 2 + (im[o] as number) ** 2;
    if (kept > 0) {
      const cr = new Float64Array(ORDERS);
      const ci = new Float64Array(ORDERS);
      for (let i = 0; i < RINGS; i++)
        for (let k = 0; k < ORDERS; k++) {
          const o = i * ORDERS + k;
          cr[k] = (cr[k] as number) + (fre[o] as number) * (re[o] as number) + (fim[o] as number) * (im[o] as number);
          ci[k] = (ci[k] as number) + (fim[o] as number) * (re[o] as number) - (fre[o] as number) * (im[o] as number);
        }
      // frame turned by α agrees with the sum by Σ Re(C·e^{imα})
      const agree = (alpha: number) => {
        let sum = 0;
        for (let k = 0; k < ORDERS; k++) {
          const m = k + ANGULAR_FROM;
          sum += (cr[k] as number) * Math.cos(m * alpha) - (ci[k] as number) * Math.sin(m * alpha);
        }
        return sum;
      };
      // normalised by what pure grain would give
      let own = 0;
      for (let o = 0; o < re.length; o++) own += (fre[o] as number) ** 2 + (fim[o] as number) ** 2;
      const grain = Math.sqrt(own * kept) || 1;
      let best = Number.NEGATIVE_INFINITY;
      let bestAt = 0;
      for (let alpha = -NEAR; alpha <= NEAR + 1e-9; alpha += 0.004) {
        const v = agree(alpha);
        if (v > best) {
          best = v;
          bestAt = alpha;
        }
      }
      this.score = best / grain;
      if (this.score >= SURE) {
        this.locked = true;
        this.astray = 0;
      } else if (this.score < UNSURE) this.astray++;
      if (this.score > UNSURE) {
        // parabola top between steps, followed less when less sure
        const l = agree(bestAt - 0.004);
        const r = agree(bestAt + 0.004);
        const bend = l - 2 * best + r;
        const top = bestAt + (bend < 0 ? (0.002 * (l - r)) / bend : 0);
        by = top * Math.min(1, (this.score - UNSURE) / (SURE - UNSURE));
      } else if (this.astray > 6) {
        // phone may have been turned while the ball was out of sight, look all the way round
        let far = 0;
        let farAt = 0;
        for (let k = 0; k < 180; k++) {
          const alpha = (k / 180) * Math.PI * 2 - Math.PI;
          const v = agree(alpha);
          if (v > far) {
            far = v;
            farAt = alpha;
          }
        }
        this.farScore = far / grain;
        if (this.farScore >= ELSEWHERE) {
          by = farAt;
          this.astray = 0;
        }
      }
    }
    if (Math.abs(by) > 0.012) {
      // too far off to patch, flatten again at the real turn
      this.turn -= by;
      turned(flat, this.turn, this.slant, frame);
      ringWaves(frame, fre, fim);
    } else if (by !== 0) {
      this.turn -= by;
      for (let i = 0; i < RINGS; i++)
        for (let k = 0; k < ORDERS; k++) {
          const o = i * ORDERS + k;
          const m = k + ANGULAR_FROM;
          const c = Math.cos(m * by);
          const s = Math.sin(m * by);
          const fr = fre[o] as number;
          const fi = fim[o] as number;
          fre[o] = fr * c - fi * s;
          fim[o] = fr * s + fi * c;
        }
    }
    const keep = this.memory;
    const { picture } = this;
    for (let k = 0; k < picture.length; k++) picture[k] = (picture[k] as number) * keep + worth * (frame[k] as number);
    this.weight = this.weight * keep + worth;
    this.mean += (worth / this.weight) * (this.turn - this.mean);
    if (this.spin) return;
    this.recent.push({ re: Float64Array.from(fre), im: Float64Array.from(fim) });
    const due = this.recent.length > this.lag ? this.recent.shift() : null;
    const faded = keep ** this.lag;
    for (let k = 0; k < re.length; k++) {
      re[k] = (re[k] as number) * keep + (due ? (due.re[k] as number) * faded : 0);
      im[k] = (im[k] as number) * keep + (due ? (due.im[k] as number) * faded : 0);
    }
  }

  // debug picture of the sum, glow taken out and contrast stretched
  show(out: Uint8ClampedArray | Uint8Array) {
    const { picture } = this;
    const mid = SUM_SIDE / 2 - 0.5;
    const BINS = SUM_SIDE;
    const sums = new Float64Array(BINS + 2);
    const counts = new Float64Array(BINS + 2);
    for (let j = 0; j < SUM_SIDE; j++)
      for (let i = 0; i < SUM_SIDE; i++) {
        const r = Math.hypot(i - mid, j - mid);
        const b = Math.floor(r);
        const f = r - b;
        if (b + 1 >= BINS) continue;
        const v = picture[j * SUM_SIDE + i] as number;
        sums[b] = (sums[b] as number) + v * (1 - f);
        counts[b] = (counts[b] as number) + 1 - f;
        sums[b + 1] = (sums[b + 1] as number) + v * f;
        counts[b + 1] = (counts[b + 1] as number) + f;
      }
    const rim = SUM_SIDE / 2 / SUM_SPAN;
    const rest = new Float32Array(SUM_SIDE * SUM_SIDE);
    for (let j = 0; j < SUM_SIDE; j++)
      for (let i = 0; i < SUM_SIDE; i++) {
        const r = Math.hypot(i - mid, j - mid);
        const b = Math.floor(r);
        if (b + 1 >= BINS || r > rim * 1.02) continue;
        const f = r - b;
        const mean =
          ((sums[b] as number) / Math.max(1e-6, counts[b] as number)) * (1 - f) +
          ((sums[b + 1] as number) / Math.max(1e-6, counts[b + 1] as number)) * f;
        if (mean > 1e-6) rest[j * SUM_SIDE + i] = (picture[j * SUM_SIDE + i] as number) / mean - 1;
      }
    const pass = new Float32Array(SUM_SIDE * SUM_SIDE);
    for (let round = 0; round < 2; round++) {
      for (let j = 1; j < SUM_SIDE - 1; j++)
        for (let i = 1; i < SUM_SIDE - 1; i++) {
          const o = j * SUM_SIDE + i;
          pass[o] = ((rest[o - 1] as number) + (rest[o] as number) + (rest[o + 1] as number)) / 3;
        }
      for (let j = 1; j < SUM_SIDE - 1; j++)
        for (let i = 1; i < SUM_SIDE - 1; i++) {
          const o = j * SUM_SIDE + i;
          rest[o] = ((pass[o - SUM_SIDE] as number) + (pass[o] as number) + (pass[o + SUM_SIDE] as number)) / 3;
        }
    }
    let square = 0;
    let n = 0;
    for (let j = 0; j < SUM_SIDE; j++)
      for (let i = 0; i < SUM_SIDE; i++) {
        if (Math.hypot(i - mid, j - mid) > rim * 0.94) continue;
        square += (rest[j * SUM_SIDE + i] as number) ** 2;
        n++;
      }
    const gain = 127 / (2.6 * Math.sqrt(square / Math.max(1, n)) || 1);
    for (let k = 0; k < rest.length; k++) out[k] = 128 + (rest[k] as number) * gain;
  }

  // a slanted disc's middle isn't the middle of its flattened circle, (ex, ey) shifts it
  private ringsAt(ex: number, ey: number, out: Rings) {
    const { grid, picture } = this;
    const e2 = ex * ex + ey * ey;
    const g = Math.sqrt(Math.max(0, 1 - e2));
    const toPixel = SUM_SIDE / 2 / SUM_SPAN;
    const half = SUM_SIDE / 2 - 0.5;
    for (let i = 0; i < FINE_RINGS; i++) {
      const r = FINE_FROM + ((FINE_TO - FINE_FROM) * (i + 0.5)) / FINE_RINGS;
      for (let j = 0; j < FINE_AROUND; j++) {
        let sum = 0;
        for (let t = -0.25; t < 0.5; t += 0.5) {
          const th = ((j + t) / FINE_AROUND) * Math.PI * 2;
          const ux = r * Math.cos(th);
          const uy = r * Math.sin(th);
          const along = e2 > 0 ? (ux * ex + uy * ey) / e2 : 0;
          const px = ux - along * ex;
          const py = uy - along * ey;
          const w = 1 + ux * ex + uy * ey;
          sum += at(
            picture,
            half + ((ex + along * ex + g * px) / w) * toPixel,
            half + ((ey + along * ey + g * py) / w) * toPixel,
          );
        }
        grid[i * FINE_AROUND + j] = sum;
      }
    }
    ringsOf(grid, FINE_AROUND, out);
  }

  // rings at another slant than the sum was added at
  private slanted(slant: Slant) {
    const c = Math.cos(this.mean);
    const s = Math.sin(this.mean);
    const dx = slant.x - this.slant.x;
    const dy = slant.y - this.slant.y;
    // from the camera's frame to the sum's
    this.ringsAt(c * dx + s * dy, c * dy - s * dx, this.rings);
  }

  private get hand(): 1 | -1 | 0 {
    return this.spin > 0 ? 1 : this.spin < 0 ? -1 : 0;
  }

  // size where the waves are most even, searched fresh every time, walking gets stuck on early grain
  fit(slant: Slant): Fit | null {
    if (!(this.weight > 0)) return null;
    this.slanted(slant);
    const fits: number[] = [];
    for (let k = 0; k <= SIZES; k++) fits.push(evenOf(this.rings, BANDS, ringOf(SIZE_FROM + k * SIZE_STEP), this.hand));
    const even = Math.max(...fits);
    const top = fits.indexOf(even);
    const others = fits
      .map((_, k) => k)
      .filter(
        (k) =>
          Math.abs(k - top) > 1 &&
          (fits[k] as number) >= (fits[k - 1] ?? -1) &&
          (fits[k] as number) >= (fits[k + 1] ?? -1),
      )
      .sort((p, q) => (fits[q] as number) - (fits[p] as number))
      .slice(0, 2)
      .map((k) => SIZE_FROM + k * SIZE_STEP);
    // parabola top between steps
    const before = fits[top - 1];
    const after = fits[top + 1];
    const bend = before === undefined || after === undefined ? 0 : before - 2 * even + after;
    const by = bend < 0 ? (0.5 * ((before as number) - (after as number))) / bend : 0;
    return { slant, even, size: SIZE_FROM + (top + by) * SIZE_STEP, others };
  }

  // other sizes too, in heavy grain the best fit is often wrong and the checksum sorts it out
  readings({ slant, size, others }: Fit): WaveReading[] {
    this.slanted(slant);
    return [size, ...others].flatMap((size, n) => {
      const found = wavesOf(this.rings, BANDS, ringOf(size), this.hand);
      return found.turns.slice(0, n ? 2 : found.turns.length).flatMap((turn) => bitsOf(found, turn) ?? []);
    });
  }
}
