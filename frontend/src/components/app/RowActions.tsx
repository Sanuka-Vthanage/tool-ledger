
import { MoreHorizontal, type LucideIcon } from "lucide-react";
import { Link } from "@/components/app/Link";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TableCell, TableHead } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

// Every table puts its row actions in the last column, right-aligned: icon buttons for the common ones, and a "…"
// menu for the rest.

/** The header of the Actions column. */
export function ActionsHead({ className }: { className?: string }) {
  return (
    <TableHead scope="col" className={cn("w-px text-right", className)}>
      Actions
    </TableHead>
  );
}

/** The Actions cell: its buttons line up on the right. */
export function RowActions({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <TableCell className={cn("w-px text-right", className)}>
      <div className="relative z-10 flex items-center justify-end gap-1">{children}</div>
    </TableCell>
  );
}

/** A small icon button (or link, with href) with a tooltip; `label` is its accessible name. */
export function IconAction({
  icon: Icon,
  label,
  tip,
  href,
  onClick,
  disabled,
  tone = "default",
}: {
  icon: LucideIcon;
  label: string;
  tip?: string;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  tone?: "default" | "danger" | "primary";
}) {
  const cls = cn(
    "text-muted-foreground hover:text-foreground",
    tone === "danger" && "hover:bg-destructive/10 hover:text-destructive",
    tone === "primary" && "border-border bg-card text-foreground",
  );
  const button = href ? (
    <Button asChild variant={tone === "primary" ? "outline" : "ghost"} size="icon-xs" className={cls}>
      <Link href={href} aria-label={label}>
        <Icon aria-hidden />
      </Link>
    </Button>
  ) : (
    <Button type="button" variant={tone === "primary" ? "outline" : "ghost"} size="icon-xs" className={cls} aria-label={label} onClick={onClick} disabled={disabled}>
      <Icon aria-hidden />
    </Button>
  );
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent>{tip ?? label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export type MoreItem =
  | { label: string; icon?: LucideIcon; onSelect: () => void; danger?: boolean; disabled?: boolean; href?: never }
  | { label: string; icon?: LucideIcon; href: string; danger?: never; disabled?: boolean; onSelect?: never }
  | "separator";

/** The "…" menu of a row (or a page header) with its less common actions. */
export function MoreActions({ label, items, heading, variant = "ghost" }: { label: string; items: MoreItem[]; heading?: string; variant?: "ghost" | "outline" }) {
  const shown = items.filter((x, i) => x !== "separator" || (i > 0 && i < items.length - 1));
  if (!shown.some((x) => x !== "separator")) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={variant} size={variant === "outline" ? "icon" : "icon-xs"} aria-label={label} className={variant === "ghost" ? "text-muted-foreground hover:text-foreground" : ""}>
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {heading && (
          <>
            <DropdownMenuLabel className="text-xs text-muted-foreground">{heading}</DropdownMenuLabel>
            <DropdownMenuSeparator />
          </>
        )}
        {shown.map((it, i) =>
          it === "separator" ? (
            <DropdownMenuSeparator key={`sep-${i}`} />
          ) : it.href ? (
            <DropdownMenuItem key={it.label} asChild disabled={it.disabled ?? false}>
              <Link href={it.href}>
                {it.icon && <it.icon aria-hidden />} {it.label}
              </Link>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem key={it.label} onSelect={it.onSelect} disabled={it.disabled ?? false} variant={it.danger ? "destructive" : "default"}>
              {it.icon && <it.icon aria-hidden />} {it.label}
            </DropdownMenuItem>
          ),
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
