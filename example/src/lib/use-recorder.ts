import { useCallback, useEffect, useRef, useState } from "react";
import type { Scan } from "@/components/camera";
import { type Shot, sendTake, shotOf, TAKE_FRAMES } from "@/lib/take";

export interface Recorder {
  status: string | null;
  start: () => void;
  onFrame: (frame: ImageData, time: number) => void;
}

function useDevRecorder(scan: Scan): Recorder {
  const [status, setStatus] = useState<string | null>(null);
  const shots = useRef<Shot[] | null>(null);
  const progress = useRef<number[]>([]);
  const now = useRef(scan);
  now.current = scan;

  const send = useCallback((found: { id: string; time: number } | null) => {
    const taking = shots.current;
    if (!taking) return;
    shots.current = null;
    setStatus("Sending");
    sendTake(taking, { progress: progress.current, found, exposure: now.current.exposure }).then(
      (name) => setStatus(`Sent as ${name}`),
      (error: unknown) => setStatus(`Could not send: ${error instanceof Error ? error.message : String(error)}`),
    );
  }, []);

  useEffect(() => {
    if (scan.id !== null && shots.current?.length) send({ id: scan.id, time: performance.now() / 1000 });
  }, [scan.id, send]);

  const onFrame = useCallback(
    (frame: ImageData, time: number) => {
      const taking = shots.current;
      if (!taking) return;
      taking.push(shotOf(frame, time));
      progress.current.push(now.current.seeing ? now.current.progress : -1);
      setStatus(`Recording ${taking.length}/${TAKE_FRAMES}`);
      if (taking.length >= TAKE_FRAMES) send(null);
    },
    [send],
  );

  const start = useCallback(() => {
    shots.current = [];
    progress.current = [];
    setStatus(`Recording 0/${TAKE_FRAMES}`);
  }, []);

  return { status, start, onFrame };
}

export const useRecorder: (scan: Scan) => Recorder | null = import.meta.env.DEV ? useDevRecorder : () => null;
