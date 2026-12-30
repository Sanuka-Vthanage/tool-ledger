
import type { LucideIcon } from "lucide-react";
import { IconTile } from "@/components/app/IconTile";
import type { ReactNode } from "react";

import { useSetCrumbLabel } from "@/components/app/crumbs";

/**
 * The top of a record's page: an icon for the kind of record, the title (the page's h1) with its status, a line of key
 * facts, and the record's actions on the right. The breadcrumbs above carry the way back; a string title becomes the last breadcrumb (or `crumb` when given).
 */
export function DetailHeader({
  icon: Icon,
  title,
  crumb,
  status,
  meta,
  actions,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  crumb?: string;
  status?: ReactNode;
  meta?: ReactNode[];
  actions?: ReactNode;
}) {
  useSetCrumbLabel(crumb ?? (typeof title === "string" ? title : undefined));
  const facts = (meta ?? []).filter((m) => m !== null && m !== undefined && m !== false && m !== "");
  const name = crumb ?? (typeof title === "string" ? title : undefined);
  return (
    <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
      {name && <title>{`${name} · ToolLedger`}</title>}
      <div className="flex min-w-0 items-start gap-3.5">
        {Icon && <IconTile icon={Icon} tone="brand" size="lg" />}
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[22px] leading-7 font-semibold tracking-tight text-balance">{title}</h1>
            {status}
          </div>
          {facts.length > 0 && (
            <ul className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
              {facts.map((m, i) => (
                <li key={i} className="flex items-center gap-2">
                  {i > 0 && <span aria-hidden className="size-1 rounded-full bg-muted-foreground/40" />}
                  {m}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
