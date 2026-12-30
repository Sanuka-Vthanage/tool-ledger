
import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";

import { EASE } from "@/components/app/motion";
import { cn } from "@/lib/utils";

/** What a list shows when it has nothing in it: what that means and, if there is one, the next step. */
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: EASE }}
      className={cn("flex flex-col items-center gap-2 rounded-xl border border-dashed bg-card px-6 py-14 text-center", className)}
    >
      {Icon && (
        <span className="relative mb-2 grid size-12 place-items-center" aria-hidden>
          {/* A hex nut, turning slowly. */}
          <svg viewBox="0 0 48 48" fill="none" className="absolute inset-0 size-full stroke-foreground/20 motion-safe:animate-[spin_24s_linear_infinite]">
            <path d="M46 24 35 43H13L2 24 13 5h22z" strokeLinejoin="round" strokeDasharray="4 3" />
          </svg>
          <span className="grid size-9 place-items-center rounded-full border bg-background text-muted-foreground">
            <Icon className="size-4" />
          </span>
        </span>
      )}
      <p className="text-sm font-medium">{title}</p>
      {children && <div className="max-w-sm text-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </motion.div>
  );
}
