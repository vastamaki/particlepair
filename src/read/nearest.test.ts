import { expect, test } from "bun:test";
import { CODE_BITS, encodeFrame, frameBits, ID_BYTES, toBase64Url } from "../code/frame";
import { rng } from "../testing/camera";
import { nearestId } from "./nearest";

const random = rng(77);
const id = () => Uint8Array.from({ length: ID_BYTES }, () => Math.floor(random() * 256));
const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

test("a clean word gives its id with nothing wrong", () => {
  for (let i = 0; i < 20; i++) {
    const want = id();
    const found = nearestId(frameBits(encodeFrame(want)));
    expect(toBase64Url(found.id)).toBe(toBase64Url(want));
    expect(found.wrong).toBe(0);
  }
});

test("a word in grain that turns one bit in nine gives its id", () => {
  let right = 0;
  let flipped = 0;
  const runs = 200;
  for (let run = 0; run < runs; run++) {
    const want = id();
    const soft = Float32Array.from(frameBits(encodeFrame(want)), (bit) => bit + 0.8 * gauss());
    for (let i = 0; i < CODE_BITS; i++) if (soft[i]! > 0 !== frameBits(encodeFrame(want))[i]! > 0) flipped++;
    const found = nearestId(soft);
    if (toBase64Url(found.id) === toBase64Url(want)) right++;
  }
  // about 17 of 160 bits wrong on average, more than byte correction can fix
  expect(flipped / runs).toBeGreaterThan(14);
  expect(right).toBeGreaterThan(runs * 0.9);
});

test("grain alone is never near any id", () => {
  let near = 0;
  for (let run = 0; run < 3000; run++) {
    const soft = Float32Array.from({ length: CODE_BITS }, gauss);
    const { wrong, like } = nearestId(soft);
    if (wrong <= 16 || like >= 0.775) near++;
  }
  expect(near).toBe(0);
});
