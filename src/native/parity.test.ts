import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toBase64Url } from "../code/frame";
import { grayFromRGBA } from "../read/picture";
import { ParticlePairReader } from "../read/reader";
import { bitsOf, FPS, ids } from "../read/reader.fixture";
import { LOOKS } from "../render/look";
import { dustCamera, dustOf, ROOMS, SHOT, type Shot } from "../testing/camera";
import { SHAKY, STEADY } from "../testing/hand";

// the iOS reader has to answer the same as the one here, on the same frame. needs a Mac with Xcode

const swiftc = process.platform === "darwin" ? Bun.which("swiftc") : null;
const ios = join(import.meta.dir, "../../ios");
const FRAMES = 90;

describe.skipIf(!swiftc)("the iOS reader", () => {
  let folder = "";
  let parity = "";

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "particlepair-"));
    parity = join(folder, "parity");
    const sources = [...new Bun.Glob("Reader/*.swift").scanSync(ios), "Parity/main.swift"].map((file) =>
      join(ios, file),
    );
    const cache = join(folder, "modules");
    const build = Bun.spawnSync([swiftc!, "-O", "-module-cache-path", cache, ...sources, "-o", parity]);
    if (!build.success) throw new Error(build.stderr.toString());
  }, 120_000);

  afterAll(() => {
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  async function compare(id: Uint8Array | null, shot: Shot, seed: number) {
    const cam = dustCamera(bitsOf(id), dustOf(LOOKS.nebula), shot, seed);
    const reader = new ParticlePairReader();
    const recording = new Uint8Array(shot.width * shot.height * FRAMES);
    const rgba = new Uint8ClampedArray(shot.width * shot.height * 4).fill(255);
    let here = "none";
    for (let i = 0; i < FRAMES && here === "none"; i++) {
      const grey = grayFromRGBA(cam.frame(i / FPS), shot.width, shot.height).data;
      for (let p = 0; p < grey.length; p++) {
        const value = Math.round(grey[p]!);
        recording[i * grey.length + p] = value;
        rgba.fill(value, p * 4, p * 4 + 3);
      }
      const status = reader.read(rgba, shot.width, shot.height, i / FPS);
      if (status.kind === "found") here = `${toBase64Url(status.id)} ${i + 1}`;
    }
    const file = join(folder, `${seed}.gray`);
    await Bun.write(file, recording);
    const run = Bun.spawnSync([parity, file, String(shot.width), String(shot.height), String(FPS)]);
    return { here, there: run.stdout.toString().trim() };
  }

  const [id] = ids(61, 1) as [Uint8Array];
  test.each([
    ["from a steady hand", { hand: STEADY }],
    ["from a shaky hand", { hand: SHAKY }],
    ["small in the picture", { hand: STEADY, radius: 120 }],
    ["through a mirrored camera", { hand: STEADY, mirrored: true }],
    ["in an office", { hand: STEADY, ...ROOMS.office }],
  ] as const)("answers the same %s", async (_, shot) => {
    const { here, there } = await compare(id, { ...SHOT, ...shot }, 21);
    expect(here).toStartWith(toBase64Url(id));
    expect(there).toBe(here);
  });

  test("gives no id for a ball with no code", async () => {
    expect(await compare(null, { ...SHOT, hand: STEADY }, 22)).toEqual({ here: "none", there: "none" });
  });
});
