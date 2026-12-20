import { describe, expect, test } from "bun:test";
import { encodeFrame, frameBits, ID_BYTES, toBase64Url } from "../code/frame";
import { LOOK_NAMES, LOOKS, type LookName } from "../render/look";
import { dustCamera, dustOf, rng, SHOT, type Shot } from "../testing/camera";
import { SHAKY, STEADY, STILL } from "../testing/hand";
import { ParticlePairReader } from "./reader";
import { createScanner } from "./scanner";

const FPS = 30;
const ids = (seed: number, count: number) => {
  const random = rng(seed);
  return Array.from({ length: count }, () => Uint8Array.from({ length: ID_BYTES }, () => Math.floor(random() * 256)));
};
const bitsOf = (id: Uint8Array | null) => (id ? frameBits(encodeFrame(id)) : null);

function scan(id: Uint8Array | null, look: LookName, shot: Shot = SHOT, seed = 1, most = 150) {
  const cam = dustCamera(bitsOf(id), dustOf(LOOKS[look]), shot, seed);
  const reader = new ParticlePairReader();
  for (let i = 0; i < most; i++) {
    const status = reader.read(cam.frame(i / FPS), shot.width, shot.height, i / FPS);
    if (status.kind === "found") return { id: toBase64Url(status.id), frames: i + 1 };
  }
  return { id: null, frames: most };
}

describe.each(LOOK_NAMES)("%s, from a hand that shakes", (look) => {
  test.each(ids(51, 2).map((id) => [toBase64Url(id), id] as const))("reads %s", (code, id) => {
    expect(scan(id, look, { ...SHOT, hand: SHAKY }).id).toBe(code);
  });

  test("with no code in it gives no id", () => {
    expect(scan(null, look, { ...SHOT, hand: STEADY }, 3, 90).id).toBeNull();
  }, 30_000);
});

describe("the default look", () => {
  const look: LookName = "nebula";
  const [id] = ids(53, 1) as [Uint8Array];
  const code = toBase64Url(id);

  test.each([
    ["small in the picture", { radius: 120 }],
    ["large in the picture", { radius: 215 }],
    ["through a mirrored camera", { mirrored: true }],
  ] as const)("reads %s", (_, shot) => {
    expect(scan(id, look, { ...SHOT, hand: STEADY, ...shot }, 2).id).toBe(code);
  });

  test("at half strength no one frame holds the code, even drawn exactly", () => {
    const exact = { ...SHOT, hand: STILL, veil: 0, noise: 0, blur: 0.6, chromaHalved: false };
    const cam = dustCamera(bitsOf(id), dustOf(LOOKS[look], 0.5), exact, 7);
    let alone = 0;
    for (let i = 0; i < 40; i++)
      if (new ParticlePairReader().read(cam.frame(i / FPS), exact.width, exact.height, 0).kind === "found") alone++;
    expect(alone).toBe(0);
    // spun faster here, the default turn is too slow at half strength
    const quick = { ...dustOf(LOOKS[look], 0.5), spin: 2.4 };
    const shaky = dustCamera(bitsOf(id), quick, { ...SHOT, hand: SHAKY }, 8);
    const reader = new ParticlePairReader({ spin: 2.4 });
    let found: string | null = null;
    for (let i = 0; i < 150 && !found; i++) {
      const status = reader.read(shaky.frame(i / FPS), SHOT.width, SHOT.height, i / FPS);
      if (status.kind === "found") found = toBase64Url(status.id);
    }
    expect(found).toBe(code);
  }, 30_000);

  test("one ball after another gives one of their ids, never a mix, and the second after a reset", () => {
    const [, other] = ids(53, 2) as [Uint8Array, Uint8Array];
    const shot = { ...SHOT, hand: STEADY };
    const reader = new ParticlePairReader();
    const first = dustCamera(bitsOf(id), dustOf(LOOKS[look]), shot, 4);
    const second = dustCamera(bitsOf(other), dustOf(LOOKS[look]), shot, 5);
    const until = (from: number) => {
      for (let i = from; i < from + 240; i++) {
        const cam = i < 2 ? first : second;
        const status = reader.read(cam.frame(i / FPS), shot.width, shot.height, i / FPS);
        if (status.kind === "found") return { id: toBase64Url(status.id), at: i };
      }
      return { id: null, at: from + 240 };
    };
    // either may come out, the sum still holds frames of the first
    const found = until(0);
    expect([code, toBase64Url(other)]).toContain(found.id ?? "");
    reader.reset();
    expect(until(Math.max(2, found.at + 1)).id).toBe(toBase64Url(other));
  });
});

test("after a reset the scanner reads again, and says so again", () => {
  const [first, second] = ids(57, 2) as [Uint8Array, Uint8Array];
  const found: string[] = [];
  const scanner = createScanner({ worker: false, onFound: (_, code) => found.push(code) });
  const push = (id: Uint8Array, from: number) => {
    const cam = dustCamera(bitsOf(id), dustOf(LOOKS.glow, 8), SHOT, 4);
    for (let i = 0; i < 5; i++)
      scanner.push({ data: cam.frame(i / FPS), width: SHOT.width, height: SHOT.height } as ImageData, from + i / FPS);
  };
  push(first, 1);
  push(second, 2);
  expect(found).toEqual([toBase64Url(first)]);
  scanner.reset();
  push(second, 3);
  expect(found).toEqual([toBase64Url(first), toBase64Url(second)]);
  scanner.destroy();
});

describe("things that are not a ball", () => {
  const stare = (frame: (i: number) => Uint8ClampedArray, most = 60) => {
    const reader = new ParticlePairReader();
    for (let i = 0; i < most; i++)
      if (reader.read(frame(i), SHOT.width, SHOT.height, i / FPS).kind === "found") return true;
    return false;
  };

  test("noise gives no id", () => {
    const random = rng(5);
    const junk = new Uint8ClampedArray(SHOT.width * SHOT.height * 4);
    expect(
      stare(() => {
        for (let i = 0; i < junk.length; i++) junk[i] = Math.floor(random() * 256);
        return junk;
      }),
    ).toBe(false);
  });

  test("a plain bright disc gives no id", () => {
    const lamp = new Uint8ClampedArray(SHOT.width * SHOT.height * 4);
    for (let y = 0; y < SHOT.height; y++)
      for (let x = 0; x < SHOT.width; x++) {
        const on = Math.hypot(x - SHOT.width / 2, y - SHOT.height / 2) < 150 ? 230 : 8;
        lamp.fill(on, (y * SHOT.width + x) * 4, (y * SHOT.width + x) * 4 + 4);
      }
    expect(stare(() => lamp)).toBe(false);
  });

  test("the dark gives no id", () => {
    const dark = new Uint8ClampedArray(SHOT.width * SHOT.height * 4);
    expect(stare(() => dark, 10)).toBe(false);
  });
});
