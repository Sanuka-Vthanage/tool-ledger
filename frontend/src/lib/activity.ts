/** When someone last touched the app, so that its own background refreshes do not count as use. */

let last = Date.now();

if (typeof window !== "undefined") {
  const seen = () => {
    last = Date.now();
  };
  for (const event of ["pointerdown", "pointermove", "keydown", "wheel"]) window.addEventListener(event, seen, { capture: true, passive: true });
}

/** Milliseconds since the last key press, tap, scroll or mouse movement. */
export const idleFor = (): number => Date.now() - last;
