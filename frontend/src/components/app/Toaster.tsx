
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Toast as ToastPrimitive } from "radix-ui";
import { useSyncExternalStore } from "react";

import { EASE } from "@/components/app/motion";
import { dismissToast, subscribeToasts, toastSnapshot, type ToastItem } from "@/lib/toast";
import { cn } from "@/lib/utils";

/** How long a toast stays: errors longer, so there is time to read them. */
const DURATION = { success: 4000, info: 5000, error: 9000 } as const;

const ICON = { success: CircleCheck, info: Info, error: CircleAlert } as const;

/**
 * The app's toasts, bottom right: white, a hairline and one soft shadow (a floating layer), a green check for success
 * and red for errors. Radix announces each one to screen readers (errors assertively), pauses the timer while
 * hovered or focused, and closes on swipe or Escape.
 */
export function Toaster() {
  const items = useSyncExternalStore(subscribeToasts, toastSnapshot);
  return (
    <ToastPrimitive.Provider swipeDirection="right" label="Notifications">
      <AnimatePresence initial={false}>
        {items.map((t) => (
          <ToastCard key={t.id} t={t} />
        ))}
      </AnimatePresence>
      {/* Alt+T reaches the toasts. */}
      <ToastPrimitive.Viewport hotkey={["altKey", "KeyT"]} className="no-print fixed right-0 bottom-0 z-[100] m-0 flex max-h-svh w-full max-w-[26rem] list-none flex-col gap-2 p-4 outline-none" />
    </ToastPrimitive.Provider>
  );
}

function ToastCard({ t }: { t: ToastItem }) {
  const Icon = ICON[t.kind];
  return (
    <ToastPrimitive.Root
      asChild
      forceMount
      duration={DURATION[t.kind]}
      type={t.kind === "error" ? "foreground" : "background"}
      onOpenChange={(open) => open || dismissToast(t.id)}
    >
      <motion.li
        layout
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, x: 24, transition: { duration: 0.15 } }}
        transition={{ duration: 0.22, ease: EASE }}
        data-kind={t.kind}
        className="flex items-start gap-2.5 rounded-lg border bg-popover px-3.5 py-3 text-sm text-popover-foreground shadow-lg shadow-black/5"
      >
        <Icon
          aria-hidden
          className={cn("mt-0.5 size-4 shrink-0", t.kind === "success" && "text-success", t.kind === "error" && "text-destructive", t.kind === "info" && "text-muted-foreground")}
        />
        <ToastPrimitive.Description className="min-w-0 flex-1 break-words whitespace-pre-line">{t.message}</ToastPrimitive.Description>
        <ToastPrimitive.Close aria-label="Close" className="-m-1 shrink-0 rounded p-1 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
          <X className="size-3.5" aria-hidden />
        </ToastPrimitive.Close>
      </motion.li>
    </ToastPrimitive.Root>
  );
}
