
import { Search } from "lucide-react";
import type { ComponentProps } from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** A search box with a magnifier; its label is the accessible name (shown as the placeholder). */
export function SearchField({ label, className, ...props }: Omit<ComponentProps<typeof Input>, "type" | "aria-label"> & { label: string }) {
  return (
    <div className={cn("relative min-w-0", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input type="search" aria-label={label} placeholder={label} className="pl-10" {...props} />
    </div>
  );
}

/** The row above a list: search on the left, buttons on the right; wraps on small screens. */
export function Toolbar({ children, className, ...props }: ComponentProps<"div">) {
  return (
    <div className={cn("mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center", className)} {...props}>
      {children}
    </div>
  );
}
