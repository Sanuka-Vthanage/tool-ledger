import { Moon, Sun } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { EASE } from "@/components/app/motion";
import { Button } from "@/components/ui/button";
import { useThemeReveal } from "@/hooks/use-theme-reveal";

/** Switches between light and dark. Following the device's theme is a choice on the settings page. */
export function ThemeToggle() {
  const { dark, change } = useThemeReveal();
  const next = dark ? "light" : "dark";
  return (
    <Button variant="ghost" size="icon" aria-label={`Switch to ${next} theme`} onClick={(e) => change(next, e.currentTarget)}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={next} initial={{ rotate: -90, scale: 0.4, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }} exit={{ rotate: 90, scale: 0.4, opacity: 0 }} transition={{ duration: 0.18, ease: EASE }}>
          {dark ? <Moon className="size-4" aria-hidden /> : <Sun className="size-4" aria-hidden />}
        </motion.span>
      </AnimatePresence>
    </Button>
  );
}
