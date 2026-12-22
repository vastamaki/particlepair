import { expect, test } from "bun:test";
import { toBase64Url } from "../code/frame";
import { ROOMS, SHOT } from "../testing/camera";
import { SHAKY, STEADY } from "../testing/hand";
import { ids, scan } from "./reader.fixture";

const [id] = ids(61, 1) as [Uint8Array];

test.each(Object.entries(ROOMS))("reads the code in a room that is %s", (_, room) => {
  expect(scan(id, "nebula", { ...SHOT, hand: STEADY, ...room }, 2).id).toBe(toBase64Url(id));
});

// fails without the slant search
test.each([2, 3])("reads within a second off a bright room's screen seen well from the side (%i)", (seed) => {
  const shot = { ...SHOT, ...ROOMS.bright, hand: SHAKY, radius: 130, focal: 480, tilt: { x: -0.4, y: 0.4 } };
  expect(scan(id, "nebula", shot, seed, 30).id).toBe(toBase64Url(id));
});
