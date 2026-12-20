import { encodeFrame, frameBits, fromBase64Url, ID_BYTES, textToId } from "../code/frame";
import { SPIN } from "../code/layout";
import type { Backend } from "./backend";
import { hueOf, type Rgb } from "./colour";
import { bakeField } from "./field";
import { DEFAULT_LOOK, LOOKS, type LookName, SHAPE } from "./look";
import { type Frame, MELT_SECONDS, PARAMS, smooth, writeParams } from "./params";
import { buildSparks, type SparkSet } from "./sparks";
import { createWebGL } from "./webgl";
import { createWebGPU } from "./webgpu";

export type BackendChoice = "auto" | "webgpu" | "webgl";
export type BackendKind = "webgpu" | "webgl";
/** 8 bytes, or 11 chars of base64url, or nothing for a ball with no code */
export type ParticlePairId = Uint8Array | string | null | undefined;

export interface ParticlePairOptions {
  /** The id the ball carries */
  id?: ParticlePairId;
  /** Short text to carry instead of an id, max 8 bytes of UTF-8 */
  text?: string;
  /** Any CSS colour, only its hue is used */
  color?: string;
  /** One of `LOOKS`, default "nebula" */
  look?: LookName;
  /** Code strength as a multiple of the look's own, default 1 */
  strength?: number;
  /** Spin of the code in rad/s, the reader needs the same value */
  spin?: number;
  /** "auto" takes WebGPU if it works, else WebGL2 */
  backend?: BackendChoice;
  /** Share of sparks drawn, 0.25 to 1, or "auto" to drop when frames run long */
  quality?: "auto" | number;
  /** Max frames per second, default 60 */
  fps?: number;
  /** Max pixels in the canvas, default 4 million */
  maxPixels?: number;
  /** Called when the renderer is chosen, and again if it changes */
  onBackend?: (kind: BackendKind) => void;
  /** Called when the share of sparks drawn changes */
  onQuality?: (quality: number) => void;
  /** Called right after each frame, the only time the canvas can be copied */
  onFrame?: (canvas: HTMLCanvasElement, time: number) => void;
  /** Called with the reason when "auto" fell back to WebGL */
  onFallback?: (reason: string) => void;
  /** Called when nothing can draw here */
  onError?: (error: Error) => void;
}

export interface ParticlePair {
  readonly canvas: HTMLCanvasElement | null;
  readonly backend: BackendKind | null;
  readonly quality: number;
  /** Measured over the last second or so */
  readonly fps: number;
  setId(id: ParticlePairId): void;
  setColor(color: string | undefined): void;
  setLook(look: LookName | undefined, strength?: number): void;
  setPaused(paused: boolean): void;
  destroy(): void;
}

export { MELT_SECONDS };

const LEVELS = [1, 0.7, 0.5, 0.35, 0.25];

/** The 160 signs for an id, null for no code, throws on a wrong length */
export function bitsFor(id: ParticlePairId): Int8Array | null {
  if (id == null || id === "") return null;
  const bytes = typeof id === "string" ? fromBase64Url(id) : id;
  if (!bytes || bytes.length !== ID_BYTES)
    throw new RangeError(`an id is ${ID_BYTES} bytes, or 11 characters of base64url`);
  return frameBits(encodeFrame(bytes));
}

const colourFor = (css: string | undefined): Rgb => (css && hueOf(css)) || hueOf(SHAPE.colour) || [1, 1, 1];

async function open(
  canvas: HTMLCanvasElement,
  choice: BackendChoice,
  passedOver?: (reason: string) => void,
): Promise<Backend> {
  if (choice !== "webgl") {
    try {
      return await createWebGPU(canvas);
    } catch (error) {
      if (choice === "webgpu") throw error;
      passedOver?.(error instanceof Error ? error.message : String(error));
    }
  }
  return createWebGL(canvas);
}

