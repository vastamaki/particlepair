import { ballLight } from "../render/ball";
import { EVEN_BLUR, EVEN_FROM, EVEN_MOST, EVEN_REACH, EVEN_SIDE, EVEN_TO } from "../render/even";
import { bakeField, FIELD_SIZE, FIELD_SPAN } from "../render/field";
import type { Look } from "../render/look";
import { type Hand, hand, STILL } from "./hand";

// fake phone camera looking at the ball, runs on the CPU, for tests

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const encode = (v: number) => {
  const c = Math.min(1, Math.max(0, v));
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
};

export interface Dust {
  /** Sparks lit at once */
  lit: number;
  /** Seconds a spark stays lit, Infinity means they never change */
  pulse: number;
  spin: number;
  depth: number;
  /** Share of the dust's clumps the drawing takes out, see render/even.ts */
  even: number;
  /** Share of sparks that are glints, and the share of light they give */
  glints: { sparks: number; light: number };
  colours: readonly (readonly [number, number, number])[];
}

export function dustOf(look: Look, strength = 1): Dust {
  return {
    lit: Math.round((look.clouds[0].count + look.clouds[1].count) * Math.min(1, look.lit)),
    pulse: look.lit < 1 ? look.lit * look.life : Number.POSITIVE_INFINITY,
    spin: look.spin,
    depth: Math.min(0.9, look.depth * strength),
    even: look.even,
    glints: look.glints,
    colours: look.palette
      ? look.palette.flatMap(([rgb, share]) => Array.from({ length: Math.round(share * 20) }, () => rgb))
      : [[0.35, 0.65, 1]],
  };
}

export interface Shot {
  width: number;
  height: number;
  /** Ball radius in px with the hand at rest */
  radius: number;
  /** Focal length and blur sigma, both in px */
  focal: number;
  blur: number;
  /** Shutter time in seconds */
  exposure: number;
  turn: number;
  /** Screen turned away from the camera, up or down and sideways, radians */
  tilt: { x: number; y: number };
  /** Glare plus room light, and sensor noise, where 1 is white */
  veil: number;
  noise: number;
  /** Brightness of the ball's middle, where 1 is white, lower in a bright room */
  level: number;
  /** Peak of a window mirrored in the screen, where 1 is white */
  window: number;
  /** Brightness of the room around the screen */
  wall: number;
  /** Colour at half resolution, like video */
  chromaHalved: boolean;
  mirrored?: boolean;
  hand: Hand;
}

export const SHOT: Shot = {
  width: 640,
  height: 480,
  radius: 170,
  focal: 620,
  blur: 1.1,
  exposure: 1 / 60,
  turn: 0.4,
  tilt: { x: 0, y: 0 },
  veil: 0.02,
  noise: 0.006,
  level: 0.42,
  window: 0,
  wall: 0,
  chromaHalved: true,
  hand: STILL,
};

/** An LCD in different light, its black turns grey and the camera closes down */
export const ROOMS = {
  dark: {},
  office: { veil: 0.1, level: 0.3 },
  bright: { veil: 0.2, level: 0.2 },
  "bright with a wall behind": { veil: 0.2, level: 0.2, wall: 0.7 },
} as const satisfies Record<string, Partial<Shot>>;

// bilinear with wrap, same as the GPU sampler
function fieldAtPoint(field: Float32Array, u: number, v: number) {
  const fx = (u / FIELD_SPAN) * FIELD_SIZE - 0.5;
  const fy = (v / FIELD_SPAN) * FIELD_SIZE - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const ax = fx - x0;
  const ay = fy - y0;
  const wrap = (i: number) => ((i % FIELD_SIZE) + FIELD_SIZE) % FIELD_SIZE;
  const row0 = wrap(y0) * FIELD_SIZE;
  const row1 = wrap(y0 + 1) * FIELD_SIZE;
  const c0 = wrap(x0);
  const c1 = wrap(x0 + 1);
  return (
    field[row0 + c0]! * (1 - ax) * (1 - ay) +
    field[row0 + c1]! * ax * (1 - ay) +
    field[row1 + c0]! * (1 - ax) * ay +
    field[row1 + c1]! * ax * ay
  );
}

