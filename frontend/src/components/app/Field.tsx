
import { CircleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * A labelled form control with an optional hint under it, an optional unit shown inside the control's right edge
 * (`suffix`, e.g. "mm") and an optional error that slides in under it. The control must carry id={id}; with an error,
 * give it aria-invalid and aria-describedby={`${id}-error`}.
 */
export function Field({
  id,
  label,
  hint,
  error,
  suffix,
  children,
  className,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  suffix?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <Label htmlFor={id} className="text-xs font-medium text-foreground/80">
        {label}
      </Label>
      {suffix ? (
        <div className="relative [&_input]:pr-10">
          {children}
          <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground" aria-hidden>
            {suffix}
          </span>
        </div>
      ) : (
        children
      )}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      <AnimatePresence initial={false}>
        {error && (
          <motion.p
            key="error"
            id={`${id}-error`}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16 }}
            className="flex items-center gap-1.5 overflow-hidden text-xs text-destructive"
          >
            <CircleAlert className="size-3.5 shrink-0" aria-hidden />
            {error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
