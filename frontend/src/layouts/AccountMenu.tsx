import { ChevronsUpDown, KeyRound, LogOut, Settings } from "lucide-react";
import { useState } from "react";

import { useSession } from "@/app/session";
import { Link } from "@/components/app/Link";
import { UserAvatar } from "@/components/app/UserAvatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarMenuButton, useSidebar } from "@/components/ui/sidebar";
import { ChangePasswordDialog } from "@/features/auth/ChangePasswordDialog";
import { messageOf } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/labels";
import { toast } from "@/lib/toast";
import type { User } from "@/lib/types";

/** Who is signed in, their password, and the way out. In the top bar it opens from the avatar, in the sidebar from the user's name. */
export function AccountMenu({ user, place }: { user: User; place: "header" | "sidebar" }) {
  const { signOut } = useSession();
  const { isMobile, setOpenMobile, state } = useSidebar();
  const [changing, setChanging] = useState(false);
  const inSidebar = place === "sidebar";
  // Beside the narrow rail, above the name when the sidebar is open.
  const side = !inSidebar ? "bottom" : !isMobile && state === "collapsed" ? "right" : "top";
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {inSidebar ? (
            <SidebarMenuButton size="lg" className="group-data-[collapsible=icon]:justify-center">
              <span className="sr-only">Your account</span>
              <UserAvatar user={user} className="size-7" />
              <span className="grid min-w-0 flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden">
                <span className="truncate text-sm font-medium">{user.full_name}</span>
                <span className="truncate text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</span>
              </span>
              <ChevronsUpDown className="ml-auto text-muted-foreground group-data-[collapsible=icon]:hidden" aria-hidden />
            </SidebarMenuButton>
          ) : (
            <Button variant="ghost" size="icon" className="rounded-full">
              <span className="sr-only">Your account</span>
              <UserAvatar user={user} className="size-7" />
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent side={side} align={inSidebar ? (side === "right" ? "end" : "start") : "end"} sideOffset={8} className="w-56">
          <DropdownMenuLabel className="font-normal">
            <span className="block truncate text-sm font-medium text-foreground">{user.full_name}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {ROLE_LABELS[user.role]} · {user.username}
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/settings" onClick={() => setOpenMobile(false)}>
              <Settings aria-hidden /> Settings
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setChanging(true)}>
            <KeyRound aria-hidden /> Change password
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void signOut().then(() => toast.success("You are signed out."), (e: unknown) => toast.error(messageOf(e)))}>
            <LogOut aria-hidden /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {changing && <ChangePasswordDialog onClose={() => setChanging(false)} />}
    </>
  );
}
