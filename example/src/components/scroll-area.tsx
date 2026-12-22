import * as Radix from "@radix-ui/react-scroll-area";
import type { ReactNode } from "react";

export function ScrollArea({ children }: { children: ReactNode }) {
  return (
    <Radix.Root type="auto" className="flex min-h-0 flex-col">
      <Radix.Viewport className="min-h-0 overscroll-contain [&>div]:block!">{children}</Radix.Viewport>
      <Radix.Scrollbar orientation="vertical" className="flex w-2 touch-none select-none py-3 pr-0.5">
        <Radix.Thumb className="relative flex-1 rounded-full bg-white/15 transition-colors hover:bg-white/30" />
      </Radix.Scrollbar>
    </Radix.Root>
  );
}
