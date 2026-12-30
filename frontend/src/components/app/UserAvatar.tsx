import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import type { User } from "@/lib/types";
import { cn } from "@/lib/utils";

const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("") || "?";

export function UserAvatar({ user, className, fallbackClassName }: { user: User; className: string; fallbackClassName?: string }) {
  return (
    <span className="avatar-ring shrink-0" aria-hidden>
      <Avatar className={className}>
        <AvatarFallback className={cn("bg-muted text-xs font-semibold text-foreground", fallbackClassName)}>{initials(user.full_name)}</AvatarFallback>
      </Avatar>
    </span>
  );
}
