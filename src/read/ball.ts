import { type Gray, shrink } from "./picture";

// finds the ball by weighing its light, dust has no clean rim to trace

// middle, and the symmetric matrix taking the unit disc to pixels
export interface Ball {
  x: number;
  y: number;
  a: number;
  b: number;
  d: number;
  // light around the ball, from the room or an LCD's own glow
  sky: number;
}

interface Blob {
  area: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

// 8-connected, union-find
function blobs(w: number, h: number, mask: Uint8Array): Blob[] {
  const labels = new Int32Array(w * h);
  const parent: number[] = [0];
  const find = (a: number) => {
    let root = a;
    while (parent[root] !== root) root = parent[root] as number;
    while (parent[a] !== root) {
      const next = parent[a] as number;
      parent[a] = root;
      a = next;
    }
    return root;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      let label = 0;
      const join = (other: number) => {
        if (!other) return;
        if (!label) label = other;
        else {
          const ra = find(label);
          const rb = find(other);
          if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
        }
      };
      if (x > 0) join(labels[i - 1] as number);
      if (y > 0) {
        join(labels[i - w] as number);
        if (x > 0) join(labels[i - w - 1] as number);
        if (x < w - 1) join(labels[i - w + 1] as number);
      }
      if (!label) {
        label = parent.length;
        parent.push(label);
      }
      labels[i] = label;
    }
  }
  const byRoot = new Map<number, Blob>();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const l = labels[y * w + x] as number;
      if (!l) continue;
      const root = find(l);
      const b = byRoot.get(root);
      if (!b) byRoot.set(root, { area: 1, minX: x, maxX: x, minY: y, maxY: y });
      else {
        b.area++;
        if (x < b.minX) b.minX = x;
        if (x > b.maxX) b.maxX = x;
        if (y < b.minY) b.minY = y;
        if (y > b.maxY) b.maxY = y;
      }
    }
  return [...byRoot.values()];
}

interface Rough {
  x: number;
  y: number;
  r: number;
  area: number;
}

// share of the picture surely darker than the ball
const GROUND = 0.4;

function roughBalls(img: Gray): Rough[] {
  const { small, scale } = shrink(img, 160);
  const { width: w, height: h, data } = small;
  const counts = new Uint32Array(256);
  for (let i = 0; i < data.length; i++) counts[data[i] as number] = (counts[data[i] as number] as number) + 1;
  // brightest 1% of the picture
  let bright = 255;
  for (let above = 0; bright > 0; bright--) {
    above += counts[bright] as number;
    if (above > data.length * 0.01) break;
  }
  // an LCD's black is grey in a lit room, so cut from there too, not just from zero
  let ground = 0;
  for (let below = 0; ground < 255; ground++) {
    below += counts[ground] as number;
    if (below >= data.length * GROUND) break;
  }
  const found: Rough[] = [];
  const cuts = [0.5, 0.3, 0.18].flatMap((share) => [bright * share, ground + (bright - ground) * share]);
  for (const cut of cuts) {
    const level = Math.max(10, cut);
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < data.length; i++) if ((data[i] as number) > level) mask[i] = 1;
    for (const b of blobs(w, h, mask)) {
      const bw = b.maxX - b.minX + 1;
      const bh = b.maxY - b.minY + 1;
      if (Math.min(bw, bh) < 8 || Math.max(bw, bh) / Math.min(bw, bh) > 1.9) continue;
      if (b.minX === 0 || b.minY === 0 || b.maxX === w - 1 || b.maxY === h - 1) continue;
      if (b.area / (bw * bh) < 0.45) continue;
      const x = ((b.minX + b.maxX + 1) / 2) * scale;
      const y = ((b.minY + b.maxY + 1) / 2) * scale;
      const r = ((bw + bh) / 4) * scale;
      if (found.some((f) => Math.hypot(f.x - x, f.y - y) < 0.3 * r && Math.abs(f.r - r) < 0.3 * r)) continue;
      found.push({ x, y, r, area: b.area * scale * scale });
    }
  }
  return found.sort((p, q) => q.area - p.area).slice(0, 5);
}

// in rim radii, sky is measured in the band past the window
const WINDOW = 1.3;
const SKY_FROM = 1.42;
const SKY_TO = 1.62;
// spread of the light along one axis, in rim radii, only roughly right, the code settles the size
export const SPREAD = 0.545;

