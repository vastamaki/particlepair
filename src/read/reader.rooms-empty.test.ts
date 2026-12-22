import { expect, test } from "bun:test";
import { ROOMS, SHOT } from "../testing/camera";
import { STEADY } from "../testing/hand";
import { scan } from "./reader.fixture";

test.each(Object.entries(ROOMS))("a ball with no code gives no id in a room that is %s", (_, room) => {
  expect(scan(null, "nebula", { ...SHOT, hand: STEADY, ...room }, 3, 60).id).toBeNull();
});
