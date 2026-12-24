import { useEffect, useRef, useState } from "react";
import { StyleSheet, View, type ViewProps } from "react-native";
import { fromBase64Url } from "../code/frame";
import { NativeScanner, native } from "./module";

export type CameraState = "starting" | "live" | "denied" | "unavailable";

export type NativeScanStatus =
  | { kind: "searching" }
  /** `progress` is 0..1 toward a read, `size` is the ball's share of the picture's shorter side */
  | { kind: "reading"; progress: number; size: number }
  /** `frames` counts frames with the ball in view before the id came out */
  | { kind: "found"; id: Uint8Array; frames: number };

/** Result of asking the camera for an exposure */
export interface Exposure {
  /** Stops it was set to, or null if the camera refused */
  set: number | null;
  /** Supported range. `step` is 0, the camera takes any value in it */
  range: { min: number; max: number; step: number };
  /** Set when the camera refused */
  error?: string;
}

export interface ParticlePairScannerProps extends ViewProps {
  /** Called once with the 8-byte id and its 11 base64url chars */
  onFound: (id: Uint8Array, code: string) => void;
  /** At most ten times a second, and always on a change */
  onStatus?: (status: NativeScanStatus) => void;
  onCamera?: (state: CameraState) => void;
  /** Must match the ball's `spin` if it was given one */
  spin?: number;
  /** Exposure compensation in stops, -1 is half the light */
  exposure?: number;
  /** Result of setting `exposure` */
  onExposure?: (told: Exposure) => void;
  /** Stops reading, the camera stays on. Unpausing starts a new scan */
  paused?: boolean;
}

/** Back camera plus reader. Asks for the camera, so the app needs NSCameraUsageDescription */
export function ParticlePairScanner({
  onFound,
  onStatus,
  onCamera,
  paused = false,
  spin,
  exposure,
  onExposure,
  children,
  ...view
}: ParticlePairScannerProps) {
  const told = useRef({ onCamera });
  told.current = { onCamera };
  const [camera, setCamera] = useState<CameraState>(native ? "starting" : "unavailable");
  const [allowed, setAllowed] = useState(() => native?.getCameraAccess() === "granted");

  useEffect(() => {
    told.current.onCamera?.(camera);
  }, [camera]);

  useEffect(() => {
    if (!native || allowed) return;
    let stopped = false;
    native
      .requestCameraAccess()
      .then((access) => {
        if (stopped) return;
        if (access === "granted") setAllowed(true);
        else setCamera("denied");
      })
      .catch(() => {
        if (!stopped) setCamera("unavailable");
      });
    return () => {
      stopped = true;
    };
  }, [allowed]);

  return (
    <View {...view}>
      {NativeScanner && allowed && camera !== "unavailable" ? (
        <NativeScanner
          style={StyleSheet.absoluteFill}
          active={!paused}
          spin={spin}
          exposure={exposure}
          onLive={() => setCamera("live")}
          onStatus={({ nativeEvent: { state, progress, ballSize } }) =>
            onStatus?.(state === "searching" ? { kind: state } : { kind: state, progress, size: ballSize })
          }
          onFound={({ nativeEvent: { identifier, frames } }) => {
            const id = fromBase64Url(identifier);
            if (!id) return;
            onStatus?.({ kind: "found", id, frames });
            onFound(id, identifier);
          }}
          onExposure={({ nativeEvent: { minimum, maximum, set, error } }) =>
            onExposure?.({ set: set ?? null, range: { min: minimum, max: maximum, step: 0 }, error })
          }
          onFailure={() => setCamera("unavailable")}
        />
      ) : null}
      {children}
    </View>
  );
}