function weigh(img: Gray, guess: Ball, rounds = 6): Ball | null {
  const { width, height, data } = img;
  let { x: cx, y: cy, a, b, d } = guess;
  const sky = new Uint32Array(256);
  let around = 0;
  for (let round = 0; round < rounds; round++) {
    const det = a * d - b * b;
    if (!(det > 1)) return null;
    const ia = d / det;
    const ib = -b / det;
    const id = a / det;
    const reachX = SKY_TO * Math.hypot(a, b);
    const reachY = SKY_TO * Math.hypot(b, d);
    // ball must be whole, its sky may run off the picture
    if (cx - reachX / SKY_TO < 1 || cy - reachY / SKY_TO < 1) return null;
    if (cx + reachX / SKY_TO > width - 1 || cy + reachY / SKY_TO > height - 1) return null;
    const x0 = Math.max(0, Math.floor(cx - reachX));
    const x1 = Math.min(width - 1, Math.ceil(cx + reachX));
    const y0 = Math.max(0, Math.floor(cy - reachY));
    const y1 = Math.min(height - 1, Math.ceil(cy + reachY));
    sky.fill(0);
    let skyCount = 0;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const rho2 = (ia * dx + ib * dy) ** 2 + (ib * dx + id * dy) ** 2;
        if (rho2 >= SKY_FROM * SKY_FROM && rho2 < SKY_TO * SKY_TO) {
          sky[data[y * width + x] as number] = (sky[data[y * width + x] as number] as number) + 1;
          skyCount++;
        }
      }
    if (skyCount < 40) return null;
    let dark = 0;
    for (let seen = 0; dark < 255; dark++) {
      seen += sky[dark] as number;
      if (seen >= skyCount / 2) break;
    }
    around = dark;
    let w = 0;
    let wx = 0;
    let wy = 0;
    let wxx = 0;
    let wxy = 0;
    let wyy = 0;
    let inner = 0;
    let innerCount = 0;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const rho2 = (ia * dx + ib * dy) ** 2 + (ib * dx + id * dy) ** 2;
        if (rho2 >= WINDOW * WINDOW) continue;
        const v = (data[y * width + x] as number) - dark;
        w += v;
        wx += v * dx;
        wy += v * dy;
        wxx += v * dx * dx;
        wxy += v * dx * dy;
        wyy += v * dy * dy;
        if (rho2 < 0.49) {
          inner += v;
          innerCount++;
        }
      }
    if (!(w > 0) || !(inner / Math.max(1, innerCount) > 10)) return null;
    const mx = wx / w;
    const my = wy / w;
    const sxx = wxx / w - mx * mx;
    const sxy = wxy / w - mx * my;
    const syy = wyy / w - my * my;
    if (!(sxx > 0 && syy > 0 && sxx * syy - sxy * sxy > 0)) return null;
    // matrix square root
    const root = Math.sqrt(sxx * syy - sxy * sxy);
    const t = Math.sqrt(sxx + syy + 2 * root);
    cx += mx;
    cy += my;
    a = (sxx + root) / t / SPREAD;
    b = sxy / t / SPREAD;
    d = (syy + root) / t / SPREAD;
  }
  // too slanted to read
  const mean = (a + d) / 2;
  const diff = Math.hypot((a - d) / 2, b);
  if ((mean - diff) / (mean + diff) < 0.5 || mean - diff < 12) return null;
  return { x: cx, y: cy, a, b, d, sky: around };
}

export interface Found {
  ball: Ball;
  // shrunk so the ball is about 100px in radius
  level: Gray;
  // full picture pixels per level pixel, `ball` is in level pixels
  scale: number;
}

// near is last frame's ball, tried first
export function findBall(img: Gray, near: (Ball & { scale: number }) | null = null): Found | null {
  if (near) {
    const level = near.scale === 1 ? img : shrinkBy(img, near.scale);
    const ball = weigh(level, near, 3);
    if (ball && Math.hypot(ball.x - near.x, ball.y - near.y) < 0.5 * near.a && Math.abs(ball.a / near.a - 1) < 0.25)
      return { ball, level, scale: near.scale };
  }
  for (const guess of roughBalls(img)) {
    const scale = Math.max(1, Math.round(guess.r / 100));
    const level = scale === 1 ? img : shrinkBy(img, scale);
    const ball = weigh(level, {
      x: guess.x / scale,
      y: guess.y / scale,
      a: guess.r / scale,
      b: 0,
      d: guess.r / scale,
      sky: 0,
    });
    if (ball) return { ball, level, scale };
  }
  return null;
}

function shrinkBy(img: Gray, scale: number): Gray {
  const w = Math.floor(img.width / scale);
  const h = Math.floor(img.height / scale);
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = 0; dy < scale; dy++)
        for (let dx = 0; dx < scale; dx++) sum += img.data[(y * scale + dy) * img.width + x * scale + dx] as number;
      data[y * w + x] = sum / (scale * scale);
    }
  return { width: w, height: h, data };
}
