import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { ComponentType } from "react";
import type { ViewProps } from "react-native";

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
  colors?: string[];
  calm?: boolean;
  paused?: boolean;
  onReady?: () => void;
  onFailure?: (event: NativeEvent<{ reason: string }>) => void;
}

export interface NativeScannerProps extends ViewProps {
  active?: boolean;
  onLive?: () => void;
  onStatus?: (
    event: NativeEvent<{ state: "searching" | "reading"; progress: number; ballSize: number; milliseconds: number }>,
  ) => void;
  onFound?: (event: NativeEvent<{ identifier: string }>) => void;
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
