
import { useId, type FormEvent, type ReactNode } from "react";

import { ErrorMessage } from "@/components/app/Feedback";
import { StepPanel, Stepper } from "@/components/app/Stepper";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { Steps } from "@/hooks/use-steps";
import { cn } from "@/lib/utils";

const SIZES = { md: "sm:max-w-lg", lg: "sm:max-w-2xl", xl: "sm:max-w-4xl" } as const;

/**
 * A form in a modal dialog: title and description, the form's groups, an error line, and Cancel / submit in a footer
 * that stays in view while the body scrolls. With `steps`, the children are the open step's fields and the footer moves
 * between steps; Enter opens the next step, and saves only on the last one.
 */
export function FormDialog({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  submitLabel,
  busyLabel,
  busy = false,
  error,
  onSubmit,
  size = "md",
  children,
  submitDisabled = false,
  destructive = false,
  steps,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  submitLabel: ReactNode;
  busyLabel?: ReactNode;
  busy?: boolean;
  error?: string;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  size?: keyof typeof SIZES;
  children: ReactNode;
  submitDisabled?: boolean;
  destructive?: boolean;
  steps?: Steps;
}) {
  const guided = steps && !steps.free;
  const canSave = !guided || steps.last || steps.early;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className={SIZES[size]}>
        <form
          onSubmit={(e) => {
            // While busy the submit button stays focusable (aria-disabled, not disabled), so focus is not lost; a
            // second submit does nothing.
            if (busy) return e.preventDefault();
            // Dialogs opened from a page's form are portals, but React still bubbles their submit to that form.
            e.stopPropagation();
            const pressed = (e.nativeEvent as SubmitEvent).submitter;
            if (guided && pressed?.dataset.step === "next") {
              e.preventDefault();
              return steps.next();
            }
            onSubmit(e);
          }}
          className="contents"
          noValidate
        >
          <DialogHeader className="-mx-5 border-b px-5 pb-4">
            <DialogTitle>{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
          </DialogHeader>
          {/* min-w-0 and a minmax(0,1fr) column: long content (a file name, a code) truncates instead of widening the dialog. */}
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
            {steps && <Stepper steps={steps} />}
            {error ? <ErrorMessage className="mb-0">{error}</ErrorMessage> : null}
            {steps ? (
              <StepPanel steps={steps} className="sm:min-h-72">
                {children}
              </StepPanel>
            ) : (
              children
            )}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant={guided ? "ghost" : "outline"} className={guided ? "sm:mr-auto" : undefined}>
                Cancel
              </Button>
            </DialogClose>
            {guided && steps.index > 0 && (
              <Button type="button" variant="outline" onClick={steps.back}>
                Back
              </Button>
            )}
            {/* First of the two submit buttons, so it is the one Enter presses. */}
            {guided && !steps.last && (
              <Button key="next" type="submit" data-step="next" variant={steps.early ? "outline" : "default"}>
                Next
              </Button>
            )}
            {canSave && (
              <Button
                key="save"
                type="submit"
                variant={destructive ? "destructive" : "default"}
                disabled={submitDisabled}
                aria-disabled={busy || undefined}
                className={busy ? "opacity-50" : undefined}
                // The second half of a double click on Next must not save.
                onClick={(e) => e.detail > 1 && e.preventDefault()}
              >
                {busy && busyLabel ? busyLabel : submitLabel}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A named group of fields. `stack` (in dialogs): a small heading above the fields, groups divided by a rule. `side`
 * (on pages): the heading and its description in a column on the left of the fields from md up.
 */
export function FormSection({
  title,
  description,
  children,
  columns = 1,
  layout = "stack",
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  columns?: 1 | 2 | 3;
  layout?: "stack" | "side";
  className?: string;
}) {
  const id = useId();
  const grid = columns === 3 ? "sm:grid-cols-2 lg:grid-cols-3" : columns === 2 ? "sm:grid-cols-2" : "";
  return (
    <div
      role="group"
      aria-labelledby={id}
      className={cn(
        layout === "side"
          ? "grid gap-x-8 gap-y-3 border-b py-5 first:pt-0 last:border-0 last:pb-0 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]"
          : "grid gap-4 border-t pt-5 first:border-0 first:pt-0",
        className,
      )}
    >
      <div className="space-y-1">
        <h3 id={id} className="text-base font-semibold">
          {title}
        </h3>
        {description && <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      <div className={cn("grid min-w-0 gap-4", grid)}>{children}</div>
    </div>
  );
}
