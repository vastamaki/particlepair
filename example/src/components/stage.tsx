import type { BackendKind, ParticlePair as ParticlePairHandle } from "@vastamaki/particlepair";
import { ParticlePair } from "@vastamaki/particlepair/react";
import { useEffect, useRef, useState } from "react";
import type { Ball } from "@/lib/use-ball";

const NAMES: Record<BackendKind, string> = { webgpu: "WebGPU", webgl: "WebGL" };

export interface Drawing {
  line: string;
  trouble: string | null;
  failed: boolean;
}

export const NOT_DRAWN: Drawing = { line: "starting", trouble: null, failed: false };

interface StageProps {
  ball: Ball;
  onFrame?: (canvas: HTMLCanvasElement, time: number) => void;
  onDrawing?: (drawing: Drawing) => void;
}

export function Stage({ ball, onFrame, onDrawing }: StageProps) {
  const pair = useRef<ParticlePairHandle | null>(null);
  const [drawing, setDrawing] = useState<BackendKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [passedOver, setPassedOver] = useState<string | null>(null);
  const [pace, setPace] = useState({ fps: 0, quality: 1 });
  const tell = useRef(onDrawing);
  tell.current = onDrawing;

  useEffect(() => {
    const timer = setInterval(
      () => setPace({ fps: Math.round(pair.current?.fps ?? 0), quality: pair.current?.quality ?? 1 }),
      500,
    );
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const line = drawing
      ? [NAMES[drawing], `${pace.fps} fps`, pace.quality < 1 && `${Math.round(pace.quality * 100)}% of sparks`]
          .filter(Boolean)
          .join(" · ")
      : "starting";
    const trouble = error ?? (passedOver && drawing === "webgl" ? `No WebGPU: ${passedOver}` : null);
    tell.current?.({ line, trouble, failed: error !== null });
  }, [drawing, error, passedOver, pace.fps, pace.quality]);

  return (
    <ParticlePair
      id={ball.id}
      color={ball.color}
      look={ball.look}
      strength={ball.strength}
      spin={ball.spin}
      backend={ball.backend}
      fps={120}
      className="absolute inset-0"
      onBackend={(kind) => {
        setDrawing(kind);
        setError(null);
        if (kind === "webgpu") setPassedOver(null);
      }}
      onError={(failure) => setError(failure.message)}
      onFallback={setPassedOver}
      onFrame={onFrame}
      handle={(made) => {
        pair.current = made;
      }}
    />
  );
}

export function Trouble({ drawing }: { drawing: Drawing }) {
  if (!drawing.trouble) return null;
  return <p className={drawing.failed ? "text-red-400" : "text-neutral-500"}>{drawing.trouble}</p>;
}
