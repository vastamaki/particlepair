import { type RefObject, useEffect, useRef } from "react";
import type { Seen as SeenPicture } from "@/lib/use-self-check";

export function Seen({ seen, colour }: { seen: RefObject<SeenPicture | null>; colour: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let frame = 0;
    let last: Uint8ClampedArray | null = null;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const now = seen.current;
      const context = canvas.current?.getContext("2d");
      if (!context || !canvas.current) return;
      if (!now) {
        if (last) context.clearRect(0, 0, canvas.current.width, canvas.current.height);
        last = null;
        return;
      }
      if (now.picture === last) return;
      last = now.picture;
      const { side, picture } = now;
      if (canvas.current.width !== side) {
        canvas.current.width = side;
        canvas.current.height = side;
      }
      const image = context.createImageData(side, side);
      for (let i = 0; i < picture.length; i++) {
        const v = picture[i]!;
        image.data[i * 4] = v;
        image.data[i * 4 + 1] = v;
        image.data[i * 4 + 2] = v;
        image.data[i * 4 + 3] = 255;
      }
      context.putImageData(image, 0, 0);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [seen]);
  return (
    <div
      className="relative size-16 shrink-0 overflow-hidden rounded-full bg-neutral-950 ring-1 ring-white/10"
      data-testid="seen"
    >
      <canvas ref={canvas} className="absolute top-1/2 left-1/2 size-[125%] -translate-x-1/2 -translate-y-1/2" />
      <div className="absolute inset-0 mix-blend-multiply" style={{ background: colour }} />
    </div>
  );
}
