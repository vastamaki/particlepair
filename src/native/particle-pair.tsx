import { useEffect, useRef, useState } from "react";
import { type ProcessedColorValue, processColor, type ViewProps } from "react-native";
import { fromBase64Url, ID_BYTES, textToId, toBase64Url } from "../code/frame";
import { DEFAULT_LOOK, type LookName, SHAPE } from "../render/look";
import { NativeBall } from "./module";

/** 8 bytes, or 11 chars of base64url, or nothing for a ball with no code */
export type ParticlePairId = Uint8Array | string | null | undefined;

/** One colour, or up to three for the "nebula" look */
export type ParticlePairColor = string | readonly string[];

export interface ParticlePairHandle {
  readonly quality: number;
  /** Measured over the last second or so, told once a second */
  readonly fps: number;
  setId(id: ParticlePairId): void;
  setColor(color: ParticlePairColor | undefined): void;
  setLook(look: LookName | undefined, strength?: number): void;
  setPaused(paused: boolean): void;
}

export interface ParticlePairProps extends Omit<ViewProps, "id"> {
  /** 8-byte id or its 11 base64url chars, omit for a ball with no code */
  id?: ParticlePairId;
  /** Short text instead of an id, max 8 bytes of UTF-8 */
  text?: string;
  /** Any colour React Native reads, only the hue is used. A list of up to three replaces the "nebula" look's own */
  color?: ParticlePairColor;
  /** "nebula" (default), "dust" or "glow" */
  look?: LookName;
  /** Code strength as a multiple of the look's own, default 1 */
  strength?: number;
  /** Overrides how fast the hidden code turns, the scanner needs the same value */
  spin?: number;
  /** Share of sparks drawn, or "auto" (default) to drop some when frames run long */
  quality?: "auto" | number;
  paused?: boolean;
  /** Max frames per second, default 60 */
  fps?: number;
  /** Max pixels drawn, default 4 million */
  maxPixels?: number;
  /** Called once the ball can be drawn */
  onReady?: () => void;
  onQuality?: (quality: number) => void;
  /** Also called where there is no native ball, as on Android */
  onError?: (error: Error) => void;
  /** The live handle, null on unmount */
  handle?: (pair: ParticlePairHandle | null) => void;
}

function codeOf(id: ParticlePairId): string | null {
  if (id == null || id === "") return null;
  const bytes = typeof id === "string" ? fromBase64Url(id) : id;
  if (!bytes || bytes.length !== ID_BYTES)
    throw new RangeError(`an id is ${ID_BYTES} bytes, or 11 characters of base64url`);
  return toBase64Url(bytes);
}

function coloursOf(look: LookName, color: ParticlePairColor | undefined): ProcessedColorValue[] {
  // nebula has three of its own, and only a list replaces them
  const single = look === "nebula" ? [] : [typeof color === "string" ? color : SHAPE.colour];
  const colours = color == null || typeof color === "string" ? single : color;
  return colours.map((colour) => processColor(colour)).filter((colour) => colour != null);
}

const shareOf = (quality: "auto" | number) => (typeof quality === "number" ? Math.min(1, Math.max(0.05, quality)) : 1);

// a prop that the handle can set too, until the prop itself changes
function useSettable<T>(given: T, key: unknown = given) {
  const [held, hold] = useState({ key, value: given });
  const same = Object.is(held.key, key);
  if (!same) hold({ key, value: given });
  const set = (value: T) => hold((now) => ({ key: now.key, value }));
  return [same ? held.value : given, set] as const;
}

/** Fills its box, so give it a size. Keep what's around it as dark as the ball's own black */
export function ParticlePair({
  id: givenId,
  text,
  look = DEFAULT_LOOK,
  color,
  strength = 1,
  spin,
  quality = "auto",
  paused = false,
  fps,
  maxPixels,
  onReady,
  onQuality,
  onError,
  handle,
  ...view
}: ParticlePairProps) {
  const [code, setCode] = useSettable(codeOf(text != null ? textToId(text) : givenId));
  const [hue, setHue] = useSettable(color, String(color));
  const [shape, setShape] = useSettable({ look, strength }, `${look} ${strength}`);
  const [stopped, setStopped] = useSettable(paused);
  const told = useRef({ onError, handle });
  told.current = { onError, handle };
  const pace = useRef({ quality: shareOf(quality), fps: 0 });

  useEffect(() => {
    pace.current.quality = shareOf(quality);
  }, [quality]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the setters only reach state, which stays the same
  useEffect(() => {
    if (!NativeBall) told.current.onError?.(new Error("the ball is not available in this app"));
    told.current.handle?.({
      get quality() {
        return pace.current.quality;
      },
      get fps() {
        return pace.current.fps;
      },
      setId: (next) => setCode(codeOf(next)),
      setColor: setHue,
      setLook: (name = DEFAULT_LOOK, strong = 1) => setShape({ look: name, strength: strong }),
      setPaused: setStopped,
    });
    return () => told.current.handle?.(null);
  }, []);

  if (!NativeBall) return null;
  return (
    <NativeBall
      {...view}
      identifier={code}
      look={shape.look}
      strength={shape.strength}
      colors={coloursOf(shape.look, hue)}
      spin={spin}
      quality={typeof quality === "number" ? quality : undefined}
      paused={stopped}
      framesPerSecond={fps}
      maximumPixels={maxPixels}
      tellsPace={!!handle}
      onReady={() => onReady?.()}
      onQuality={({ nativeEvent }) => {
        pace.current.quality = nativeEvent.quality;
        onQuality?.(nativeEvent.quality);
      }}
      onPace={({ nativeEvent }) => {
        pace.current.fps = nativeEvent.fps;
      }}
      onFailure={({ nativeEvent }) => told.current.onError?.(new Error(nativeEvent.reason))}
    />
  );
}
