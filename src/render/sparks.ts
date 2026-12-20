import type { Cloud } from "./look";

// 8 floats per spark, placed evenly shell by shell since random placement
// clumps and that adds noise for the reader

export const SHELLS = 48;
export const FLOATS = 8;

function mulberry(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SparkSet {
  data: Float32Array;
  clouds: { first: number; count: number; size: number; share: number }[];
  total: number;
}

export function buildSparks(quality: number, look: readonly [Cloud, Cloud]): SparkSet {
  const random = mulberry(11);
  const counts = look.map((c) => Math.max(1000, Math.round(c.count * quality)));
  const total = counts[0]! + counts[1]!;
  const data = new Float32Array(total * FLOATS);
  const clouds: SparkSet["clouds"] = [];
  let at = 0;
  look.forEach((cloud, c) => {
    const n = counts[c]!;
    const first = at;
    const shells: number[][] = Array.from({ length: SHELLS }, () => []);
    for (let i = 0; i < n; i++) {
      const w = random();
      const sx = random();
      const rho = Math.cbrt(w) * (0.4 + 0.58 * sx);
      shells[Math.min(SHELLS - 1, Math.floor(rho * SHELLS))]!.push(w, sx);
    }
    for (const shell of shells) {
      const m = shell.length / 2;
      const rows = Math.max(1, Math.round(Math.sqrt(m / 2)));
      let placed = 0;
      for (let row = 0; row < rows; row++) {
        const inRow = Math.round(((row + 1) * m) / rows) - Math.round((row * m) / rows);
        const off = random();
        for (let k = 0; k < inRow; k++, placed++) {
          const o = at++ * FLOATS;
          data[o] = Math.min(0.999999, (row + random()) / rows);
          data[o + 1] = ((k + random()) / inRow + off) % 1;
          data[o + 2] = random();
          data[o + 3] = shell[2 * placed]!;
          data[o + 4] = shell[2 * placed + 1]!;
          data[o + 5] = random();
          data[o + 6] = random();
          data[o + 7] = random();
        }
      }
    }
    clouds.push({ first, count: n, size: cloud.size, share: cloud.share });
  });
  return { data, clouds, total };
}
