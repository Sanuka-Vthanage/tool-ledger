import { useTheme } from "next-themes";
import { flushSync } from "react-dom";

export type ThemeChoice = "light" | "dark" | "system";

const resolve = (choice: ThemeChoice): "light" | "dark" => (choice !== "system" ? choice : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

/** Changes the theme. The new one opens as a circle out of the control that was used, where the browser can do that. */
export function useThemeReveal() {
  const { theme, resolvedTheme, setTheme } = useTheme();

  const change = (choice: ThemeChoice, from: HTMLElement) => {
    const next = resolve(choice);
    const same = next === resolvedTheme;
    if (same || !("startViewTransition" in document) || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTheme(choice);
      return;
    }
    const box = from.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const root = document.documentElement;
    root.classList.add("theme-reveal");
    const transition = document.startViewTransition(() => {
      flushSync(() => setTheme(choice));
      // next-themes does this in an effect, which may be too late for the picture the browser takes of the new theme.
      root.classList.toggle("dark", next === "dark");
      root.classList.toggle("light", next === "light");
      root.style.colorScheme = next;
    });
    transition.ready
      .then(() =>
        root.animate(
          { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
          { duration: 480, easing: "cubic-bezier(0.4, 0, 0.2, 1)", pseudoElement: "::view-transition-new(root)" },
        ),
      )
      // Skipped by the browser, for example when clicked again or in a hidden tab. The theme itself has changed.
      .catch(() => undefined);
    void transition.finished.finally(() => root.classList.remove("theme-reveal"));
  };

  return { choice: (theme ?? "system") as ThemeChoice, dark: resolvedTheme === "dark", change };
}
