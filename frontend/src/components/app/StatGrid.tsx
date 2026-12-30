
import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";

import { type TileTone } from "@/components/app/IconTile";
import { EASE, NumberTicker } from "@/components/app/motion";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type Stat = { label: string; value: ReactNode; hint?: ReactNode; icon?: LucideIcon; tile?: TileTone; tone?: "default" | "warning" | "danger" | "success" };

const TONE = {
  default: "",
  warning: "text-warning-foreground",
  danger: "text-destructive",
  success: "text-success-foreground",
} as const;

const ICON_TONE: Record<TileTone, string> = {
  neutral: "text-muted-foreground",
  brand: "text-brand-strong",
  orange: "text-tile-orange-foreground",
  blue: "text-tile-blue-foreground",
  green: "text-tile-green-foreground",
};

const COLS: Record<number, string> = { 1: "md:grid-cols-1", 2: "md:grid-cols-2", 3: "md:grid-cols-3", 4: "md:grid-cols-4", 5: "md:grid-cols-5", 6: "md:grid-cols-6" };

/**
 * A row of key figures for a record: one hairline strip split into cells, each with a label, the figure (whole numbers
 * count up) and an optional hint. While `loading`, the labels stay and the figures are placeholders. No shadows, no floating cards.
 */
export function StatGrid({ items, loading = false, className }: { items: Stat[]; loading?: boolean; className?: string }) {
  return (
    <dl className={cn("mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border", COLS[Math.min(items.length, 6)] ?? "md:grid-cols-4", className)}>
      {items.map((s, i) => (
        <motion.div
          key={s.label}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: EASE, delay: Math.min(i, 6) * 0.04 }}
          className="min-w-0 space-y-1 bg-card px-4 py-3.5 last:odd:col-span-2 md:last:odd:col-span-1"
        >
          <dt className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            {s.icon && <s.icon className={cn("size-3.5 shrink-0", ICON_TONE[s.tile ?? "neutral"])} aria-hidden />}
            {s.label}
          </dt>
          <dd className={cn("truncate text-xl font-semibold tracking-tight tabular-nums", TONE[s.tone ?? "default"])}>
            {loading ? <Skeleton className="my-1 h-4 w-20 max-w-full" /> : typeof s.value === "number" && Number.isInteger(s.value) ? <NumberTicker value={s.value} /> : s.value}
          </dd>
          {s.hint && <dd className="truncate text-xs text-muted-foreground">{loading ? <Skeleton className="my-0.5 h-3 w-24 max-w-full" /> : s.hint}</dd>}
        </motion.div>
      ))}
    </dl>
  );
}
