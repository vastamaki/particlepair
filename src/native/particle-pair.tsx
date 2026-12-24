import { useEffect, useRef } from "react";
import type { ViewProps } from "react-native";
import { textToId, toBase64Url } from "../code/frame";
import { type LookName, SHAPE } from "../render/look";
import { NativeBall } from "./module";

export interface ParticlePairProps extends Omit<ViewProps, "id"> {
  /** 8-byte id or its 11 base64url chars, omit for a ball with no code */
  id?: Uint8Array | string;
  /** Short text instead of an id, max 8 bytes of UTF-8 */
  text?: string;
  /** "nebula" (default) or "dust" */
  look?: Exclude<LookName, "glow">;
  /** Colour of the "dust" look, only the hue is used */
  color?: string;
  /** Up to three colours instead of the "nebula" look's own */
  colors?: readonly string[];
  /** Slower and stiller, for people who ask for less motion */
  calm?: boolean;
  paused?: boolean;
  /** Called once the ball can be drawn */
  onReady?: () => void;
  /** Also called where there is no native ball, as on Android */
  onError?: (error: Error) => void;
}

/** Fills its box, so give it a size. Keep what's around it as dark as the ball's own black */
export function ParticlePair({
  id: givenId,
  text,
  look = "nebula",
  color = SHAPE.colour,
  colors,
  calm = false,
  paused = false,
  onReady,
  onError,
  ...view
}: ParticlePairProps) {
  const id = text != null ? textToId(text) : givenId;
  const told = useRef({ onError });
  told.current = { onError };

  useEffect(() => {
    if (!NativeBall) told.current.onError?.(new Error("the ball is not available in this app"));
  }, []);

  if (!NativeBall) return null;
  return (
    <NativeBall
      {...view}
      identifier={id == null ? null : typeof id === "string" ? id : toBase64Url(id)}
      colors={look === "dust" ? [color] : [...(colors ?? [])]}
      calm={calm}
      paused={paused}
      onReady={() => onReady?.()}
      onFailure={(event) => told.current.onError?.(new Error(event.nativeEvent.reason))}
    />
  );
}
