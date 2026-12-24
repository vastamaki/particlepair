import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { ComponentType } from "react";
import type { ProcessedColorValue, ViewProps } from "react-native";

export type CameraAccess = "granted" | "undetermined" | "denied";

interface NativeModule {
  getCameraAccess(): CameraAccess;
  requestCameraAccess(): Promise<CameraAccess>;
}

interface NativeEvent<T> {
  nativeEvent: T;
}

export interface NativeBallProps extends ViewProps {
  identifier?: string | null;
  look?: string;
  strength?: number;
  colors?: ProcessedColorValue[];
  spin?: number;
  quality?: number;
  framesPerSecond?: number;
  maximumPixels?: number;
  calm?: boolean;
  paused?: boolean;
  tellsPace?: boolean;
  onReady?: () => void;
  onQuality?: (event: NativeEvent<{ quality: number }>) => void;
  onPace?: (event: NativeEvent<{ fps: number }>) => void;
  onFailure?: (event: NativeEvent<{ reason: string }>) => void;
}

export interface NativeScannerProps extends ViewProps {
  active?: boolean;
  spin?: number;
  exposure?: number;
  onLive?: () => void;
  onStatus?: (
    event: NativeEvent<{ state: "searching" | "reading"; progress: number; ballSize: number; milliseconds: number }>,
  ) => void;
  onFound?: (event: NativeEvent<{ identifier: string; frames: number }>) => void;
  onExposure?: (event: NativeEvent<{ minimum: number; maximum: number; set?: number; error?: string }>) => void;
  onFailure?: (event: NativeEvent<{ reason: string }>) => void;
}

const NAME = "ParticlePair";

// null on Android, and in a build made before the package was added
export const native = requireOptionalNativeModule<NativeModule>(NAME);
export const NativeBall: ComponentType<NativeBallProps> | null = native
  ? requireNativeView<NativeBallProps>(NAME, "ParticleBallView")
  : null;
export const NativeScanner: ComponentType<NativeScannerProps> | null = native
  ? requireNativeView<NativeScannerProps>(NAME, "ParticleScannerView")
  : null;
