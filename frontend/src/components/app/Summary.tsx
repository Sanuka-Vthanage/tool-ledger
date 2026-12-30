import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Amounts that add up: label on the left, figure on the right, the last one stronger. */
export function Summary({ rows, total }: { rows: [string, ReactNode][]; total?: [string, ReactNode] }) {
  return (
    <dl className="space-y-2 text-[13px]">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="tabular-nums">{value}</dd>
        </div>
      ))}
      {total && (
        <div className={cn("flex items-baseline justify-between gap-4", rows.length > 0 && "border-t pt-3")}>
          <dt className="font-medium">{total[0]}</dt>
          <dd className="text-lg font-semibold tracking-tight tabular-nums">{total[1]}</dd>
        </div>
      )}
    </dl>
  );
}
