
import { CircleAlert, CircleCheck } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const enter = { initial: { opacity: 0, y: -6 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -6 }, transition: { duration: 0.18 } };

/**
 * A success message in a live region that is always present, so screen readers announce it when it changes.
 * Empty text shows nothing.
 */
export function Notice({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cn("empty:hidden", className)}>
      <AnimatePresence initial={false}>
        {children ? (
          <motion.div key="notice" {...enter} className="mb-4 flex items-start gap-2 rounded-lg border border-success/35 bg-background px-3 py-2 text-sm text-success-foreground">
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
            <span>{children}</span>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/** An error: announced at once (role="alert"). The alert element carries only the message text. */
export function ErrorMessage({ children, className }: { children: ReactNode; className?: string }) {
  if (!children) return null;
  return (
    <motion.div {...enter} className={cn("mb-4 flex items-start gap-2 rounded-lg border border-destructive/35 bg-background px-3 py-2 text-sm text-destructive", className)}>
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p role="alert" className="whitespace-pre-line">{children}</p>
    </motion.div>
  );
}

/** A loading placeholder: the label is announced, the skeleton rows only show the shape of what is coming. */
export function LoadingState({ label, rows = 3, className }: { label: string; rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-3", className)}>
      <p role="status" className="sr-only">
        {label}
      </p>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}
