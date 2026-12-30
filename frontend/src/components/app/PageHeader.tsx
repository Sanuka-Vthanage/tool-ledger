import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The top of a screen: its title (the page's only h1), a line on what it is for, and its main actions on the right.
 */
export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-6 flex flex-col gap-3 border-b pb-5 lg:flex-row lg:items-end lg:justify-between", className)}>
      {typeof title === "string" && <title>{`${title} · ToolLedger`}</title>}
      <div className="min-w-0 space-y-1">
        {eyebrow && <div className="text-xs font-medium text-muted-foreground">{eyebrow}</div>}
        <h1 className="text-[22px] leading-7 font-semibold tracking-tight text-balance">{title}</h1>
        {description && <p className="max-w-prose text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
