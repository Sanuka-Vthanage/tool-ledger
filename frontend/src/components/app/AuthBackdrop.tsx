import { useId } from "react";

import { AbstractMotif } from "@/components/app/AbstractMotif";
import { cn } from "@/lib/utils";

/**
 * The panel beside the sign-in form: a faint dot grid under the logo's shapes as large thin outlines, which drift slowly
 * (off for reduced motion). Decorative: hidden from assistive technology.
 */
export function AuthBackdrop({ className }: { className?: string }) {
  const dots = `${useId().replace(/:/g, "")}-dots`;
  return (
    // The motif fills its bands with the page colour, so inside the panel that is the panel's own colour.
    <div aria-hidden className={cn("pointer-events-none relative overflow-hidden bg-sidebar [--background:var(--sidebar)]", className)}>
      <svg focusable="false" className="absolute inset-0 size-full">
        <defs>
          <pattern id={dots} width="22" height="22" patternUnits="userSpaceOnUse">
            <circle cx="1.5" cy="1.5" r="1.1" className="fill-foreground" fillOpacity="0.13" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${dots})`} />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <div className="auth-drift aspect-square w-[min(44rem,95%)] opacity-30">
          <AbstractMotif className="size-full" />
        </div>
      </div>
    </div>
  );
}
