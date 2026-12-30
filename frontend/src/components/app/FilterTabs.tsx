import { cn } from "@/lib/utils";

/** One choice out of a few that narrows a list, with an optional count on each. */
export function FilterTabs<V extends string>({ label, options, value, onChange }: { label: string; options: { value: V; label: string; count?: number }[]; value: V; onChange: (value: V) => void }) {
  return (
    <div role="group" aria-label={label} className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-muted p-1">
      {options.map((option) => {
        const on = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(option.value)}
            className={cn(
              "h-7 rounded-md border border-transparent px-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-offset-0",
              on && "border-border bg-background text-foreground",
            )}
          >
            {option.label}
            {option.count !== undefined && <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">{option.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
