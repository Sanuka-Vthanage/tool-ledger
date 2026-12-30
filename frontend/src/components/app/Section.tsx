import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useId } from "react";

import { IconTile } from "@/components/app/IconTile";
import { cn } from "@/lib/utils";

/**
 * A panel: a bordered card with a header row (its h2 and a line on what it holds on the left, its actions on the
 * right) and a body. `flush` drops the body padding so a table runs edge to edge. The panel is a region named by its
 * heading.
 */
export function Section({
  title,
  description,
  action,
  children,
  className,
  bodyClassName,
  flush = false,
  as = "section",
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  flush?: boolean;
  as?: "section" | "div";
}) {
  const id = useId();
  const Tag = as;
  return (
    <Tag aria-labelledby={id} className={cn("min-w-0", className)}>
      <div className="flex h-full flex-col overflow-hidden rounded-xl border bg-card text-[13px] text-card-foreground">
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-4 py-2.5">
          <div className="min-w-0 space-y-0.5">
            <h2 id={id} className="text-sm font-semibold">
              {title}
            </h2>
            {description && <div className="text-xs text-muted-foreground">{description}</div>}
          </div>
          {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
        </div>
        <div className={cn("flex-1", flush ? "" : "p-4", bodyClassName)}>{children}</div>
      </div>
    </Tag>
  );
}

/** Label / value pairs for a summary panel. */
export function FactList({ items, className, layout = "split" }: { items: ([ReactNode, ReactNode] | [ReactNode, ReactNode, LucideIcon])[]; className?: string; layout?: "split" | "grid" }) {
  return (
    <dl className={cn("divide-y text-[13px]", className)}>
      {items.map(([k, v, icon], i) =>
        layout === "grid" ? (
          <div key={i} className="grid gap-1 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="min-w-0 font-medium break-words">{v}</dd>
          </div>
        ) : (
          <div key={i} className="flex items-center justify-between gap-4 py-2 first:pt-0 last:pb-0">
            <dt className="flex shrink-0 items-center gap-2.5 text-muted-foreground">
              {icon && <IconTile icon={icon} size="sm" />}
              {k}
            </dt>
            <dd className="min-w-0 text-right font-medium break-words">{v}</dd>
          </div>
        ),
      )}
    </dl>
  );
}
