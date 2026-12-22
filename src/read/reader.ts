import { SPIN } from "../code/layout";
import { type Ball, type Found, findBall } from "./ball";
import { nearestId } from "./nearest";
import { grayFromRGBA } from "./picture";
import { type Fit, FrameSum, flatten, rimOf, type Slant, SUM_SIDE } from "./sum";
import { halfTurn } from "./waves";

export type ScanStatus =
  | { kind: "searching" }
  /** `progress` is 0..1 toward a read */
  | { kind: "reading"; progress: number }
  /** `frames` counts frames with the ball in view before the id came out */
  | { kind: "found"; id: Uint8Array; frames: number };

export interface ReaderOptions {
  /** Min seconds between frames looked at */
  gap?: number;
  /** Share of the running sum kept per frame */
  memory?: number;
  /** Spin of the hidden code, radians a second */
  spin?: number;
}

// frames without the ball before the sums are dropped
const LOST_FOR_GOOD = 20;
// frames disagreeing with a locked sum before it's dropped, the ball shows another code now
const ASTRAY_FOR_GOOD = 24;
const MAX_SIDE = 960;
// min correlation and max wrong bits out of 160, grain alone never got over 0.735 in real recordings
const ALIKE = 0.775;
const MAX_WRONG = 22;
// about a third of a second
const LAG = 10;
// half-light radius over the weighed rim, as drawn
const HALF_LIGHT = 1.086;
// grain alone is about 0.83
const WORTH_READING = 0.84;
// one short sum leaves the room's light on, taking it off helps in a bright room but costs a little in a dark one
const LEFT_LIT = 2;
const TURNS_TAKEN = 4;
const LONG = 3;
// memory of the long sum
const PATIENT = 0.995;
// frames a new slant must stay likeliest before the long sum is redone with it, a wrong slant smears it
const SETTLED = 6;
const STILL = 4;
const MIRRORED = 5;
const ORDER = [0, 1, LONG, MIRRORED, 0, LEFT_LIT, LONG, STILL];
// frames before a spinning sum restarts, short ones staggered, so one always holds about a second
const FRESH = [45, 45, 45, 120];
const STAGGER = [0, 15, 30, 0];

// slants to try, a triangular net, smallest first
const NET = 0.02;
const SLANTS: readonly Slant[] = (() => {
  const net: Slant[] = [];
  for (let q = -8; q <= 8; q++)
    for (let r = -8; r <= 8; r++) {
      const x = NET * (q + r / 2);
      const y = NET * r * Math.sqrt(0.75);
      if (Math.hypot(x, y) < 0.125) net.push({ x, y });
    }
  return net.sort((p, q) => Math.hypot(p.x, p.y) - Math.hypot(q.x, q.y));
})();
const NEXT_TO = SLANTS.map((p) =>
  SLANTS.flatMap((q, k) => (q !== p && Math.hypot(p.x - q.x, p.y - q.y) < 1.1 * NET ? [k] : [])),
);
// slants tried a frame besides the likeliest, right next to it and further along the net
const NEAR_BY = 3;
const ELSEWHERE = 10;
// best slants decoded a frame
const READ = 6;
// how fast a slant's score follows, so one lucky frame doesn't win
const FOLLOW = 0.5;

// clipped pixels have lost the code, phones start out like this on a dark screen
const WHITE = 250;

// rim radii a frame, the finest waves smear by then
const SWINGING = 0.08;

// clipped and fast moving frames count less
function worthOf({ ball, level }: Found, moved: number): number {
  const { data, width, height } = level;
  const reach = 0.7 * Math.min(ball.a, ball.d);
  let white = 0;
  let count = 0;
  for (let y = Math.max(0, Math.ceil(ball.y - reach)); y < Math.min(height, ball.y + reach); y++)
    for (let x = Math.max(0, Math.ceil(ball.x - reach)); x < Math.min(width, ball.x + reach); x++) {
      if ((data[y * width + x] as number) >= WHITE) white++;
      count++;
    }
  const lost = (2 * white) / Math.max(1, count);
  // never 0, every frame of a scan can be like this
  return Math.max(0.03, (1 - lost) / (1 + (moved / SWINGING) ** 2));
}

