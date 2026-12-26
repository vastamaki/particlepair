import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toBase64Url } from "../code/frame";
import { grayFromRGBA } from "../read/picture";
import { ParticlePairReader } from "../read/reader";
import { bitsOf, FPS, ids } from "../read/reader.fixture";
import { cloudParams } from "../render/backend";
import { bakeField } from "../render/field";
import { LOOKS, type Look, SHAPE } from "../render/look";
import { GLSL, PARAMS, writeParams } from "../render/params";
import { buildSparks } from "../render/sparks";
import { dustCamera, dustOf, ROOMS, SHOT, type Shot } from "../testing/camera";
import { SHAKY, STEADY } from "../testing/hand";

// the iOS reader has to answer the same as the one here, on the same frame, and the ball has to be
// drawn from the same numbers. needs a Mac with Xcode

const swiftc = process.platform === "darwin" ? Bun.which("swiftc") : null;
const ios = join(import.meta.dir, "../../ios");
const FRAMES = 90;

// what BallUniforms holds, in its order, numbers are the ones the shaders here have built in
const UNIFORMS = [
  ...(["size", "radius", "time"] as const),
  ...(["melt", "spinCos", "spinSin", "breath"] as const),
  ...(["distance", "wander", "swirl"] as const),
  SHAPE.rock,
  ...(["lit", "rate", "glitter", "flash"] as const),
  ...(["glintFrom", "glintBright", "glintDim"] as const),
  0,
  ...(["exposure", "bloom", "vignette", "grain"] as const),
  ...(["colour", "skyGlow", "background", "even"] as const),
  ...(["first", "firstTo", "second", "secondTo", "third"] as const),
  1,
] as const;

function valuesOf(params: Float32Array, name: (typeof UNIFORMS)[number]): number[] {
  if (typeof name === "number") return [name];
  const [, vector, parts] = /\[(\d+)\]\.(\w+)/.exec(GLSL[name])!;
  return [...parts!].map((part) => params[Number(vector) * 4 + "xyzw".indexOf(part)]!);
}

function furthest(a: ArrayLike<number>, b: ArrayLike<number>) {
  let most = a.length === b.length ? 0 : Number.POSITIVE_INFINITY;
  for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i]! - b[i]!));
  return most;
}

describe.skipIf(!swiftc)("the iOS version", () => {
  let folder = "";
  let parity = "";

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "particlepair-"));
    parity = join(folder, "parity");
    const sources = [
      ...new Bun.Glob("Reader/*.swift").scanSync(ios),
      "Renderer/BallLook.swift",
      "Renderer/BallModel.swift",
      "Parity/main.swift",
    ].map((file) => join(ios, file));
    const cache = join(folder, "modules");
    const build = Bun.spawnSync([swiftc!, "-O", "-module-cache-path", cache, ...sources, "-o", parity]);
    if (!build.success) throw new Error(build.stderr.toString());
  }, 120_000);

  afterAll(() => {
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  async function compare(
    id: Uint8Array | null,
    shot: Shot,
    seed: number,
    look: Look = LOOKS.nebula,
    strength = 1,
    spin = look.spin,
  ) {
    const cam = dustCamera(bitsOf(id), dustOf(look, strength), shot, seed);
    const reader = new ParticlePairReader({ spin });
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
    const file = join(folder, `${seed}-${spin}-${strength}.gray`);
    await Bun.write(file, recording);
    const run = Bun.spawnSync([parity, "read", file, ...[shot.width, shot.height, FPS, spin].map(String)]);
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

  // in a bright room with a weaker code, so that it takes more than a frame or two
  const HARD = { ...SHOT, hand: STEADY, ...ROOMS.bright, noise: 0.02 };
  test.each([
    ["at another spin", { ...LOOKS.nebula, spin: 0.6 }, 0.5],
    ["at no spin", { ...LOOKS.nebula, spin: 0 }, 0.6],
    ["in glow", LOOKS.glow, 0.5],
  ] as const)("answers the same %s and strength", async (_, look, strength) => {
    const { here, there } = await compare(id, HARD, 40, look, strength);
    expect(here).toStartWith(toBase64Url(id));
    expect(there).toBe(here);
  });

  test("gives no id when told the wrong spin", async () => {
    const look = { ...LOOKS.nebula, spin: 0.6 };
    expect(await compare(id, HARD, 40, look, 0.5, LOOKS.nebula.spin)).toEqual({ here: "none", there: "none" });
  });

  test("gives no id for a ball with no code", async () => {
    expect(await compare(null, { ...SHOT, hand: STEADY }, 22)).toEqual({ here: "none", there: "none" });
  });

  test.each([
    ["nebula", 1, 1],
    ["dust", 2, 0.5],
    ["glow", 1, 0.25],
    ["glow", 40, 0.05],
  ] as const)("draws %s at strength %d and quality %d from the same numbers", async (name, strength, quality) => {
    const look = LOOKS[name];
    const file = join(folder, `${name}-${strength}.floats`);
    const run = Bun.spawnSync([parity, "draw", file, name, String(strength), String(quality), toBase64Url(id)]);
    const drawn = new Float32Array(await Bun.file(file).arrayBuffer());
    const field = bakeField(bitsOf(id), Math.min(0.9, look.depth * strength));
    const sparks = buildSparks(quality, look.clouds);
    expect(furthest(drawn.subarray(0, field.length), field)).toBeLessThan(1e-5);
    expect(furthest(drawn.subarray(field.length), sparks.data)).toBeLessThan(1e-5);

    const params = new Float32Array(PARAMS);
    writeParams(params, {
      width: 800,
      height: 600,
      time: 5,
      melt: 1,
      colour: [0.25, 0.5, 1],
      look: { ...look, spin: 0.6 },
    });
    const meant = [...UNIFORMS.flatMap((name) => valuesOf(params, name)), ...sparks.clouds.flatMap(cloudParams)];
    expect(furthest(run.stdout.toString().trim().split(" ").map(Number), meant)).toBeLessThan(1e-3);
  });
});
