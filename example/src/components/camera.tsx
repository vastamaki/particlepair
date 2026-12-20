import { fromBase64Url, idToText } from "@vastamaki/particlepair";
import { type CameraState, type Exposure, ParticlePairScanner } from "@vastamaki/particlepair/react";
import type { Dispatch, SetStateAction } from "react";
import { askedExposure, askedSpin } from "../lib/use-ball";

export interface Scan {
  camera: CameraState;
  seeing: boolean;
  progress: number;
  id: string | null;
  exposure?: Exposure;
}

export const NO_SCAN: Scan = { camera: "starting", seeing: false, progress: 0, id: null };

const CAMERA_SAYS: Record<CameraState, string> = {
  starting: "Opening the camera",
  live: "Point the camera at an eye on another screen",
  denied: "The camera was refused. Allow it for this site in the browser's settings, then reload.",
  unavailable: window.isSecureContext
    ? "No camera could be opened here."
    : "A camera needs https: open this page by its https address.",
};

interface CameraProps {
  scan: Scan;
  onScan: Dispatch<SetStateAction<Scan>>;
  onFrame?: (frame: ImageData, time: number) => void;
  className?: string;
}

export function Camera({ scan, onScan, onFrame, className }: CameraProps) {
  return (
    <ParticlePairScanner
      className={className}
      paused={scan.id !== null}
      spin={askedSpin()}
      exposure={askedExposure()}
      onExposure={(exposure) => onScan((was) => ({ ...was, exposure }))}
      onCamera={(camera) => onScan((was) => ({ ...was, camera }))}
      onFrame={onFrame}
      onStatus={(status) =>
        onScan((was) => ({
          ...was,
          seeing: status.kind !== "searching",
          progress: status.kind === "reading" ? status.progress : 0,
        }))
      }
      onFound={(_, id) => onScan((was) => ({ ...was, id }))}
    >
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div
          className={`aspect-square max-h-[70%] w-[70%] rounded-full border transition-colors duration-300 ${
            scan.id !== null ? "border-white" : scan.seeing ? "border-white/60" : "border-white/20"
          }`}
        />
      </div>
    </ParticlePairScanner>
  );
}

export function ScanLine({ scan }: { scan: Scan }) {
  if (scan.id === null) return CAMERA_SAYS[scan.camera];
  const text = idToText(fromBase64Url(scan.id) ?? new Uint8Array());
  const readable = text && /^[\p{L}\p{N}\p{P}\p{S} ]+$/u.test(text);
  return (
    <>
      Read <span className="font-mono text-neutral-100">{readable ? text : scan.id}</span>
    </>
  );
}
