import { Wrench } from "lucide-react";

import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-lg bg-brand text-brand-foreground [&>svg]:size-4", className)}>
      <Wrench />
    </span>
  );
}

export function Logo({ size = "sm" }: { size?: "sm" | "lg" }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark className={size === "lg" ? "size-10 rounded-xl [&>svg]:size-5.5" : undefined} />
      <span className={cn("font-semibold tracking-tight", size === "lg" ? "text-xl" : "text-[15px]")}>ToolLedger</span>
    </span>
  );
}
