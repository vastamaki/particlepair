import { useEffect, useRef, useState } from "react";
import { StyleSheet, View, type ViewProps } from "react-native";
import { fromBase64Url } from "../code/frame";
import { NativeScanner, native } from "./module";

export type CameraState = "starting" | "live" | "denied" | "unavailable";

export type NativeScanStatus =
  | { kind: "searching" }
  /** `progress` is 0..1 toward a read, `size` is the ball's share of the picture's shorter side */
  | { kind: "reading"; progress: number; size: number };

export interface ParticlePairScannerProps extends ViewProps {
  /** Called once with the 8-byte id and its 11 base64url chars */
  onFound: (id: Uint8Array, code: string) => void;
  /** At most ten times a second */
  onStatus?: (status: NativeScanStatus) => void;
  onCamera?: (state: CameraState) => void;
  /** Stops reading, the camera stays on. Unpausing starts a new scan */
  paused?: boolean;
}

/** Back camera plus reader. Asks for the camera, so the app needs NSCameraUsageDescription */
export function ParticlePairScanner({
  onFound,
  onStatus,
  onCamera,
  paused = false,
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
          onLive={() => setCamera("live")}
          onStatus={({ nativeEvent: { state, progress, ballSize } }) =>
            onStatus?.(state === "searching" ? { kind: state } : { kind: state, progress, size: ballSize })
          }
          onFound={({ nativeEvent: { identifier } }) => {
            const id = fromBase64Url(identifier);
            if (id) onFound(id, identifier);
          }}
          onFailure={() => setCamera("unavailable")}
        />
      ) : null}
      {children}
    </View>
  );
}
