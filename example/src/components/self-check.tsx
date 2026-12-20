import type { RefObject } from "react";
import { Progress } from "@/components/page";
import { Seen } from "@/components/seen";
import type { Check, Seen as SeenPicture } from "@/lib/use-self-check";

interface SelfCheckProps {
  check: Check;
  id: string;
  held: string;
  seen: RefObject<SeenPicture | null>;
}

export function SelfCheck({ check, id, held, seen }: SelfCheckProps) {
  const wrong = check.kind === "read" && check.id !== id;
  return (
    <div className="flex items-center gap-4" aria-live="polite" data-testid="check">
      <Seen seen={seen} colour="#9db8ff" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {check.kind !== "read" ? (
          <p className="text-neutral-200">Reading…</p>
        ) : wrong ? (
          <p className="text-red-400">
            Read wrong, as <span className="font-mono">{check.id}</span>
          </p>
        ) : (
          <p className="text-neutral-200">
            Read in{" "}
            <span className="whitespace-nowrap font-medium text-white tabular-nums">
              {check.seconds < 1 ? `${Math.round(check.seconds * 1000)} ms` : `${check.seconds.toFixed(1)} s`}
            </span>
          </p>
        )}
        <Progress value={check.kind === "read" ? 1 : check.kind === "reading" ? check.progress : 0} />
        <p className="text-neutral-500 text-xs leading-snug">
          A simulated phone camera {held}. The circle is what its reader has added up.
        </p>
      </div>
    </div>
  );
}
