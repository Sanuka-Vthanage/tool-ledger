import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "muted";

const TONES: Record<Tone, string> = {
  neutral: "border-border text-foreground",
  info: "border-info/30 text-info",
  success: "border-success/35 text-success-foreground",
  warning: "border-warning/45 text-warning-foreground",
  danger: "border-destructive/30 text-destructive",
  muted: "border-border text-muted-foreground",
};

export const DOTS: Record<Tone, string> = {
  neutral: "bg-foreground/50",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  muted: "bg-muted-foreground/60",
};

/** A status dot; `live` adds a soft ping for work in progress (CSS, so reduced motion turns it off). */
export function StatusDot({ tone = "neutral", live = false, className }: { tone?: Tone; live?: boolean; className?: string }) {
  return (
    <span className={cn("relative inline-flex size-1.5 shrink-0", className)} aria-hidden>
      {live && <span className={cn("absolute inset-0 rounded-full opacity-70 motion-safe:animate-ping", DOTS[tone])} />}
      <span className={cn("relative size-full rounded-full", DOTS[tone])} />
    </span>
  );
}

/** A status pill on white: a coloured dot and the status in words (colour is never the only signal). */
export function StatusBadge({ tone = "neutral", live = false, children, className }: { tone?: Tone; live?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex h-5 items-center gap-1.5 rounded-full border bg-background px-2 text-2xs font-medium whitespace-nowrap", TONES[tone], className)}>
      <StatusDot tone={tone} live={live} />
      {children}
    </span>
  );
}
