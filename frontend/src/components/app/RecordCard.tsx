import type { ReactNode } from "react";

import { EntityLink } from "@/components/app/EntityCell";

/** A list row on a phone, where a table would have to hide most of its columns. The whole card opens the record. */
export function RecordCard({ href, title, sub, badge, facts = [], action }: { href?: string; title: string; sub?: ReactNode; badge?: ReactNode; facts?: [string, ReactNode][]; action?: ReactNode }) {
  return (
    <li className="relative grid gap-3 px-4 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {href ? (
            <EntityLink href={href} className="block truncate text-base after:absolute after:inset-0">
              {title}
            </EntityLink>
          ) : (
            <p className="truncate text-base font-medium">{title}</p>
          )}
          {sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
        </div>
        {badge}
      </div>
      {facts.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          {facts.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {action && <div className="relative z-10 flex flex-wrap items-center gap-2 justify-self-start">{action}</div>}
    </li>
  );
}

/** The cards of a list: shown on phones only, in place of the table. */
export function RecordCards({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="divide-y sm:hidden">
      {children}
    </ul>
  );
}
