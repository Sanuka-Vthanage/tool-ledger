import { useEffect, useState } from "react";
import type { FieldValues, Path, UseFormReturn } from "react-hook-form";

import { ApiError } from "@/lib/api";

export type StepDef<T extends FieldValues> = {
  label: string;
  /** Checked before the next step opens. */
  fields: Path<T>[];
  /** Also in this step, but only checked when the form is saved. */
  later?: Path<T>[];
};

export type Steps = {
  labels: string[];
  index: number;
  last: boolean;
  /** Every step can be opened at any time. */
  free: boolean;
  /** The form can be saved before the last step. */
  early: boolean;
  /** The step was changed at least once. */
  moved: boolean;
  go: (index: number) => void;
  back: () => void;
  next: () => void;
};

/** Splits a form into steps. Values typed in one step are kept while another is open. */
export function useSteps<T extends FieldValues>(
  form: UseFormReturn<T>,
  defs: StepDef<T>[],
  { free = false, early = false, check }: { free?: boolean; early?: boolean; /** Anything the schema cannot check. */ check?: (index: number) => boolean } = {},
) {
  const [state, setState] = useState({ index: 0, moved: false, checked: false });
  const { index, checked } = state;
  const go = (to: number) => setState({ index: Math.max(0, Math.min(defs.length - 1, to)), moved: true, checked: false });

  // After Next found a problem, the step is checked again as it is corrected.
  const watched = (defs[index]?.fields ?? []).join(" ");
  useEffect(() => {
    if (!checked || !watched) return;
    const subscription = form.watch(() => void form.trigger(watched.split(" ") as Path<T>[]));
    return () => subscription.unsubscribe();
  }, [checked, form, watched]);

  /** Opens the first step that holds one of these fields ("items.0.quantity" counts as "items"). */
  const reveal = (names: string[]) => {
    const roots = names.map((name) => name.split(".")[0]);
    const at = defs.findIndex((def) => [...def.fields, ...(def.later ?? [])].some((field) => roots.includes(field)));
    if (at >= 0 && at !== index) go(at);
  };

  const steps: Steps = {
    labels: defs.map((def) => def.label),
    index,
    last: index === defs.length - 1,
    free,
    early,
    moved: state.moved,
    go,
    back: () => go(index - 1),
    next: () => {
      void form.trigger(defs[index]?.fields ?? []).then((ok) => {
        const passed = (check?.(index) ?? true) && ok;
        if (passed) go(index + 1);
        else setState((current) => ({ ...current, checked: true }));
      });
    },
  };
  return {
    steps,
    /** For handleSubmit's second argument: shows the first field that needs attention. */
    onInvalid: (errors: object) => reveal(Object.keys(errors)),
    /** For a failed save. */
    onServerError: (error: unknown) => {
      if (error instanceof ApiError) reveal(Object.keys(error.fields));
    },
  };
}