function projector(shot: Shot, pose: ReturnType<ReturnType<typeof hand>>, turn: number) {
  const { focal, width, height } = shot;
  // distance in ball radii that gives the ball its radius in the picture
  const distance = focal / (shot.radius * pose.scale);
  const angle = turn + pose.roll;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const tiltX = shot.tilt.x + pose.tiltX;
  const tiltY = shot.tilt.y + pose.tiltY;
  const cx = Math.cos(tiltX);
  const sx = Math.sin(tiltX);
  const cy = Math.cos(tiltY);
  const sy = Math.sin(tiltY);
  const flip = shot.mirrored ? -1 : 1;
  const ox = width / 2 + pose.dx * width;
  const oy = height / 2 + pose.dy * width;
  return (u: number, v: number): [number, number] => {
    const x0 = c * u - s * v;
    const y0 = s * u + c * v;
    const y1 = cx * y0;
    const z1 = sx * y0;
    const x2 = cy * x0 + sy * z1;
    const z2 = -sy * x0 + cy * z1;
    const k = focal / (distance + z2);
    return [ox + flip * k * x2, oy + k * y1];
  };
}

// render/even.ts on the CPU
function evener() {
  const n = EVEN_SIDE;
  const shown = new Float32Array(n * n);
  const meant = new Float32Array(n * n);
  const patch = new Float32Array(n * n).fill(1);
  const pass = new Float32Array(n * n);
  const kernel = Array.from({ length: 11 }, (_, i) => Math.exp(-0.5 * ((i - 5) / EVEN_BLUR) ** 2));
  const all = kernel.reduce((sum, w) => sum + w, 0);
  const clampCell = (i: number) => Math.min(n - 1, Math.max(0, i));
  const blur = (g: Float32Array) => {
    for (const [from, to, dx, dy] of [
      [g, pass, 1, 0],
      [pass, g, 0, 1],
    ] as const)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          let sum = 0;
          for (let i = -5; i <= 5; i++)
            sum += kernel[i + 5]! * from[clampCell(y + i * dy) * n + clampCell(x + i * dx)]!;
          to[y * n + x] = sum / all;
        }
  };
  const cell = (u: number) => ((u / EVEN_REACH + 1) / 2) * n - 0.5;
  const radiusAt = (x: number, y: number) => Math.hypot((x + 0.5) * 2 - n, (y + 0.5) * 2 - n) * (EVEN_REACH / n);
  return {
    look(
      pool: readonly Spark[],
      light: (one: Spark) => [number, number, number],
      code: (u: number, v: number) => number,
    ) {
      shown.fill(0);
      for (const one of pool) {
        const [u, v, l] = light(one);
        const x = Math.floor(cell(u));
        const y = Math.floor(cell(v));
        if (x < 0 || y < 0 || x + 1 >= n || y + 1 >= n) continue;
        const ax = cell(u) - x;
        const ay = cell(v) - y;
        const o = y * n + x;
        shown[o] = shown[o]! + l * (1 - ax) * (1 - ay);
        shown[o + 1] = shown[o + 1]! + l * ax * (1 - ay);
        shown[o + n] = shown[o + n]! + l * (1 - ax) * ay;
        shown[o + n + 1] = shown[o + n + 1]! + l * ax * ay;
      }
      const at = (i: number) => (((i + 0.5) / n) * 2 - 1) * EVEN_REACH;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) meant[y * n + x] = ballLight(radiusAt(x, y)) * code(at(x), at(y));
      blur(shown);
      blur(meant);
      const rings = [shown, meant].map(() => new Float64Array(n));
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const ring = Math.floor((radiusAt(x, y) / EVEN_REACH) * (n / 2));
          rings[0]![ring] = rings[0]![ring]! + shown[y * n + x]!;
          rings[1]![ring] = rings[1]![ring]! + meant[y * n + x]!;
        }
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const o = y * n + x;
          const r = radiusAt(x, y);
          const ring = Math.floor((r / EVEN_REACH) * (n / 2));
          const t = Math.min(1, Math.max(0, (r - EVEN_FROM) / (EVEN_TO - EVEN_FROM)));
          const part = 1 - t * t * (3 - 2 * t);
          const want = (meant[o]! * rings[0]![ring]!) / Math.max(1e-9, rings[1]![ring]!) / Math.max(1e-9, shown[o]!);
          patch[o] = 1 + part * (Math.min(EVEN_MOST, Math.max(1 / EVEN_MOST, want)) - 1);
        }
    },
    at(u: number, v: number) {
      const x = Math.floor(cell(u));
      const y = Math.floor(cell(v));
      if (x < 0 || y < 0 || x + 1 >= n || y + 1 >= n) return 1;
      const ax = cell(u) - x;
      const ay = cell(v) - y;
      const o = y * n + x;
      return (
        patch[o]! * (1 - ax) * (1 - ay) +
        patch[o + 1]! * ax * (1 - ay) +
        patch[o + n]! * (1 - ax) * ay +
        patch[o + n + 1]! * ax * ay
      );
    },
  };
}

