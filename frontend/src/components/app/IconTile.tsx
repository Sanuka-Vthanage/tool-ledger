import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export type TileTone = "neutral" | "brand" | "orange" | "blue" | "green";

const TONES: Record<TileTone, string> = {
  neutral: "border bg-background text-muted-foreground",
  brand: "border bg-background text-brand-strong",
  orange: "border bg-background text-tile-orange-foreground",
  blue: "border bg-background text-tile-blue-foreground",
  green: "border bg-background text-tile-green-foreground",
};

const SIZES = { sm: "size-7 rounded-lg [&>svg]:size-3.5", md: "size-8 rounded-[10px] [&>svg]:size-4", lg: "size-10 rounded-xl [&>svg]:size-5" } as const;

/** A small square holding a line icon on white with a hairline: a grey icon by default, or a coloured one for key marks. */
export function IconTile({ icon: Icon, tone = "neutral", size = "md", className }: { icon: LucideIcon; tone?: TileTone; size?: keyof typeof SIZES; className?: string }) {
  return (
    <span className={cn("grid shrink-0 place-items-center", SIZES[size], TONES[tone], className)} aria-hidden>
      <Icon />
    </span>
  );
}
