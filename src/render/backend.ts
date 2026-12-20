import { SHELLS, type SparkSet } from "./sparks";

// same total light whatever the count and spark size
const LIGHT = (30000 * 4) / 2.45;
// spark size, light per spark, shells, unused
export function cloudParams(cloud: SparkSet["clouds"][number]): [number, number, number, number] {
  return [cloud.size, (cloud.share * LIGHT) / (cloud.count * cloud.size * cloud.size), SHELLS, 0];
}

export const BLOOM_LEVELS = 7;
export function bloomSizes(width: number, height: number) {
  const sizes: [number, number][] = [];
  let w = width;
  let h = height;
  for (let i = 0; i < BLOOM_LEVELS; i++) {
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
    sizes.push([w, h]);
  }
  return sizes;
}

export interface Backend {
  readonly kind: "webgpu" | "webgl";
  setSparks(set: SparkSet): void;
  // old and new code, FIELD_SIZE² each
  setFields(from: Float32Array, to: Float32Array): void;
  resize(width: number, height: number): void;
  draw(params: Float32Array, set: SparkSet): void;
  readonly lost: boolean;
  destroy(): void;
  readonly reason?: string;
}
