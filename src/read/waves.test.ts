import { expect, test } from "bun:test";
import { encodeFrame, frameBits, ID_BYTES, toBase64Url } from "../code/frame";
import { fieldAt, TWIST, WAVES_INNER, WAVES_OUTER } from "../code/layout";
import { rng } from "../testing/camera";
import { nearestId } from "./nearest";
import { bitsOf, halfTurn, makeRings, ringsOf, wavesOf } from "./waves";

const COUNT = 60;
const AROUND = 96;

// code plus grain, and a gradient like an LCD seen from the side gives
function rings(bits: ArrayLike<number>, slope: number) {
  const random = rng(9);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const radius = new Float32Array(COUNT * AROUND);
  const angle = new Float32Array(COUNT * AROUND);
  for (let k = 0; k < radius.length; k++) {
    radius[k] = WAVES_INNER + ((WAVES_OUTER - WAVES_INNER) * (Math.floor(k / AROUND) + 0.5)) / COUNT;
    angle[k] = ((k % AROUND) / AROUND) * 2 * Math.PI;
  }
  const code = new Float32Array(radius.length);
  fieldAt(bits, radius, angle, code);
  const grid = code.map((v, k) => {
    const x = (Math.floor(k / AROUND) + 0.5) / COUNT;
    const tilted = Math.cos(2 * (angle[k]! - TWIST * x)) * Math.cos(Math.PI * x);
    return 1 + 0.005 * (v + 2.5 * gauss() + slope * tilted);
  });
  const out = makeRings(COUNT);
  ringsOf(grid, AROUND, out);
  return out;
}

test("one wave far stronger than the code can be doesn't drown the rest", () => {
  const id = Uint8Array.from({ length: ID_BYTES }, (_, i) => 37 * i + 5);
  const read = (slope: number) => {
    const found = wavesOf(rings(frameBits(encodeFrame(id)), slope), COUNT, (band) => band, 1);
    const best = found.turns
      .flatMap((turn) => bitsOf(found, turn) ?? [])
      .flatMap(({ bits }) => [nearestId(bits), nearestId(halfTurn(bits))])
      .sort((p, q) => q.like - p.like)[0]!;
    return { even: found.even, like: best.like, id: toBase64Url(best.id) };
  };
  const plain = read(0);
  const sloping = read(2);
  expect(plain.id).toBe(toBase64Url(id));
  expect(sloping.id).toBe(toBase64Url(id));
  expect(sloping.even).toBeGreaterThan(plain.even - 0.02);
  expect(sloping.like).toBeGreaterThan(plain.like - 0.03);
});
