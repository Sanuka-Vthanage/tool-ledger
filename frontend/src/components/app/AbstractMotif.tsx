import { LEDGER, NUT } from "@/components/app/Logo";
import { cn } from "@/lib/utils";

/** The logo's shapes, enlarged to thin grey outlines. Decorative: hidden from assistive technology and never clickable. */
export function AbstractMotif({ className }: { className?: string }) {
  return (
    <svg aria-hidden focusable="false" viewBox="0 0 32 32" fill="none" strokeLinecap="round" strokeLinejoin="round" className={cn("pointer-events-none stroke-foreground", className)}>
      {/* Each shape as a hollow band: a wide line with a slightly narrower one of the page's own colour over it. */}
      {[NUT, ...LEDGER].map((d) => (
        <g key={d}>
          <path d={d} strokeWidth="2.9" />
          <path d={d} strokeWidth="2.82" className="stroke-background" />
        </g>
      ))}
    </svg>
  );
}