export class ParticlePairReader {
  private readonly gap: number;
  // three spinning ones restarting in turn, a long one for weak codes, one still and forgetful
  // for full strength codes, one spinning backwards for mirrored cameras
  private readonly sums: FrameSum[];
  // most even sum, seen() draws this one
  private best = 0;
  private readonly flat = new Float32Array(SUM_SIDE * SUM_SIDE);
  // same frame, room light left on
  private readonly lit = new Float32Array(SUM_SIDE * SUM_SIDE);
  private readonly even = [0, 0, 0, 0, 0, 0];
  private readonly age = [0, 0, 0, 0];
  // running score of each slant, shared because the slant is the same in every sum
  private readonly did = new Float64Array(SLANTS.length);
  private likeliest = 0;
  private next = 1;
  // frames in a row the likeliest hasn't changed
  private held = 0;
  // the long sum's frames, and the slant they were added at
  private kept: { flat: Float32Array; time: number; worth: number }[] = [];
  private laid = 0;
  private frames = 0;
  private lost = 0;
  private where: (Ball & { scale: number }) | null = null;
  private last = Number.NEGATIVE_INFINITY;
  private status: ScanStatus = { kind: "searching" };

  constructor(options: ReaderOptions = {}) {
    this.gap = options.gap ?? 0.008;
    const memory = options.memory ?? 0.985;
    const spin = options.spin ?? SPIN;
    this.sums = [
      new FrameSum(memory, spin, LAG),
      new FrameSum(memory, spin, LAG),
      new FrameSum(memory, spin, LAG),
      new FrameSum(PATIENT, spin, LAG),
      new FrameSum(0.8),
      new FrameSum(memory, -spin, LAG),
    ];
    this.startOver();
  }

  private startOver() {
    this.did.fill(0);
    this.likeliest = 0;
    this.next = 1;
    this.held = 0;
    this.kept = [];
    this.laid = 0;
    for (const sum of this.sums) sum.clear(SLANTS[0]);
    this.even.fill(0);
    for (let k = 0; k < TURNS_TAKEN; k++) this.age[k] = STAGGER[k] as number;
  }

  /** Forgets everything, including a found id */
  reset() {
    this.startOver();
    this.frames = 0;
    this.lost = 0;
    this.where = null;
    this.last = Number.NEGATIVE_INFINITY;
    this.status = { kind: "searching" };
  }

  /** The sum so far as `SUM_SIDE` x `SUM_SIDE` grey bytes, null before any frame */
  seen(): Uint8ClampedArray | null {
    const sum = this.sums[this.best]!;
    if (!(sum.weight > 0)) return null;
    const out = new Uint8ClampedArray(SUM_SIDE * SUM_SIDE);
    sum.show(out);
    return out;
  }

  /** Feed one RGBA frame with its time in seconds, frames sooner than the gap are skipped */
  read(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, time: number): ScanStatus {
    if (this.status.kind === "found") return this.status;
    // clock stuck or going backwards, take every frame
    if (time > this.last && time - this.last < this.gap * 0.9) return this.status;
    this.last = time;
    this.status = this.look(rgba, width, height, time);
    return this.status;
  }

  private lay({ ball, level }: Found, sky: number, out: Float32Array): boolean {
    if (!flatten(level, { ...ball, sky }, 0, out)) return false;
    // again by the rim from its own light, steadier on real cameras
    const rim = rimOf(out);
    if (rim && Math.abs(rim.radius / HALF_LIGHT - 1) < 0.2 && Math.hypot(rim.x, rim.y) < 0.15) {
      const k = rim.radius / HALF_LIGHT;
      const set = {
        x: ball.x + ball.a * rim.x + ball.b * rim.y,
        y: ball.y + ball.b * rim.x + ball.d * rim.y,
        a: ball.a * k,
        b: ball.b * k,
        d: ball.d * k,
        sky,
      };
      flatten(level, set, 0, out);
    }
    return true;
  }

