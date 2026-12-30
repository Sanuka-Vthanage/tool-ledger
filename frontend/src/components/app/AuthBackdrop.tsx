import { useId } from "react";

// The backdrop of the sign-in pages: a faint dot grid that fades out towards the centre so the form sits on a clean
// surface, and overlapping squares as thin grey outlines that drift slowly (off for reduced motion). Decorative:
// hidden from assistive technology.

export function AuthBackdrop() {
  const id = useId().replace(/:/g, "");
  const dots = `${id}-dots`;
  const fade = `${id}-fade`;
  const mask = `${id}-mask`;
  return (
    <svg
      aria-hidden
      focusable="false"
      className="pointer-events-none fixed inset-0 -z-10 size-full"
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <pattern id={dots} width="22" height="22" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="1.1" className="fill-foreground" fillOpacity="0.13" />
        </pattern>
        <radialGradient id={fade} cx="50%" cy="48%" r="60%">
          <stop offset="0.3" stopColor="black" />
          <stop offset="0.9" stopColor="white" />
        </radialGradient>
        <mask id={mask}>
          <rect width="1440" height="900" fill={`url(#${fade})`} />
        </mask>
      </defs>
      <rect width="1440" height="900" className="fill-background" />
      <g mask={`url(#${mask})`}>
        <rect width="1440" height="900" fill={`url(#${dots})`} />
        {/* One small yellow mark is the only colour. */}
        <g fill="none" strokeWidth="1.5" className="stroke-foreground">
          <g className="auth-drift">
            <rect x="1120" y="560" width="180" height="180" strokeOpacity="0.16" />
            <rect x="1200" y="640" width="180" height="180" strokeOpacity="0.1" />
          </g>
          <g className="auth-drift auth-drift-slow">
            <rect x="110" y="90" width="130" height="130" strokeOpacity="0.14" />
            <rect x="170" y="150" width="130" height="130" strokeOpacity="0.09" />
          </g>
        </g>
        <rect x="1196" y="636" width="8" height="8" className="fill-brand" />
      </g>
    </svg>
  );
}
