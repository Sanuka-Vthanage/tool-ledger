import type { LucideIcon } from "lucide-react";
import { IconTile } from "@/components/app/IconTile";
import { Link } from "@/components/app/Link";
import type { ReactNode } from "react";

import { TableCell } from "@/components/ui/table";
import { cn } from "@/lib/utils";

/**
 * The first cell of a list row: an icon for the kind of record, its name as a link (foreground text, never link blue)
 * and an optional muted line under it. The link's accessible name is the name alone.
 */
export function EntityCell({
  icon: Icon,
  href,
  children,
  sub,
  className,
}: {
  icon: LucideIcon;
  href: string;
  children: ReactNode;
  sub?: ReactNode;
  className?: string;
}) {
  return (
    <TableCell className={cn("max-w-72", className)}>
      <div className="flex min-w-0 items-center gap-3">
        <IconTile icon={Icon} />
        <div className="min-w-0">
          <EntityLink href={href} className="block truncate">
            {children}
          </EntityLink>
          {sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
        </div>
      </div>
    </TableCell>
  );
}

/** A link to a record in running text or a table: foreground, medium weight, red on hover. */
export function EntityLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("rounded-sm font-medium text-foreground underline-offset-4 transition-colors hover:text-brand-strong hover:underline", className)}>
      {children}
    </Link>
  );
}
