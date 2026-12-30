import { useQuery } from "@tanstack/react-query";
import {
  ChevronsLeft,
  CirclePlus,
  Gauge,
  KeyRound,
  LogOut,
  Moon,
  Package,
  Receipt,
  Sun,
  SunMoon,
  UserCog,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { Fragment, Suspense, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router";

import { can, useSession, type Area } from "@/app/session";
import { CrumbProvider, useCrumbLabel } from "@/components/app/crumbs";
import { LoadingState } from "@/components/app/Feedback";
import { Link } from "@/components/app/Link";
import { Logo, LogoMark } from "@/components/app/Logo";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { ChangePasswordDialog } from "@/features/auth/ChangePasswordDialog";
import { api, messageOf } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/labels";
import { toast } from "@/lib/toast";
import type { Role, User } from "@/lib/types";

type NavItem = { href: string; label: string; icon: LucideIcon; area?: Area };

const NAV: { label: string; items: NavItem[] }[] = [
  { label: "Overview", items: [{ href: "/", label: "Dashboard", icon: Gauge }] },
  {
    label: "Counter",
    items: [
      { href: "/rentals", label: "Rentals", icon: Wrench, area: "rentals" },
      { href: "/sales", label: "Sales", icon: Receipt, area: "sales" },
      { href: "/customers", label: "Customers", icon: Users, area: "customers" },
    ],
  },
  { label: "Stock", items: [{ href: "/inventory", label: "Inventory", icon: Package, area: "inventory" }] },
  { label: "Administration", items: [{ href: "/staff", label: "Staff", icon: UserCog, area: "staff" }] },
];

const CREATE: NavItem[] = [
  { href: "/rentals/new", label: "New rental", icon: CirclePlus, area: "rentals" },
  { href: "/sales/new", label: "New sale", icon: CirclePlus, area: "sales" },
];

const allowed = (role: Role) => (item: NavItem) => !item.area || can(role, item.area);

const CRUMBS: Record<string, string> = {
  rentals: "Rentals",
  sales: "Sales",
  customers: "Customers",
  inventory: "Inventory",
  staff: "Staff",
  new: "New",
};

function Crumbs() {
  const { pathname } = useLocation();
  const named = useCrumbLabel();
  const parts = pathname.split("/").filter(Boolean);
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap text-[13px]">
        {parts.length === 0 && (
          <BreadcrumbItem>
            <BreadcrumbPage className="font-medium">Dashboard</BreadcrumbPage>
          </BreadcrumbItem>
        )}
        {parts.map((part, i) => {
          const last = i === parts.length - 1;
          const label = (last && named) || CRUMBS[part] || "…";
          return (
            <Fragment key={part}>
              {i > 0 && <BreadcrumbSeparator />}
              <BreadcrumbItem className={last ? "min-w-0" : ""}>
                {last ? (
                  <BreadcrumbPage className="truncate font-medium">{label}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink asChild>
                    <Link href={`/${parts.slice(0, i + 1).join("/")}`}>{label}</Link>
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Theme">
          <Sun className="size-4 scale-100 rotate-0 transition-transform dark:scale-0 dark:-rotate-90" aria-hidden />
          <Moon className="absolute size-4 scale-0 rotate-90 transition-transform dark:scale-100 dark:rotate-0" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="light">
            <Sun aria-hidden /> Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <Moon aria-hidden /> Dark
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <SunMoon aria-hidden /> System
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("") || "?";

function UserAvatar({ user, className }: { user: User; className: string }) {
  return (
    <span className="avatar-ring shrink-0" aria-hidden>
      <Avatar className={className}>
        <AvatarFallback className="bg-muted text-xs font-semibold text-foreground">{initials(user.full_name)}</AvatarFallback>
      </Avatar>
    </span>
  );
}

function AccountMenu({ user }: { user: User }) {
  const { signOut } = useSession();
  const [changing, setChanging] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="rounded-full">
            <span className="sr-only">Your account</span>
            <UserAvatar user={user} className="size-7" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52">
          <DropdownMenuLabel>
            <span className="block text-[13px] font-medium text-foreground">{user.full_name}</span>
            <span className="block text-xs font-normal text-muted-foreground">{ROLE_LABELS[user.role]}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setChanging(true)}>
            <KeyRound aria-hidden /> Change password
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void signOut().catch((e: unknown) => toast.error(messageOf(e)))}>
            <LogOut aria-hidden /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {changing && <ChangePasswordDialog onClose={() => setChanging(false)} />}
    </>
  );
}

function AppSidebar({ user }: { user: User }) {
  const { pathname } = useLocation();
  const { isMobile, setOpenMobile, toggleSidebar } = useSidebar();
  const overdue = useQuery({
    queryKey: ["overdue-count"],
    queryFn: () => api.get<{ count: number }>("/dashboard/overdue-count"),
    enabled: can(user.role, "rentals"),
    refetchInterval: 5 * 60_000,
  });
  // On a phone the navigation is a sheet over the page: close it once a destination is chosen.
  const close = () => isMobile && setOpenMobile(false);
  const create = CREATE.filter(allowed(user.role));
  const groups = NAV.map((group) => ({ ...group, items: group.items.filter(allowed(user.role)) })).filter((group) => group.items.length > 0);

  return (
    <Sidebar collapsible="icon">
      <nav aria-label="Main" className="contents">
        <SidebarHeader className="gap-3 px-3 pt-3 pb-1 group-data-[collapsible=icon]:px-2">
          <div className="flex h-10 items-center justify-between pl-1 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:pl-0">
            <Link href="/" onClick={close} aria-label="ToolLedger dashboard" className="rounded-md group-data-[collapsible=icon]:hidden">
              <Logo />
            </Link>
            <Link href="/" aria-label="ToolLedger dashboard" className="hidden rounded-md group-data-[collapsible=icon]:block">
              <LogoMark />
            </Link>
            {!isMobile && (
              <Button variant="ghost" size="icon-sm" onClick={toggleSidebar} aria-label="Collapse sidebar" className="text-muted-foreground group-data-[collapsible=icon]:hidden">
                <ChevronsLeft aria-hidden />
              </Button>
            )}
          </div>
          {create.length > 0 && (
            <SidebarMenu>
              {create.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton asChild tooltip={item.label} className="font-medium text-brand-strong hover:text-brand-strong [&>svg]:text-current">
                    <Link href={item.href} onClick={close}>
                      <item.icon aria-hidden />
                      <span>{item.label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          )}
        </SidebarHeader>
        <SidebarContent className="gap-0 px-2">
          {groups.map((group) => (
            <SidebarGroup key={group.label} className="pt-2 pb-0.5">
              <SidebarGroupLabel className="h-7 text-xs font-medium text-muted-foreground">{group.label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map((item) => {
                    const active = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
                    const late = item.href === "/rentals" ? (overdue.data?.count ?? 0) : 0;
                    return (
                      <SidebarMenuItem key={item.href}>
                        <SidebarMenuButton asChild isActive={active} tooltip={item.label} className={active ? "font-semibold data-active:bg-sidebar-active data-active:text-sidebar-active-foreground [&>svg]:text-current" : undefined}>
                          <Link href={item.href} onClick={close} aria-current={active ? "page" : undefined}>
                            <item.icon aria-hidden />
                            <span>{item.label}</span>
                          </Link>
                        </SidebarMenuButton>
                        {late > 0 && (
                          <SidebarMenuBadge className="rounded-full border border-destructive/30 bg-background px-1.5 text-2xs font-semibold text-destructive peer-hover/menu-button:text-destructive peer-data-active/menu-button:text-destructive">
                            {late}
                            <span className="sr-only"> overdue</span>
                          </SidebarMenuBadge>
                        )}
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </SidebarContent>
        <SidebarFooter className="border-t border-sidebar-border p-2 group-data-[collapsible=icon]:hidden">
          <div className="flex items-center gap-2.5 p-1.5">
            <UserAvatar user={user} className="size-8" />
            <div className="min-w-0 leading-tight">
              <p className="truncate text-[13px] font-medium">{user.full_name}</p>
              <p className="truncate text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</p>
            </div>
          </div>
        </SidebarFooter>
      </nav>
    </Sidebar>
  );
}

/** The signed-in frame: a collapsible sidebar (a sheet on phones) and a top bar with breadcrumbs, theme and account. */
export function AppLayout() {
  const { user } = useSession();
  const { pathname } = useLocation();
  useEffect(() => {
    // In braces: newer browsers return a promise from scrollTo, which React would take for a cleanup function.
    window.scrollTo(0, 0);
  }, [pathname]);
  if (!user) return null;
  return (
    <CrumbProvider>
      <SidebarProvider>
        <a href="#main" className="sr-only z-50 rounded-md border bg-background px-3 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
          Skip to content
        </a>
        <AppSidebar user={user} />
        <SidebarInset className="min-w-0 bg-background">
          <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur sm:px-6">
            <SidebarTrigger aria-label="Toggle navigation" className="-ml-1 text-muted-foreground" />
            <span aria-hidden className="mr-1 h-4 w-px bg-border" />
            <Crumbs />
            <div className="ml-auto flex items-center gap-1">
              <ThemeToggle />
              <AccountMenu user={user} />
            </div>
          </header>
          <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 outline-none sm:px-6">
            <Suspense fallback={<LoadingState label="Loading…" rows={5} />}>
              <Outlet />
            </Suspense>
          </main>
        </SidebarInset>
      </SidebarProvider>
    </CrumbProvider>
  );
}
