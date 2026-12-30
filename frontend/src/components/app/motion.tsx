
import { animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

// The app's shared animations, so every screen moves the same way. MotionConfig (Providers) honours the user's
// reduced-motion setting for all of them.

/** The standard ease: quick out, soft landing. */
export const EASE = [0.22, 1, 0.36, 1] as const;

/** A table row that fades in (and out, inside AnimatePresence). */
export const MotionRow = motion.create(TableRow);

export const rowMotion = {
  initial: { opacity: 0, y: 4 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, x: -8 },
  transition: { duration: 0.2 },
} as const;

/** A staggered entrance for the i-th item of a list (capped so long lists do not wait). */
export function stagger(i: number, base = 0) {
  return {
    initial: { opacity: 0, y: 6 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.28, ease: EASE, delay: base + Math.min(i, 10) * 0.035 },
  } as const;
}

/** Fade and rise in, once. */
export function FadeIn({ children, delay = 0, className, as = "div" }: { children: ReactNode; delay?: number; className?: string; as?: "div" | "section" | "li" }) {
  const C = as === "section" ? motion.section : as === "li" ? motion.li : motion.div;
  return (
    <C initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE, delay }} className={className}>
      {children}
    </C>
  );
}

/** A panel that opens and closes by animating its height (use inside AnimatePresence). */
export function Collapse({ children, className, id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <motion.div
      id={id}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.22, ease: EASE }}
      className={cn("overflow-hidden", className)}
    >
      {children}
    </motion.div>
  );
}

/**
 * A whole number that counts up to its value when it appears (and to each new value after). Display only: the
 * value comes from the server as it is; nothing is computed here. Screen readers get the final number at once.
 */
export function NumberTicker({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const mv = useMotionValue(0);
  const [shown, setShown] = useState(reduce ? value : 0);
  useEffect(() => mv.on("change", (v) => setShown(Math.round(v))), [mv]);
  useEffect(() => {
    if (reduce) {
      mv.jump(value);
      return;
    }
    const c = animate(mv, value, { duration: 0.8, ease: EASE });
    return () => c.stop();
  }, [value, reduce, mv]);
  if (shown === value) {
    return (
      <span ref={ref} className={cn("tabular-nums", className)}>
        {value}
      </span>
    );
  }
  return (
    <span ref={ref} className={cn("tabular-nums", className)}>
      <span aria-hidden>{shown}</span>
      <span className="sr-only">{value}</span>
    </span>
  );
}

/** A thin progress bar whose fill slides to its value. `value` is 0..100. */
export function ProgressBar({ value, className, tone = "brand", label }: { value: number; className?: string; tone?: "brand" | "success"; label: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)} className={cn("h-1 w-full overflow-hidden rounded-full bg-muted", className)}>
      <motion.div
        className={cn("h-full rounded-full", tone === "brand" ? "bg-brand" : "bg-success")}
        initial={{ width: 0 }}
        animate={{ width: `${v}%` }}
        transition={{ duration: 0.6, ease: EASE }}
      />
    </div>
  );
}
