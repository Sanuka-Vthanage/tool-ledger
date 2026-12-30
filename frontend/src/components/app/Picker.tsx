import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type PickerOption = { value: string; label: string; sub?: string; right?: string; disabled?: boolean };

const SHOWN = 50;

/** A searchable list to choose one record from. Matches every typed word against the name and the line under it. */
export function Picker({
  id,
  options,
  value,
  onChange,
  placeholder,
  searchLabel,
  empty = "Nothing matches.",
  invalid,
  describedBy,
  label,
  clearLabel,
  create,
  problem,
}: {
  id: string;
  options: PickerOption[];
  value: string | null;
  onChange: (value: string | null) => void;
  placeholder: string;
  searchLabel: string;
  empty?: string;
  invalid?: boolean;
  describedBy?: string;
  /** The accessible name when no <label> points at the picker. */
  label?: string;
  /** Adds a first choice that clears the value, for example "Walk-in customer". */
  clearLabel?: string;
  /** Adds a last choice that makes a new record. */
  create?: { label: string; onSelect: (typed: string) => void };
  /** The list could not be loaded: what went wrong, and a way to try again. */
  problem?: { message: string; retry: () => void };
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const chosen = options.find((option) => option.value === value);
  const matches = useMemo(() => {
    const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
    return options.filter((option) => {
      const text = `${option.label} ${option.sub ?? ""}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [options, typed]);

  const pick = (next: string | null) => {
    onChange(next);
    setOpen(false);
  };

  return (
    // Modal, so its list scrolls and takes focus when the picker is inside a dialog.
    <Popover modal open={open} onOpenChange={(next) => (setOpen(next), setTyped(""))}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label={label ? `${label}: ${chosen?.label ?? placeholder}` : undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className="flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 text-left text-[16px] transition-[border-color,box-shadow] duration-150 outline-none hover:border-foreground/25 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/15 md:text-sm dark:bg-input/20"
        >
          <span className={cn("truncate", !chosen && !clearLabel && "text-muted-foreground")}>{chosen?.label ?? clearLabel ?? placeholder}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-72 max-w-[calc(100vw-2rem)]">
        <Command shouldFilter={false} label={searchLabel}>
          <CommandInput value={typed} onValueChange={setTyped} placeholder={searchLabel} aria-label={searchLabel} />
          <CommandList>
            {problem && (
              <div className="grid justify-items-start gap-2 p-2.5 text-sm">
                <p role="alert" className="text-destructive">
                  {problem.message}
                </p>
                <Button type="button" variant="outline" size="sm" onClick={problem.retry}>
                  Try again
                </Button>
              </div>
            )}
            {!problem && matches.length === 0 && <CommandEmpty>{empty}</CommandEmpty>}
            {clearLabel && !typed && (
              <CommandItem value="none" onSelect={() => pick(null)}>
                <span className="flex-1">{clearLabel}</span>
                {value === null && <Check className="size-4" aria-hidden />}
              </CommandItem>
            )}
            {matches.slice(0, SHOWN).map((option) => (
              <CommandItem key={option.value} value={option.value} disabled={option.disabled} onSelect={() => pick(option.value)}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{option.label}</span>
                  {option.sub && <span className="block truncate text-xs text-muted-foreground">{option.sub}</span>}
                </span>
                {option.right && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{option.right}</span>}
                {option.value === value && <Check className="size-4 shrink-0" aria-hidden />}
              </CommandItem>
            ))}
            {matches.length > SHOWN && <p className="px-2.5 py-2 text-xs text-muted-foreground">{matches.length - SHOWN} more. Type to narrow the list.</p>}
            {create && (
              <CommandItem
                value="create"
                onSelect={() => {
                  setOpen(false);
                  create.onSelect(typed.trim());
                }}
                className="font-medium text-brand-strong data-[selected=true]:text-brand-strong"
              >
                <Plus className="size-4" aria-hidden /> {create.label}
              </CommandItem>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