/** Which renderer "auto" would pick here, without drawing */
export async function pickBackend(choice: BackendChoice = "auto"): Promise<BackendKind | null> {
  if (choice !== "webgl") {
    try {
      const adapter = await (globalThis.navigator as Navigator | undefined)?.gpu?.requestAdapter();
      if (adapter) return "webgpu";
    } catch {}
    if (choice === "webgpu") return null;
  }
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    const ok = !!gl && !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return ok ? "webgl" : null;
  } catch {
    return null;
  }
}

/** Mounts a ball that fills `container` and keeps drawing it */
export function mountParticlePair(container: HTMLElement, options: ParticlePairOptions = {}): ParticlePair {
  let quality = typeof options.quality === "number" ? Math.min(1, Math.max(0.05, options.quality)) : 1;
  const adapt = options.quality === undefined || options.quality === "auto";
  const maxPixels = options.maxPixels ?? 4_000_000;
  // minus a bit so a screen at exactly this rate isn't halved
  const pause = 1 / Math.max(1, options.fps ?? 60);
  const soonest = pause * 1000 - 1.5;

  let canvas: HTMLCanvasElement | null = null;
  let backend: Backend | null = null;
  let lookName = options.look ?? DEFAULT_LOOK;
  let look = LOOKS[lookName];
  let strength = options.strength ?? 1;
  let id: ParticlePairId = options.text != null ? textToId(options.text) : options.id;
  const fieldFor = (of: ParticlePairId) => bakeField(bitsFor(of), Math.min(0.9, look.depth * strength));
  let sparks: SparkSet = buildSparks(quality, look.clouds);
  let shown = fieldFor(id);
  let from = shown;
  let meltStart = Number.NEGATIVE_INFINITY;
  let colour = colourFor(options.color);
  let clock = 4;
  let last = 0;
  let raf = 0;
  let paused = false;
  let visible = true;
  let dead = false;
  let opening = false;
  let failures = 0;
  let fps = 0;
  const params = new Float32Array(PARAMS);

  const gaps: number[] = [];
  let level = Math.max(0, LEVELS.indexOf(quality));
  let before: { median: number; level: number } | null = null;
  let locked = !adapt;
  let settle = 30;

  const fit = () => {
    if (!canvas || !backend) return;
    const ratio = Math.min(globalThis.devicePixelRatio || 1, 2);
    let w = Math.max(1, Math.round(container.clientWidth * ratio));
    let h = Math.max(1, Math.round(container.clientHeight * ratio));
    const over = Math.sqrt((w * h) / maxPixels);
    if (over > 1) {
      w = Math.max(1, Math.floor(w / over));
      h = Math.max(1, Math.floor(h / over));
    }
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    backend.resize(w, h);
  };

  const start = async (choice: BackendChoice) => {
    if (dead || opening) return;
    opening = true;
    const next = document.createElement("canvas");
    next.style.cssText = "display:block;width:100%;height:100%";
    next.setAttribute("aria-hidden", "true");
    try {
      const made = await open(next, choice, options.onFallback);
      if (dead) {
        made.destroy();
        return;
      }
      backend?.destroy();
      canvas?.remove();
      canvas = next;
      backend = made;
      container.appendChild(next);
      backend.setSparks(sparks);
      backend.setFields(from, shown);
      fit();
      options.onBackend?.(made.kind);
    } catch (error) {
      options.onError?.(error instanceof Error ? error : new Error(String(error)));
    } finally {
      opening = false;
    }
  };

  const setQuality = (index: number) => {
    level = Math.min(LEVELS.length - 1, Math.max(0, index));
    quality = LEVELS[level]!;
    sparks = buildSparks(quality, look.clouds);
    backend?.setSparks(sparks);
    settle = 30;
    gaps.length = 0;
    options.onQuality?.(quality);
  };

  const pace = (gap: number) => {
    if (settle > 0) {
      settle--;
      return;
    }
    gaps.push(gap);
    if (gaps.length < 90) return;
    const sorted = gaps.slice().sort((a, b) => a - b);
    const median = sorted[45]!;
    // quick end of the gaps is the screen's own pace
    const late = gaps.filter((g) => g > sorted[9]! * 1.6).length / gaps.length;
    gaps.length = 0;
    if (locked) return;
    if (before && level > before.level) {
      // fewer sparks didn't help, go back and stop adapting
      if (median > before.median * 0.85 && late < 0.2) {
        locked = true;
        setQuality(before.level);
        return;
      }
      before = null;
    }
    if ((median > Math.max(0.022, pause * 1.35) || late > 0.2) && level < LEVELS.length - 1) {
      before = { median, level };
      setQuality(level + 1);
    }
  };

  const frame = (now: number) => {
    raf = 0;
    if (dead) return;
    if (last && now - last < soonest) {
      schedule();
      return;
    }
    const gap = last ? Math.min(0.25, (now - last) / 1000) : 0;
    last = now;
    if (backend?.lost && !opening) {
      // retry once on the same renderer, then the other
      failures++;
      const kind = backend.kind;
      if (kind === "webgpu" && failures > 1) options.onFallback?.(backend.reason ?? "the graphics card dropped WebGPU");
      backend = null;
      void start(failures > 1 && kind === "webgpu" ? "webgl" : (options.backend ?? "auto"));
    }
    if (backend && !backend.lost && canvas) {
      clock += gap;
      if (gap > 0) {
        fps = fps ? fps * 0.95 + 0.05 / gap : 1 / gap;
        pace(gap);
      }
      const values: Frame = {
        width: canvas.width,
        height: canvas.height,
        time: clock,
        melt: smooth((clock - meltStart) / MELT_SECONDS),
        colour,
        look: options.spin !== undefined && look.spin === SPIN ? { ...look, spin: options.spin } : look,
      };
      writeParams(params, values);
      backend.draw(params, sparks);
      options.onFrame?.(canvas, clock);
    }
    schedule();
  };
  const schedule = () => {
    if (!raf && !dead && !paused && visible && !document.hidden) raf = requestAnimationFrame(frame);
    if (paused || !visible || document.hidden) last = 0;
  };

  const resized = new ResizeObserver(fit);
  resized.observe(container);
  const seen = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    schedule();
  });
  seen.observe(container);
  const onVisibility = () => schedule();
  document.addEventListener("visibilitychange", onVisibility);

  void start(options.backend ?? "auto").then(schedule);

  return {
    get canvas() {
      return canvas;
    },
    get backend() {
      return backend?.kind ?? null;
    },
    get quality() {
      return quality;
    },
    get fps() {
      return fps;
    },
    setId(next_) {
      id = next_;
      const next = fieldFor(id);
      // what's on screen becomes the old code
      const melt = smooth((clock - meltStart) / MELT_SECONDS);
      if (melt < 1) {
        const mixed = new Float32Array(shown.length);
        for (let i = 0; i < mixed.length; i++) mixed[i] = from[i]! + (shown[i]! - from[i]!) * melt;
        from = mixed;
      } else from = shown;
      shown = next;
      meltStart = clock;
      backend?.setFields(from, shown);
    },
    setColor(color) {
      colour = colourFor(color);
    },
    setLook(name = DEFAULT_LOOK, strong = 1) {
      if (name === lookName && strong === strength) return;
      const clouds = look.clouds;
      lookName = name;
      look = LOOKS[name];
      strength = strong;
      if (look.clouds !== clouds) {
        sparks = buildSparks(quality, look.clouds);
        backend?.setSparks(sparks);
        settle = 30;
        gaps.length = 0;
      }
      // no melt on a look change
      shown = fieldFor(id);
      from = shown;
      backend?.setFields(from, shown);
    },
    setPaused(value) {
      paused = value;
      schedule();
    },
    destroy() {
      dead = true;
      cancelAnimationFrame(raf);
      resized.disconnect();
      seen.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      backend?.destroy();
      canvas?.remove();
      backend = null;
      canvas = null;
    },
  };
}
