import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import type { ScanStatus } from "../read/reader";
import { createScanner, type Scanner } from "../read/scanner";

export type CameraState = "starting" | "live" | "denied" | "unavailable";

/** Result of asking the camera for an exposure */
export interface Exposure {
  /** Stops it was set to, or null if it can't be set */
  set: number | null;
  /** Supported range, if the camera reports one */
  range: { min: number; max: number; step: number } | null;
  /** Set when the camera refused */
  error?: string;
}

async function expose(track: MediaStreamTrack, stops: number): Promise<Exposure> {
  const can = (track.getCapabilities?.() ?? {}) as {
    exposureCompensation?: { min: number; max: number; step: number };
  };
  const range = can.exposureCompensation ?? null;
  if (!range) return { set: null, range: null };
  const value = Math.min(range.max, Math.max(range.min, stops));
  try {
    await track.applyConstraints({ advanced: [{ exposureCompensation: value } as MediaTrackConstraintSet] });
    return { set: value, range };
  } catch (error) {
    return { set: null, range, error: error instanceof Error ? error.message : String(error) };
  }
}

export interface ParticlePairScannerProps {
  /** Called once with the 8-byte id and its 11 base64url chars */
  onFound: (id: Uint8Array, code: string) => void;
  onStatus?: (status: ScanStatus) => void;
  onCamera?: (state: CameraState) => void;
  /** Every frame, before the reader gets it */
  onFrame?: (frame: ImageData, time: number) => void;
  /** Must match the ball's `spin` if it was given one */
  spin?: number;
  /** Exposure compensation in stops, -1 is half the light, not every browser allows it */
  exposure?: number;
  /** Result of setting `exposure` */
  onExposure?: (told: Exposure) => void;
  /** Stops reading, the camera stays on */
  paused?: boolean;
  className?: string;
  style?: CSSProperties;
  /** Drawn over the camera picture */
  children?: ReactNode;
}

// the middle square of the picture is shrunk to this before reading
const SIDE = 640;

/** Back camera plus reader, the ball must be in the middle square, needs https or localhost */
export function ParticlePairScanner({
  onFound,
  onStatus,
  onCamera,
  onFrame,
  paused = false,
  spin,
  exposure,
  onExposure,
  className,
  style,
  children,
}: ParticlePairScannerProps) {
  const video = useRef<HTMLVideoElement>(null);
  const told = useRef({ onFound, onStatus, onCamera, onFrame, onExposure, paused });
  const tracked = useRef<MediaStreamTrack | null>(null);
  const live = useRef<Scanner | null>(null);
  // reset on unpause, or the reader keeps answering with the old result
  useEffect(() => {
    if (!paused) live.current?.reset();
  }, [paused]);
  told.current = { onFound, onStatus, onCamera, onFrame, onExposure, paused };
  const [camera, setCamera] = useState<CameraState>("starting");

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    let stream: MediaStream | null = null;
    let stopped = false;
    const say = (state: CameraState) => {
      if (stopped) return;
      setCamera(state);
      told.current.onCamera?.(state);
    };
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      say("unavailable");
      return;
    }
    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      })
      .then(async (got) => {
        if (stopped) {
          for (const track of got.getTracks()) track.stop();
          return;
        }
        stream = got;
        tracked.current = got.getVideoTracks()[0] ?? null;
        // phones only autoplay muted + inline, and React doesn't always write `muted`
        element.muted = true;
        element.setAttribute("playsinline", "");
        element.srcObject = got;
        await element.play().catch(() => {});
        say("live");
      })
      .catch((error: unknown) => say((error as DOMException)?.name === "NotAllowedError" ? "denied" : "unavailable"));
    return () => {
      stopped = true;
      for (const track of stream?.getTracks() ?? []) track.stop();
      element.srcObject = null;
      tracked.current = null;
    };
  }, []);

  useEffect(() => {
    const track = tracked.current;
    if (camera !== "live" || !track || exposure === undefined) return;
    let stale = false;
    expose(track, exposure).then((answer) => {
      if (!stale) told.current.onExposure?.(answer);
    });
    return () => {
      stale = true;
    };
  }, [camera, exposure]);

  useEffect(() => {
    const element = video.current;
    if (!element || camera !== "live") return;
    const scanner = createScanner({
      onFound: (id, code) => told.current.onFound(id, code),
      onStatus: (status) => told.current.onStatus?.(status),
      spin,
    });
    live.current = scanner;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    let timer = 0;
    let dead = false;
    const grab = (time: number) => {
      const w = element.videoWidth;
      const h = element.videoHeight;
      if (!context || !w || !h || scanner.busy || told.current.paused || document.hidden) return;
      const side = Math.min(w, h);
      const size = Math.min(SIDE, side);
      if (canvas.width !== size) {
        canvas.width = size;
        canvas.height = size;
      }
      context.drawImage(element, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
      const frame = context.getImageData(0, 0, size, size);
      told.current.onFrame?.(frame, time);
      scanner.push(frame, time);
    };
    type Framed = HTMLVideoElement & {
      requestVideoFrameCallback?: (callback: (now: number) => void) => number;
      cancelVideoFrameCallback?: (handle: number) => void;
    };
    const framed = element as Framed;
    if (framed.requestVideoFrameCallback) {
      // use the page clock, media time can stop on an iPhone
      const onFrame = (now: number) => {
        if (dead) return;
        grab(now / 1000);
        timer = framed.requestVideoFrameCallback!(onFrame);
      };
      timer = framed.requestVideoFrameCallback(onFrame);
    } else {
      const tick = () => {
        if (dead) return;
        grab(performance.now() / 1000);
        timer = window.setTimeout(tick, 16);
      };
      tick();
    }
    return () => {
      dead = true;
      if (framed.cancelVideoFrameCallback) framed.cancelVideoFrameCallback(timer);
      else clearTimeout(timer);
      live.current = null;
      scanner.destroy();
    };
  }, [camera, spin]);

  return (
    <div className={className} style={style} data-camera={camera}>
      <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
        <video
          ref={video}
          muted
          autoPlay
          playsInline
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
        />
        {children}
      </div>
    </div>
  );
}