interface Spark {
  r: number;
  a: number;
  w: number;
  colour: readonly [number, number, number];
  from: number;
  lasts: number;
}

/** `frame(t)` is the picture at t seconds, `truth(t)` is where the ball really was, null bits means no code */
export function dustCamera(bits: ArrayLike<number> | null, dust: Dust, shot: Shot = SHOT, seed = 1) {
  const field = bakeField(bits, dust.depth);
  const random = rng(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
  const poseAt = hand(shot.hand, seed);
  const { width, height } = shot;
  // inverse CDF, so spark radii follow the ball's light
  const STEPS = 512;
  const cdf = new Float64Array(STEPS + 1);
  for (let i = 0; i < STEPS; i++) cdf[i + 1] = cdf[i]! + ballLight((i + 0.5) / STEPS) * (i + 0.5);
  const radiusOf = (p: number) => {
    const want = p * cdf[STEPS]!;
    let lo = 0;
    let hi = STEPS;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cdf[mid]! <= want) lo = mid;
      else hi = mid;
    }
    return (lo + (want - cdf[lo]!) / Math.max(1e-12, cdf[lo + 1]! - cdf[lo]!)) / STEPS;
  };
  const { sparks, light } = dust.glints;
  const bright = sparks > 0 ? light / sparks : 1;
  const dim = sparks > 0 ? (1 - light) / (1 - sparks) : 1;
  const planes = [0, 1, 2].map(() => new Float32Array(width * height));
  const scratch = new Float32Array(width * height);
  const kernel = (() => {
    const r = Math.max(1, Math.ceil(shot.blur * 2.5));
    const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / Math.max(0.05, shot.blur)) ** 2));
    const sum = k.reduce((a, b) => a + b, 0);
    return { r, k: k.map((v) => v / sum) };
  })();
  const blurPlane = (plane: Float32Array) => {
    const { r, k } = kernel;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += k[i + r]! * plane[y * width + Math.min(width - 1, Math.max(0, x + i))]!;
        scratch[y * width + x] = sum;
      }
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += k[i + r]! * scratch[Math.min(height - 1, Math.max(0, y + i)) * width + x]!;
        plane[y * width + x] = sum;
      }
  };
  const pool: Spark[] = [];
  let born = 0;
  const spark = (from: number): Spark => {
    return {
      r: radiusOf(random()),
      a: random() * Math.PI * 2,
      w: random() < sparks ? bright : dim,
      colour: dust.colours[Math.floor(random() * dust.colours.length)]!,
      from,
      lasts: dust.pulse * (0.77 + 0.46 * random()),
    };
  };
  const fade = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  // same fade in and out as the shaders
  const alight = (one: Spark, now: number) => {
    if (!Number.isFinite(one.lasts)) return 1;
    const x = (now - one.from) / one.lasts;
    return x <= 0 || x >= 1 ? 0 : (fade(x / 0.3) * (1 - fade((x - 0.7) / 0.3))) / 0.7;
  };
  // inner shells drift faster
  const spot = (one: Spark, now: number): [number, number] => {
    const angle = one.a + (0.15 / (0.22 + one.r)) * now;
    return [one.r * Math.cos(angle), one.r * Math.sin(angle)];
  };
  // the code rotates separately from the sparks
  const codeAt = (u: number, v: number, now: number) => {
    const c = Math.cos(dust.spin * now);
    const s = Math.sin(dust.spin * now);
    return fieldAtPoint(field, u * c + v * s, v * c - u * s);
  };
  const evenAt = dust.even > 0 ? evener() : null;
  // set on the first frame, like auto exposure
  let gain = 0;
  return {
    truth(time: number) {
      const pose = poseAt(time);
      const [x, y] = projector(shot, pose, shot.turn)(0, 0);
      return { x, y, radius: shot.radius * pose.scale, pose };
    },
    frame(time: number): Uint8ClampedArray {
      for (const plane of planes) plane.fill(0);
      const open = projector(shot, poseAt(time), shot.turn);
      const shut = projector(shot, poseAt(time + shot.exposure), shot.turn);
      const until = time + shot.exposure;
      if (Number.isFinite(dust.pulse)) {
        if (pool.length === 0) born = time - dust.pulse * 1.3;
        const rate = dust.lit / dust.pulse;
        const fresh = Math.round(rate * (until - born));
        for (let i = 0; i < fresh; i++) pool.push(spark(born + random() * (until - born)));
        born = until;
        let kept = 0;
        for (const one of pool) if (one.from + one.lasts > time) pool[kept++] = one;
        pool.length = kept;
      } else if (pool.length === 0) for (let i = 0; i < dust.lit; i++) pool.push(spark(Number.NEGATIVE_INFINITY));
      evenAt?.look(
        pool,
        (one) => [...spot(one, time), one.w * alight(one, time) * codeAt(...spot(one, time), time)],
        (u, v) => codeAt(u, v, time),
      );
      for (const one of pool) {
        const when = random();
        const now = time + when * shot.exposure;
        const seen = alight(one, now);
        if (seen === 0) continue;
        const [u, v] = spot(one, now);
        const patch = evenAt ? 1 + dust.even * (evenAt.at(u, v) - 1) : 1;
        const w = codeAt(u, v, now) * one.w * seen * patch;
        const [x0, y0] = open(u, v);
        const [x1, y1] = shut(u, v);
        const x = x0 + when * (x1 - x0) - 0.5;
        const y = y0 + when * (y1 - y0) - 0.5;
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        if (xi < 0 || yi < 0 || xi + 1 >= width || yi + 1 >= height) continue;
        const ax = x - xi;
        const ay = y - yi;
        const colour = one.colour;
        const o = yi * width + xi;
        for (let c = 0; c < 3; c++) {
          const plane = planes[c]!;
          const l = w * colour[c]!;
          plane[o] = plane[o]! + l * (1 - ax) * (1 - ay);
          plane[o + 1] = plane[o + 1]! + l * ax * (1 - ay);
          plane[o + width] = plane[o + width]! + l * (1 - ax) * ay;
          plane[o + width + 1] = plane[o + width + 1]! + l * ax * ay;
        }
      }
      for (const plane of planes) blurPlane(plane);
      if (!gain) {
        // expose so the ball's middle is at the asked level
        let most = 0;
        const [mx, my] = open(0, 0);
        for (let dy = -6; dy <= 6; dy++)
          for (let dx = -6; dx <= 6; dx++) {
            const o = Math.round(my + dy) * width + Math.round(mx + dx);
            most += (planes[0]![o] ?? 0) + (planes[1]![o] ?? 0) + (planes[2]![o] ?? 0);
          }
        gain = shot.level / Math.max(1e-9, most / (169 * 3));
      }
      const out = new Uint8ClampedArray(width * height * 4);
      const half = shot.chromaHalved;
      // light from the room at a pixel
      const stray = (x: number, y: number) => {
        if (shot.wall && (x < width * 0.05 || y < height * 0.05)) return shot.wall;
        if (!shot.window) return shot.veil;
        const across = (x / width - 0.36) / 0.16;
        const down = (y / height - 0.34) / 0.22;
        return shot.veil + shot.window * Math.exp(-(across * across + down * down));
      };
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const o = y * width + x;
          let r = planes[0]![o]! * gain;
          let g = planes[1]![o]! * gain;
          let b = planes[2]![o]! * gain;
          if (half) {
            // colour from the 2×2 block, brightness from the pixel
            const bo = (y & ~1) * width + (x & ~1);
            const dx = x + 1 < width ? 1 : 0;
            const dy = y + 1 < height ? width : 0;
            const mean = (plane: Float32Array) =>
              (plane[bo]! + plane[bo + dx]! + plane[bo + dy]! + plane[bo + dx + dy]!) * 0.25 * gain;
            const br = mean(planes[0]!);
            const bg = mean(planes[1]!);
            const bb = mean(planes[2]!);
            const lum = (r + g + b) / 3;
            const blockLum = (br + bg + bb) / 3;
            r = lum + (br - blockLum);
            g = lum + (bg - blockLum);
            b = lum + (bb - blockLum);
          }
          const values = [r, g, b];
          const more = stray(x, y);
          for (let c = 0; c < 3; c++) {
            const l = Math.max(0, values[c]!) + more;
            out[o * 4 + c] = encode(l + (shot.noise + 0.02 * Math.sqrt(l)) * gauss());
          }
          out[o * 4 + 3] = 255;
        }
      return out;
    },
  };
}
