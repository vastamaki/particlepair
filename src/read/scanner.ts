import { toBase64Url } from "../code/frame";
import { ParticlePairReader, type ScanStatus } from "./reader";
import { SUM_SIDE } from "./sum";
import type { FromWorker, ToWorker } from "./worker";

export interface ScannerOptions {
  /** Called once with the 8-byte id and its base64url form */
  onFound?: (id: Uint8Array, code: string) => void;
  /** Called after every frame that was read */
  onStatus?: (status: ScanStatus, detail: { ms: number; worker: boolean }) => void;
  /** The sum so far as `side` x `side` grey bytes, about every third frame */
  onSeen?: (picture: Uint8ClampedArray, side: number) => void;
  /** Spin of the hidden code if not the default, radians a second */
  spin?: number;
  /** Set false to read on the main thread */
  worker?: boolean;
}

export interface Scanner {
  /** True while a frame is being read, pushes are dropped then */
  readonly busy: boolean;
  /** Push a frame with its time in seconds, false if it was dropped */
  push(frame: ImageData, time?: number): boolean;
  /** Forgets everything, including a found id */
  reset(): void;
  destroy(): void;
}

export function createScanner(options: ScannerOptions = {}): Scanner {
  let worker: Worker | null = null;
  let local: ParticlePairReader | null = null;
  let busy = false;
  let dead = false;
  let told = false;
  let pushed = 0;

  const reading = options.spin === undefined ? {} : { spin: options.spin };

  const report = (status: ScanStatus, ms: number) => {
    if (dead) return;
    options.onStatus?.(status, { ms, worker: !!worker });
    if (status.kind === "found" && !told) {
      told = true;
      options.onFound?.(status.id, toBase64Url(status.id));
    }
  };
  const fallBack = () => {
    worker?.terminate();
    worker = null;
    busy = false;
    local ??= new ParticlePairReader(reading);
  };

  if (options.worker !== false && typeof Worker !== "undefined") {
    try {
      worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (event: MessageEvent<FromWorker>) => {
        busy = false;
        if (event.data.seen && !dead) options.onSeen?.(event.data.seen, SUM_SIDE);
        report(event.data.status, event.data.ms);
      };
      worker.onerror = fallBack;
      if (options.spin !== undefined) worker.postMessage({ type: "options", options: reading } satisfies ToWorker);
    } catch {
      worker = null;
    }
  }
  if (!worker) local = new ParticlePairReader(reading);

  return {
    get busy() {
      return busy;
    },
    push(frame, time = performance.now() / 1000) {
      if (dead || busy || told) return false;
      const seen = !!options.onSeen && pushed++ % 3 === 0;
      if (worker) {
        busy = true;
        const rgba = frame.data.buffer as ArrayBuffer;
        worker.postMessage(
          { type: "frame", rgba, width: frame.width, height: frame.height, time, seen } satisfies ToWorker,
          [rgba],
        );
        return true;
      }
      if (!local) return false;
      const started = performance.now();
      const status = local.read(frame.data, frame.width, frame.height, time);
      const picture = seen ? local.seen() : null;
      if (picture) options.onSeen?.(picture, SUM_SIDE);
      report(status, performance.now() - started);
      return true;
    },
    reset() {
      told = false;
      worker?.postMessage({ type: "reset" } satisfies ToWorker);
      local?.reset();
    },
    destroy() {
      dead = true;
      worker?.terminate();
      worker = null;
      local = null;
    },
  };
}
