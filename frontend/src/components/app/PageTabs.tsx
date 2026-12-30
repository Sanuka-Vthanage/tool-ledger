
import type { ReactNode } from "react";

import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

/** The tab row of a record page: underlined tabs on a rule across the page, each with an optional count. */
export function PageTabs({ tabs, label, className }: { tabs: { value: string; label: ReactNode; count?: number | undefined }[]; label: string; className?: string }) {
  return (
    <TabsList variant="line" aria-label={label} className={cn("mb-4 h-auto w-full group-data-horizontal/tabs:h-auto flex-wrap justify-start gap-x-5 gap-y-1 rounded-none border-b p-0", className)}>
      {tabs.map((t) => (
        <TabsTrigger key={t.value} value={t.value} className="h-10 flex-none rounded-md pb-2 data-active:text-foreground group-data-horizontal/tabs:after:bottom-[-1px] focus-visible:border-transparent focus-visible:bg-muted focus-visible:ring-0 focus-visible:outline-none px-1.5">
          {t.label}
          {t.count !== undefined && (
            <span className="ml-0.5 text-xs font-normal text-muted-foreground tabular-nums">{t.count}</span>
          )}
        </TabsTrigger>
      ))}
    </TabsList>
  );
}
