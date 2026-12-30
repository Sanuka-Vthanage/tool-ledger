import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

const TONES = { default: "", danger: "text-destructive", warning: "text-warning-foreground", success: "text-success-foreground" } as const;
export type StripTone = keyof typeof TONES;
type Figure = { label: string; value: ReactNode; hint?: ReactNode; tone?: StripTone };

/** The state of a rental or a sale at a glance: in words on the left, the amounts that matter on the right. */
export function StatusStrip({ title, tone = "default", detail, stamp, children, figures }: { title: string; tone?: StripTone; detail?: ReactNode; stamp?: ReactNode; children?: ReactNode; figures: Figure[] }) {
  return (
    <div className="mb-6 grid overflow-hidden rounded-xl border bg-card lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="flex flex-col justify-center gap-3 px-4 py-4">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <p className={cn("text-xl font-semibold tracking-tight", TONES[tone])}>{title}</p>
            {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
          </div>
          {stamp}
        </div>
        {children}
      </div>
      <dl className="grid border-t sm:auto-cols-fr sm:grid-flow-col lg:border-t-0">
        {figures.map((figure) => (
          <div key={figure.label} className="flex items-baseline justify-between gap-4 border-b px-4 py-2.5 last:border-b-0 sm:block sm:space-y-1 sm:border-b-0 sm:border-l sm:py-4 sm:first:border-l-0 lg:first:border-l">
            <dt className="text-sm text-muted-foreground">{figure.label}</dt>
            <dd className={cn("text-right text-base font-semibold tracking-tight tabular-nums sm:text-left sm:text-xl", TONES[figure.tone ?? "default"])}>{figure.value}</dd>
            {figure.hint && <dd className="hidden text-xs text-muted-foreground sm:block">{figure.hint}</dd>}
          </div>
        ))}
      </dl>
    </div>
  );
}
