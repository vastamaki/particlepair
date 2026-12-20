import { type CSSProperties, useEffect, useRef } from "react";
import { textToId } from "../code/frame";
import {
  type BackendChoice,
  type BackendKind,
  mountParticlePair,
  type ParticlePair as ParticlePairHandle,
  type ParticlePairId,
} from "../render/index";
import type { LookName } from "../render/look";

export interface ParticlePairProps {
  /** 8-byte id or its 11 base64url chars, omit for a ball with no code */
  id?: ParticlePairId;
  /** Short text instead of an id, max 8 bytes of UTF-8 */
  text?: string;
  /** Any CSS colour, only the hue is used */
  color?: string;
  /** "nebula" (default), "dust" or "glow" */
  look?: LookName;
  /** Code strength as a multiple of the look's own, default 1 */
  strength?: number;
  /** Overrides how fast the hidden code turns, the scanner needs the same value */
  spin?: number;
  /** "auto" (default) uses WebGPU if it works, else WebGL2 */
  backend?: BackendChoice;
  /** Share of sparks drawn, or "auto" (default) to drop some when frames run long */
  quality?: "auto" | number;
  paused?: boolean;
  /** Max frames per second, default 60 */
  fps?: number;
  maxPixels?: number;
  className?: string;
  style?: CSSProperties;
  onBackend?: (kind: BackendKind) => void;
  onQuality?: (quality: number) => void;
  onError?: (error: Error) => void;
  /** Why `auto` fell back to WebGL */
  onFallback?: (reason: string) => void;
  /** Called right after each frame is drawn */
  onFrame?: (canvas: HTMLCanvasElement, time: number) => void;
  /** The live handle, null on unmount */
  handle?: (pair: ParticlePairHandle | null) => void;
}

/** Fills its box, so give the box a size */
export function ParticlePair({
  id: givenId,
  text,
  color,
  look,
  strength,
  spin,
  backend = "auto",
  quality = "auto",
  paused = false,
  fps,
  maxPixels,
  className,
  style,
  onBackend,
  onQuality,
  onError,
  onFallback,
  onFrame,
  handle,
}: ParticlePairProps) {
  const id = text != null ? textToId(text) : givenId;
  const box = useRef<HTMLDivElement>(null);
  const pair = useRef<ParticlePairHandle | null>(null);
  const told = useRef({ onBackend, onQuality, onError, onFallback, onFrame, handle });
  told.current = { onBackend, onQuality, onError, onFallback, onFrame, handle };
  const first = useRef({ id, color, paused, look, strength });
  first.current = { id, color, paused, look, strength };
  const key = typeof id === "string" ? id : id ? Array.from(id).join(",") : "";

  // these need a remount, everything else is set on the handle
  useEffect(() => {
    if (!box.current) return;
    const made = mountParticlePair(box.current, {
      ...first.current,
      spin,
      backend,
      quality,
      fps,
      maxPixels,
      onBackend: (kind) => told.current.onBackend?.(kind),
      onQuality: (q) => told.current.onQuality?.(q),
      onError: (error) => told.current.onError?.(error),
      onFallback: (reason) => told.current.onFallback?.(reason),
      onFrame: (canvas, time) => told.current.onFrame?.(canvas, time),
    });
    made.setPaused(first.current.paused);
    pair.current = made;
    told.current.handle?.(made);
    return () => {
      pair.current = null;
      told.current.handle?.(null);
      made.destroy();
    };
  }, [backend, quality, fps, maxPixels, spin]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is the id, by value
  useEffect(() => {
    pair.current?.setId(first.current.id);
  }, [key]);
  useEffect(() => {
    pair.current?.setColor(color);
  }, [color]);
  useEffect(() => {
    pair.current?.setLook(look, strength);
  }, [look, strength]);
  useEffect(() => {
    pair.current?.setPaused(paused);
  }, [paused]);

  return (
    <div className={className} style={style}>
      <div ref={box} style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }} />
    </div>
  );
}
