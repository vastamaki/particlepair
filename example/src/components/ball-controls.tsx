import { type BackendChoice, type LookName, SPIN } from "@vastamaki/particlepair";
import { Action, Choice, Part } from "@/components/page";
import type { Ball } from "@/lib/use-ball";

const RENDERERS: readonly (readonly [BackendChoice, string])[] = [
  ["auto", "Auto"],
  ["webgpu", "WebGPU"],
  ["webgl", "WebGL"],
];

const LOOKS: readonly (readonly [LookName, string])[] = [
  ["nebula", "Nebula"],
  ["dust", "Dust"],
  ["glow", "Glow"],
];

export function BallControls({ ball, drawing, bare = false }: { ball: Ball; drawing?: string; bare?: boolean }) {
  return (
    <>
      <Part name="Carries">
        {!bare && (
          <p className="truncate font-mono text-2xl text-neutral-50 tracking-tight" data-testid="id">
            {ball.text || ball.id}
          </p>
        )}
        <div className="flex gap-2">
          <input
            value={ball.text}
            onChange={(event) => ball.setText(event.target.value)}
            placeholder="Your text"
            aria-label="A text for the ball to carry, up to 8 letters"
            spellCheck={false}
            className="h-9 min-w-0 flex-[2] rounded-lg bg-white/6 px-3 text-neutral-100 outline-none placeholder:text-neutral-500 focus-visible:ring-2 focus-visible:ring-white/50"
          />
          <Action onClick={ball.renew}>New id</Action>
        </div>
      </Part>
      <Part name="Look" aside={`turns ${ball.spin ?? SPIN} rad/s`}>
        <Choice name="Look" value={ball.look} options={LOOKS} onChange={ball.setLook} />
        {ball.look !== "nebula" && (
          <label className="flex h-9 cursor-pointer items-center justify-between rounded-lg bg-white/6 px-3 text-neutral-200 transition-colors focus-within:ring-2 focus-within:ring-white/50 hover:bg-white/10">
            Colour
            <span className="size-4 rounded-full ring-1 ring-white/20" style={{ background: ball.color }} />
            <input
              type="color"
              value={ball.color}
              onChange={(event) => ball.setColor(event.target.value)}
              className="sr-only"
            />
          </label>
        )}
      </Part>
      <Part name="Drawn by" aside={drawing}>
        <Choice name="Renderer" value={ball.backend} options={RENDERERS} onChange={ball.setBackend} />
      </Part>
    </>
  );
}
