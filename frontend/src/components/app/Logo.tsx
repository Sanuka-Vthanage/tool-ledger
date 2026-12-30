import { cn } from "@/lib/utils";

/*
 * The mark: the left half of a hex nut whose right half turns into the lines of a ledger. Drawn on a 32 unit square with
 * one stroke width. The same shapes are in public/favicon.svg, the loader below and the backdrops.
 */
export const NUT = "M19 6.5h-8.5L5 16l5.5 9.5H19";
export const LEDGER = ["M15 11.25h8.5", "M13 16h13.5", "M15 20.75h8.5"] as const;

function Shapes({ animated = false }: { animated?: boolean }) {
  return (
    <svg viewBox="-2.5 -2.5 37 37" fill="none" stroke="currentColor" strokeWidth="2.9" strokeLinecap="round" strokeLinejoin="round" className={cn("size-full", animated && "logo-writing")}>
      <path d={NUT} pathLength="1" />
      {LEDGER.map((d) => (
        <path key={d} d={d} pathLength="1" />
      ))}
    </svg>
  );
}

export function LogoMark({ className, animated }: { className?: string; animated?: boolean }) {
  return (
    <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-lg bg-brand text-brand-foreground", className)}>
      <Shapes animated={animated} />
    </span>
  );
}

export function Logo({ size = "sm" }: { size?: "sm" | "lg" }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark className={size === "lg" ? "size-10 rounded-xl" : undefined} />
      <span className={cn("font-semibold tracking-tight", size === "lg" ? "text-xl" : "text-base")}>
        Tool<span className="font-normal">Ledger</span>
      </span>
    </span>
  );
}

/** For waits where the shape of what is coming is not known: the mark writes its lines over and over. Quick waits show nothing. */
export function LogoLoader({ label, className }: { label: string; className?: string }) {
  return (
    <div className={cn("grid place-items-center gap-4 delay-150 duration-300 animate-in fill-mode-both fade-in-0", className)}>
      <LogoMark animated className="size-14 rounded-2xl" />
      <p role="status" className="text-sm text-muted-foreground">
        {label}
      </p>
    </div>
  );
}