  // best first
  private fits(sum: FrameSum): Fit[] {
    const { did, likeliest } = this;
    const trying = new Set([likeliest]);
    const near = NEXT_TO[likeliest] as number[];
    for (let k = 0; k < NEAR_BY; k++) trying.add(near[(this.frames * NEAR_BY + k) % near.length] as number);
    for (let k = 0; k < ELSEWHERE; k++) {
      trying.add(this.next);
      this.next = (this.next + 1) % SLANTS.length;
    }
    const tried = [...trying].flatMap((at) => {
      const fit = sum.fit(SLANTS[at] as Slant);
      return fit ? [{ at, fit }] : [];
    });
    tried.sort((p, q) => q.fit.even - p.fit.even);
    const usual = tried[tried.length >> 1]?.fit.even ?? 0;
    for (const { at, fit } of tried) did[at] = (did[at] as number) + FOLLOW * (fit.even - usual - (did[at] as number));
    this.likeliest = did.indexOf(Math.max(...did));
    this.held = this.likeliest === likeliest ? this.held + 1 : 0;
    return tried.map((t) => t.fit);
  }

  private look(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, time: number): ScanStatus {
    const was = this.where;
    const found = findBall(grayFromRGBA(rgba, width, height, MAX_SIDE), this.where);
    this.where = found && { ...found.ball, scale: found.scale };
    if (!found) {
      if (++this.lost > LOST_FOR_GOOD) {
        this.startOver();
        this.where = null;
      }
      return { kind: "searching" };
    }
    this.lost = 0;
    let swing = 0;
    if (was) {
      // jumped or changed size, so the camera swung or it's another ball, start over
      const size = (found.ball.a * found.scale) / (was.a * was.scale);
      const moved = Math.hypot(
        found.ball.x * found.scale - was.x * was.scale,
        found.ball.y * found.scale - was.y * was.scale,
      );
      if (Math.abs(size - 1) > 0.12 || moved > 0.35 * was.a * was.scale) this.startOver();
      swing = moved / (was.a * was.scale);
    }
    this.frames++;
    if (!this.lay(found, found.ball.sky, this.flat)) return { kind: "searching" };
    this.lay(found, 0, this.lit);
    for (let k = 0; k < TURNS_TAKEN; k++) {
      this.age[k] = (this.age[k] as number) + 1;
      if ((this.age[k] as number) <= (FRESH[k] as number)) continue;
      this.sums[k]!.clear(SLANTS[this.likeliest]);
      this.even[k] = 0;
      this.age[k] = 1;
      if (k !== LONG) continue;
      this.kept = [];
      this.laid = this.likeliest;
    }
    const worth = worthOf(found, swing);
    this.kept.push({ flat: this.flat.slice(), time, worth });
    if (this.laid !== this.likeliest && this.held >= SETTLED) {
      this.laid = this.likeliest;
      const long = this.sums[LONG] as FrameSum;
      long.clear(SLANTS[this.laid]);
      // the newest is added below
      for (const { flat, time, worth } of this.kept.slice(0, -1)) long.add(flat, time, worth);
    }
    for (const sum of this.sums) {
      const flat = sum === this.sums[LEFT_LIT] ? this.lit : this.flat;
      sum.add(flat, time, worth);
      if (sum.locked && sum.astray > ASTRAY_FOR_GOOD) {
        sum.clear(SLANTS[this.likeliest]);
        sum.add(flat, time, worth);
      }
    }
    // one sum a frame, reading is the slow part
    const which = ORDER[(this.frames - 1) % ORDER.length] as number;
    const sum = this.sums[which] as FrameSum;
    const fits = this.fits(sum);
    this.even[which] = fits[0]?.even ?? 0;
    this.best = this.even.indexOf(Math.max(...this.even));
    for (const fit of fits.slice(0, READ)) {
      // nearest id isn't free either, skip while it's all grain
      if (fit.even < WORTH_READING) break;
      for (const reading of sum.readings(fit)) {
        // either half turn is possible, only the checksum can tell
        for (const soft of [reading.bits, halfTurn(reading.bits)]) {
          const { id, wrong, like } = nearestId(soft);
          if (like >= ALIKE && wrong <= MAX_WRONG) return { kind: "found", id, frames: this.frames };
        }
      }
    }
    return { kind: "reading", progress: Math.min(0.99, Math.max(0, (Math.max(...this.even) - 0.82) / 0.12)) };
  }
}
