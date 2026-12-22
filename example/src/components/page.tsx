import type { ReactNode } from "react";
import { ScrollArea } from "@/components/scroll-area";

export function Page({ children }: { children: ReactNode }) {
  return (
    <main className="relative h-dvh overflow-hidden bg-black text-neutral-400 text-sm selection:bg-white/20">
      {children}
    </main>
  );
}

export function Split({ ball, children }: { ball: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full max-md:flex-col">
      <div className="relative min-h-0 min-w-0 flex-1">{ball}</div>
      {children}
    </div>
  );
}

export function Card({ children, foot = false, over }: { children: ReactNode; foot?: boolean; over?: ReactNode }) {
  if (foot)
    return (
      <div className="absolute inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] flex flex-col gap-3">
        {over}
        <aside className="flex max-h-[60dvh] flex-col overflow-hidden rounded-2xl border border-white/10 bg-neutral-950/70 shadow-2xl shadow-black/60 backdrop-blur-xl">
          <ScrollArea>{children}</ScrollArea>
        </aside>
      </div>
    );
  return (
    <aside className="m-4 ml-0 flex max-h-[calc(100dvh-2rem)] w-80 shrink-0 flex-col self-start overflow-hidden rounded-2xl border border-white/10 bg-neutral-950/70 max-md:m-3 max-md:mt-0 max-md:max-h-[50dvh] max-md:w-auto max-md:self-stretch">
      <ScrollArea>{children}</ScrollArea>
    </aside>
  );
}

export function Part({ name, aside, children }: { name?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 border-white/8 border-t p-4 first:border-t-0">
      {(name || aside) && (
        <header className="flex items-baseline justify-between gap-3 text-neutral-500 text-xs">
          <h2 className="font-medium uppercase tracking-wider">{name}</h2>
          {aside && <span className="tabular-nums">{aside}</span>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Action({
  children,
  onClick,
  main = false,
}: {
  children: ReactNode;
  onClick: () => void;
  main?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-9 flex-1 whitespace-nowrap rounded-lg px-3 font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white/50 ${
        main ? "bg-white text-black hover:bg-neutral-200" : "bg-white/8 text-neutral-200 hover:bg-white/14"
      }`}
    >
      {children}
    </button>
  );
}

export function Choice<T extends string>({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (next: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={name} className="flex gap-0.5 rounded-lg bg-white/6 p-0.5">
      {options.map(([option, label]) => (
        // biome-ignore lint/a11y/useSemanticElements: a row of buttons that acts as radios
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={option === value}
          onClick={() => onChange(option)}
          className={`h-8 flex-1 rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white/50 ${
            option === value ? "bg-white/14 text-white shadow-sm" : "text-neutral-400 hover:text-white"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function Progress({ value }: { value: number }) {
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-white/8">
      <div
        className="h-full rounded-full bg-white/85 transition-[width] duration-200"
        style={{ width: `${value * 100}%` }}
      />
    </div>
  );
}
