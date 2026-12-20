import { describe, expect, test } from "bun:test";
import { encodeFrame, frameBits, ID_BYTES, toBase64Url } from "../code/frame";
import { LOOKS, type LookName } from "../render/look";
import { dustCamera, dustOf, rng, SHOT, type Shot } from "../testing/camera";
import { SHAKY, STEADY } from "../testing/hand";
import { ParticlePairReader } from "./reader";

export const FPS = 30;
export const ids = (seed: number, count: number) => {
  const random = rng(seed);
  return Array.from({ length: count }, () => Uint8Array.from({ length: ID_BYTES }, () => Math.floor(random() * 256)));
};
export const bitsOf = (id: Uint8Array | null) => (id ? frameBits(encodeFrame(id)) : null);

export function scan(id: Uint8Array | null, look: LookName, shot: Shot = SHOT, seed = 1, most = 150) {
  const cam = dustCamera(bitsOf(id), dustOf(LOOKS[look]), shot, seed);
  const reader = new ParticlePairReader();
  for (let i = 0; i < most; i++) {
    const status = reader.read(cam.frame(i / FPS), shot.width, shot.height, i / FPS);
    if (status.kind === "found") return { id: toBase64Url(status.id), frames: i + 1 };
  }
  return { id: null, frames: most };
}

// one test file per look, so bun test --parallel runs the looks side by side
export function shakyHandSuite(look: LookName) {
  describe(`${look}, from a hand that shakes`, () => {
    test.each(ids(51, 2).map((id) => [toBase64Url(id), id] as const))("reads %s", (code, id) => {
      expect(scan(id, look, { ...SHOT, hand: SHAKY }).id).toBe(code);
    });

    test("with no code in it gives no id", () => {
      expect(scan(null, look, { ...SHOT, hand: STEADY }, 3, 90).id).toBeNull();
    }, 30_000);
  });
}
