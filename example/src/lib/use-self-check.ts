import { type BackendChoice, createScanner, MELT_SECONDS, type Scanner } from "@vastamaki/particlepair";
import { type Hand, SHAKY, STEADY, STILL } from "@vastamaki/particlepair/testing";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createSimCamera } from "./sim-camera";

export type Check =
  { kind: "waiting" } | { kind: "reading"; progress: number } | { kind: "read"; id: string; seconds: number };

const HANDS: Record<string, readonly [Hand, string]> = {
  still: [STILL, "on a stand"],
  steady: [STEADY, "in a hand"],
  shaky: [SHAKY, "in a shaking hand"],
};
const [HAND, HELD] = HANDS[new URLSearchParams(location.search).get("hand") ?? "steady"] ?? HANDS.steady!;

export interface Seen {
  picture: Uint8ClampedArray;
  side: number;
}

const FRAME_GAP = 0.03;

interface Run {
  scanner: Scanner;
  from: number | null;
  shot: number;
  started: number;
  done: boolean;
}

export function useSelfCheck(id: string, backend: BackendChoice, look: string) {
  const [check, setCheck] = useState<Check>({ kind: "waiting" });
  const camera = useMemo(() => createSimCamera(HAND), []);
  const seen = useRef<Seen | null>(null);
  const run = useRef<Run | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new id, look or renderer is a new read
  useEffect(() => {
    setCheck({ kind: "waiting" });
    seen.current = null;
    const mine: Run = {
      scanner: createScanner({
        onSeen: (picture, side) => {
          seen.current = { picture, side };
        },
        onStatus: (status) => {
          if (status.kind === "reading") setCheck({ kind: "reading", progress: status.progress });
        },
        onFound: (_, read) => {
          mine.done = true;
          setCheck({ kind: "read", id: read, seconds: (performance.now() - mine.started) / 1000 });
        },
      }),
      from: null,
      shot: Number.NEGATIVE_INFINITY,
      started: 0,
      done: false,
    };
    run.current = mine;
    return () => {
      run.current = null;
      mine.scanner.destroy();
    };
  }, [id, backend, look]);

  const onFrame = useCallback(
    (canvas: HTMLCanvasElement, time: number) => {
      const now = run.current;
      if (!now || now.done) return;
      now.from ??= time + MELT_SECONDS;
      if (time < now.from || now.scanner.busy || time - now.shot < FRAME_GAP) return;
      now.started ||= performance.now();
      now.shot = time;
      now.scanner.push(camera.capture(canvas, time), time);
    },
    [camera],
  );

  return { check, onFrame, seen, held: HELD };
}
