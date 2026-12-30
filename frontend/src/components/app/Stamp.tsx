import { cn } from "@/lib/utils";

/** A small rubber stamp for lists. Shares the height of a StatusBadge, so rows with either line up. */
export function StampMark({ children }: { children: string }) {
  return (
    <span className="inline-flex h-5 -rotate-4 items-center rounded-[2px] border-[1.5px] border-current px-1.5 text-2xs leading-none font-extrabold tracking-[0.1em] whitespace-nowrap text-success-foreground uppercase outline-1 outline-offset-[1.5px] outline-current/45">
      {children}
    </span>
  );
}

/** A rubber stamp with its date: a tilted double frame, in ink that did not take evenly. One to a page. */
export function Stamp({ label, date, className }: { label: string; date?: string | null; className?: string }) {
  return (
    <div className={cn("relative inline-block shrink-0 -rotate-7 text-center text-success-foreground", className)}>
      <svg aria-hidden className="absolute size-0">
        <filter id="stamp-ink" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4" result="wobble" />
          <feDisplacementMap in="SourceGraphic" in2="wobble" scale="1.6" result="edge" />
          <feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="2" seed="9" />
          <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 5.6" result="gaps" />
          <feComposite in="edge" in2="gaps" operator="in" />
        </filter>
      </svg>
      <div className="rounded-[3px] border-[2.5px] border-current p-[2px]" style={{ filter: "url(#stamp-ink)" }}>
        <div className="border border-current px-4 py-1">
          <p className="mr-[-0.14em] text-[26px] leading-none font-extrabold tracking-[0.14em] uppercase">{label}</p>
          {date && <p className="mt-1 border-t border-current pt-1 text-[11px] leading-none font-semibold tracking-wider whitespace-nowrap uppercase tabular-nums">{date}</p>}
        </div>
      </div>
    </div>
  );
}
