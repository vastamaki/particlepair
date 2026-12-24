import { native } from "./module";

export { idToText, textToId } from "../code/frame";
export { ParticlePair, type ParticlePairProps } from "./particle-pair";
export { type CameraState, type NativeScanStatus, ParticlePairScanner, type ParticlePairScannerProps } from "./scanner";

/** False on Android, and in an app built before the package was added */
export const isAvailable = native !== null;
