/// <reference lib="webworker" />
import { ParticlePairReader, type ReaderOptions, type ScanStatus } from "./reader";

export type ToWorker =
  | { type: "frame"; rgba: ArrayBuffer; width: number; height: number; time: number; seen?: boolean }
  | { type: "reset" }
  // must come before the first frame
  | { type: "options"; options: ReaderOptions };

export type FromWorker = { type: "status"; status: ScanStatus; ms: number; seen?: Uint8ClampedArray | null };

let reader = new ParticlePairReader();

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  if (message.type === "options") {
    reader = new ParticlePairReader(message.options);
    return;
  }
  if (message.type === "reset") {
    reader.reset();
    return;
  }
  const started = performance.now();
  const status = reader.read(new Uint8ClampedArray(message.rgba), message.width, message.height, message.time);
  const reply: FromWorker = {
    type: "status",
    status,
    ms: performance.now() - started,
    seen: message.seen ? reader.seen() : undefined,
  };
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(reply, reply.seen ? [reply.seen.buffer] : []);
};
