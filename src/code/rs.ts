// Reed–Solomon over GF(2^8) (primitive polynomial 0x11d, first consecutive root α^0), with
// errors-and-erasures decoding: Berlekamp–Massey on Forney syndromes, Chien search, then
// Forney's formula. Polynomials are arrays with the highest degree first.

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255] as number;
}

const mod255 = (n: number) => ((n % 255) + 255) % 255;
const gfMul = (a: number, b: number) =>
  a === 0 || b === 0 ? 0 : (EXP[(LOG[a] as number) + (LOG[b] as number)] as number);
const gfDiv = (a: number, b: number) => {
  if (b === 0) throw new RangeError("division by zero");
  return a === 0 ? 0 : (EXP[mod255((LOG[a] as number) - (LOG[b] as number))] as number);
};
const gfPow = (x: number, power: number) => EXP[mod255((LOG[x] as number) * power)] as number;
const gfInv = (x: number) => EXP[255 - (LOG[x] as number)] as number;

const polyScale = (p: number[], x: number) => p.map((c) => gfMul(c, x));
function polyAdd(p: number[], q: number[]) {
  const r = new Array<number>(Math.max(p.length, q.length)).fill(0);
  for (let i = 0; i < p.length; i++) r[i + r.length - p.length] = p[i] as number;
  for (let i = 0; i < q.length; i++)
    r[i + r.length - q.length] = (r[i + r.length - q.length] as number) ^ (q[i] as number);
  return r;
}
function polyMul(p: number[], q: number[]) {
  const r = new Array<number>(p.length + q.length - 1).fill(0);
  for (let j = 0; j < q.length; j++) {
    for (let i = 0; i < p.length; i++) r[i + j] = (r[i + j] as number) ^ gfMul(p[i] as number, q[j] as number);
  }
  return r;
}
function polyEval(p: ArrayLike<number>, x: number) {
  let y = p[0] as number;
  for (let i = 1; i < p.length; i++) y = gfMul(y, x) ^ (p[i] as number);
  return y;
}
function polyDivRemainder(dividend: number[], divisor: number[]) {
  const out = dividend.slice();
  for (let i = 0; i < dividend.length - (divisor.length - 1); i++) {
    const coef = out[i] as number;
    if (coef === 0) continue;
    for (let j = 1; j < divisor.length; j++) {
      if (divisor[j] !== 0) out[i + j] = (out[i + j] as number) ^ gfMul(divisor[j] as number, coef);
    }
  }
  return out.slice(out.length - (divisor.length - 1));
}

const generators = new Map<number, number[]>();
function generator(nsym: number) {
  let g = generators.get(nsym);
  if (!g) {
    g = [1];
    for (let i = 0; i < nsym; i++) g = polyMul(g, [1, gfPow(2, i)]);
    generators.set(nsym, g);
  }
  return g;
}

/** Appends `nsym` parity bytes to `data`. */
export function rsEncode(data: Uint8Array, nsym: number): Uint8Array {
  if (data.length + nsym > 255) throw new RangeError("codeword longer than 255");
  const g = generator(nsym);
  const work = new Uint8Array(data.length + nsym);
  work.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = work[i] as number;
    if (coef === 0) continue;
    for (let j = 1; j < g.length; j++) work[i + j] = (work[i + j] as number) ^ gfMul(g[j] as number, coef);
  }
  work.set(data);
  return work;
}

function syndromes(msg: Uint8Array, nsym: number) {
  const s = [0];
  for (let i = 0; i < nsym; i++) s.push(polyEval(msg, gfPow(2, i)));
  return s;
}

function errataLocator(coefPositions: number[]) {
  let loc = [1];
  for (const p of coefPositions) loc = polyMul(loc, polyAdd([1], [gfPow(2, p), 0]));
  return loc;
}

function correctErrata(msg: Uint8Array, synd: number[], positions: number[]) {
  const coefPos = positions.map((p) => msg.length - 1 - p);
  const loc = errataLocator(coefPos);
  const evaluator = polyDivRemainder(polyMul(synd.slice().reverse(), loc), [
    1,
    ...new Array(loc.length).fill(0),
  ]).reverse();
  const X = coefPos.map((p) => gfPow(2, p));
  const out = msg.slice();
  for (let i = 0; i < X.length; i++) {
    const xi = X[i] as number;
    const xiInv = gfInv(xi);
    let locPrime = 1;
    for (let j = 0; j < X.length; j++) if (j !== i) locPrime = gfMul(locPrime, 1 ^ gfMul(xiInv, X[j] as number));
    if (locPrime === 0) return null;
    const y = gfMul(xi, polyEval(evaluator.slice().reverse(), xiInv));
    const at = positions[i] as number;
    out[at] = (out[at] as number) ^ gfDiv(y, locPrime);
  }
  return out;
}

function errorLocator(synd: number[], nsym: number, eraseCount: number) {
  let loc = [1];
  let old = [1];
  const shift = synd.length > nsym ? synd.length - nsym : 0;
  for (let i = 0; i < nsym - eraseCount; i++) {
    // the Forney syndromes already have the erasures taken out
    const k = i + shift;
    let delta = synd[k] as number;
    for (let j = 1; j < loc.length; j++) delta ^= gfMul(loc[loc.length - 1 - j] as number, synd[k - j] as number);
    old = [...old, 0];
    if (delta !== 0) {
      if (old.length > loc.length) {
        const next = polyScale(old, delta);
        old = polyScale(loc, gfInv(delta));
        loc = next;
      }
      loc = polyAdd(loc, polyScale(old, delta));
    }
  }
  while (loc.length && loc[0] === 0) loc.shift();
  const errs = loc.length - 1;
  if (errs * 2 + eraseCount > nsym) return null;
  return loc;
}

function findErrors(locReversed: number[], n: number) {
  const errs = locReversed.length - 1;
  const found: number[] = [];
  for (let i = 0; i < n; i++) if (polyEval(locReversed, gfPow(2, i)) === 0) found.push(n - 1 - i);
  return found.length === errs ? found : null;
}

function forneySyndromes(synd: number[], erasures: number[], n: number) {
  const f = synd.slice(1);
  for (const p of erasures) {
    const x = gfPow(2, n - 1 - p);
    for (let j = 0; j < f.length - 1; j++) f[j] = gfMul(f[j] as number, x) ^ (f[j + 1] as number);
  }
  return f;
}

/**
 * Corrects a codeword in place of a copy. `erasures` are byte positions known to be unreliable.
 * Corrects e errors and E erasures when 2e + E ≤ nsym. Returns the data bytes, or null.
 */
export function rsDecode(codeword: Uint8Array, nsym: number, erasures: number[] = []): Uint8Array | null {
  if (erasures.length > nsym) return null;
  let msg = codeword.slice();
  for (const p of erasures) msg[p] = 0;
  let synd = syndromes(msg, nsym);
  if (synd.every((s) => s === 0)) return msg.slice(0, msg.length - nsym);
  const fsynd = forneySyndromes(synd, erasures, msg.length);
  const loc = errorLocator(fsynd, nsym, erasures.length);
  if (!loc) return null;
  const errors = findErrors(loc.slice().reverse(), msg.length);
  if (!errors) return null;
  const fixed = correctErrata(msg, synd, [...erasures, ...errors]);
  if (!fixed) return null;
  msg = fixed;
  synd = syndromes(msg, nsym);
  if (synd.some((s) => s !== 0)) return null;
  return msg.slice(0, msg.length - nsym);
}
