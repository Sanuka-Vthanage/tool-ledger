import { Check } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

import type { Steps } from "@/hooks/use-steps";
import { cn } from "@/lib/utils";

/**
 * Where you are in a form with steps. Steps already done can be opened again; later ones are reached with Next. When
 * every step is open from the start (`free`, for editing) they are plain tabs without numbers.
 */
export function Stepper({ steps, className }: { steps: Steps; className?: string }) {
  const { labels, index, free, go } = steps;
  if (free) {
    return (
      <nav aria-label="Sections" className={cn("flex gap-1 overflow-x-auto rounded-lg bg-muted p-1", className)}>
        {labels.map((label, i) => (
          <button
            key={label}
            type="button"
            aria-current={i === index ? "step" : undefined}
            onClick={() => go(i)}
            className={cn(
              "h-7 flex-1 rounded-md border border-transparent px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-offset-0",
              i === index && "border-border bg-background text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </nav>
    );
  }
  return (
    <nav aria-label="Steps" className={className}>
      <p className="mb-2 text-sm font-medium sm:hidden">
        <span className="text-muted-foreground">
          Step {index + 1} of {labels.length}:
        </span>{" "}
        {labels[index]}
      </p>
      <ol className="flex gap-1.5 sm:gap-3">
        {labels.map((label, i) => {
          const done = i < index;
          const now = i === index;
          const body = (
            <>
              <span
                aria-hidden
                className={cn(
                  "hidden size-5.5 shrink-0 place-items-center rounded-full border text-xs font-semibold tabular-nums sm:grid [&>svg]:size-3",
                  now && "border-brand bg-brand text-brand-foreground",
                  done && "border-foreground/30 text-foreground",
                  !now && !done && "text-muted-foreground",
                )}
              >
                {done ? <Check strokeWidth={2.5} /> : i + 1}
              </span>
              <span className={cn("sr-only truncate sm:not-sr-only", now ? "font-semibold" : "font-medium", !now && !done && "text-muted-foreground")}>{label}</span>
              {done && <span className="sr-only"> (done)</span>}
            </>
          );
          const cls = cn("flex w-full min-w-0 items-center gap-2 border-t-2 pt-1 text-left text-sm sm:pt-3", now ? "border-brand" : done ? "border-foreground/30" : "border-border");
          return (
            <li key={label} className="min-w-0 flex-1" aria-current={now ? "step" : undefined}>
              {done ? (
                <button type="button" onClick={() => go(i)} className={cn(cls, "underline-offset-4 hover:underline")}>
                  {body}
                </button>
              ) : (
                <span className={cls}>{body}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** The fields of the open step. It takes the focus when the step changes, so keyboard and screen reader users follow along. */
export function StepPanel({ steps, children, className }: { steps: Steps; children: ReactNode; className?: string }) {
  return (
    <Panel
      key={steps.index}
      focus={steps.moved && !steps.free}
      label={steps.free ? `${steps.labels[steps.index]} fields` : `Step ${steps.index + 1} of ${steps.labels.length}: ${steps.labels[steps.index]}`}
      className={className}
    >
      {children}
    </Panel>
  );
}

function Panel({ focus, label, children, className }: { focus: boolean; label: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  return (
    <div ref={ref} role="group" aria-label={label} tabIndex={-1} className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5 outline-none motion-safe:animate-in motion-safe:duration-200 motion-safe:fade-in-0", className)}>
      {children}
    </div>
  );
}
