import { SPIN } from "../code/layout";
import { type Ball, findBall } from "./ball";
import { nearestId } from "./nearest";
import { grayFromRGBA } from "./picture";
import { FrameSum, flatten, rimOf, SUM_SIDE } from "./sum";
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
// max wrong bits out of 160, grain alone never got under 24 in 30 000 tries
const MAX_WRONG = 18;
// about a third of a second
const LAG = 10;
// half-light radius over the weighed rim, as drawn
const HALF_LIGHT = 1.086;
// grain alone is about 0.8
const WORTH_READING = 0.812;
const ORDER = [0, 1, 2, 3, 0, 1, 2, 4];
const TURNS_TAKEN = 3;
// frames before a spinning sum restarts, staggered, so one always holds about a second
const FRESH = 45;

export class ParticlePairReader {
  private readonly gap: number;
  // three spinning ones restarting in turn, one still and forgetful for full strength codes,
  // one spinning backwards for mirrored cameras
  private readonly sums: FrameSum[];
  // most even sum, seen() draws this one
  private best = 0;
  private readonly flat = new Float32Array(SUM_SIDE * SUM_SIDE);
  private readonly even = [0, 0, 0, 0, 0];
  private readonly age = [0, 0, 0];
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
      new FrameSum(0.8),
      new FrameSum(memory, -spin, LAG),
    ];
    this.stagger();
  }

  private stagger() {
    for (let k = 0; k < TURNS_TAKEN; k++) this.age[k] = Math.floor((k * FRESH) / TURNS_TAKEN);
  }

  /** Forgets everything, including a found id */
  reset() {
    for (const sum of this.sums) sum.clear();
    this.even.fill(0);
    this.stagger();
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

  private look(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, time: number): ScanStatus {
    const was = this.where;
    const found = findBall(grayFromRGBA(rgba, width, height, MAX_SIDE), this.where);
    this.where = found && { ...found.ball, scale: found.scale };
    if (!found) {
      if (++this.lost > LOST_FOR_GOOD) {
        for (const sum of this.sums) sum.clear();
        this.where = null;
      }
      return { kind: "searching" };
    }
    this.lost = 0;
    if (was) {
      // jumped or changed size, so the camera swung or it's another ball, start over
      const size = (found.ball.a * found.scale) / (was.a * was.scale);
      const moved = Math.hypot(
        found.ball.x * found.scale - was.x * was.scale,
        found.ball.y * found.scale - was.y * was.scale,
      );
      if (Math.abs(size - 1) > 0.12 || moved > 0.35 * was.a * was.scale) {
        for (const sum of this.sums) sum.clear();
        this.even.fill(0);
        this.stagger();
      }
    }
    this.frames++;
    if (!flatten(found.level, found.ball, 0, this.flat)) return { kind: "searching" };
    // again by the rim from its own light, steadier on real cameras
    const rim = rimOf(this.flat);
    if (rim && Math.abs(rim.radius / HALF_LIGHT - 1) < 0.2 && Math.hypot(rim.x, rim.y) < 0.15) {
      const { ball } = found;
      const k = rim.radius / HALF_LIGHT;
      const set = {
        x: ball.x + ball.a * rim.x + ball.b * rim.y,
        y: ball.y + ball.b * rim.x + ball.d * rim.y,
        a: ball.a * k,
        b: ball.b * k,
        d: ball.d * k,
      };
      flatten(found.level, set, 0, this.flat);
    }
    for (let k = 0; k < TURNS_TAKEN; k++) {
      this.age[k] = (this.age[k] as number) + 1;
      if ((this.age[k] as number) <= FRESH) continue;
      this.sums[k]!.clear();
      this.even[k] = 0;
      this.age[k] = 1;
    }
    for (const sum of this.sums) {
      sum.add(this.flat, time);
      if (sum.locked && sum.astray > ASTRAY_FOR_GOOD) {
        sum.clear();
        sum.add(this.flat, time);
      }
    }
    // one sum a frame, reading is the slow part
    const which = ORDER[(this.frames - 1) % ORDER.length] as number;
    const settled = this.sums[which]!.read(true);
    this.even[which] = settled?.even ?? 0;
    this.best = this.even.indexOf(Math.max(...this.even));
    // nearest id isn't free either, skip while it's all grain
    if (settled && settled.even > WORTH_READING) {
      // either half turn is possible, only the checksum can tell
      for (const reading of settled.readings) {
        for (const soft of [reading.bits, halfTurn(reading.bits)]) {
          const { id, wrong } = nearestId(soft);
          if (wrong <= MAX_WRONG) return { kind: "found", id, frames: this.frames };
        }
      }
    }
    return { kind: "reading", progress: Math.min(0.99, Math.max(0, (Math.max(...this.even) - 0.79) / 0.12)) };
  }
}
