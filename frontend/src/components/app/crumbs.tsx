
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router";

// A record page names itself in the breadcrumbs ("R-2026-0004" rather than "Rental"). The label is kept with the path it
// was set for, so it never leaks onto the next page.

type Crumb = { path: string; label: string } | null;
const Ctx = createContext<{ crumb: Crumb; set: (c: Crumb) => void } | null>(null);

export function CrumbProvider({ children }: { children: ReactNode }) {
  const [crumb, set] = useState<Crumb>(null);
  return <Ctx.Provider value={{ crumb, set }}>{children}</Ctx.Provider>;
}

/** The label the current page set for its last breadcrumb, if any. */
export function useCrumbLabel(): string | undefined {
  const v = useContext(Ctx);
  const pathname = useLocation().pathname;
  return v?.crumb?.path === pathname ? v.crumb.label : undefined;
}

/** Sets the current page's last breadcrumb (no-op outside the signed-in shell). */
export function useSetCrumbLabel(label: string | undefined) {
  const set = useContext(Ctx)?.set;
  // The path is read when the effect runs (a record page mounts once per path), so this needs no router hook.
  useEffect(() => {
    if (!set || !label) return;
    set({ path: window.location.pathname, label });
    return () => set(null);
  }, [set, label]);
}
