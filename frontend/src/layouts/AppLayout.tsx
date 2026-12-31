import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  ChartColumn,
  ChevronsLeft,
  CirclePlus,
  Gauge,
  Package,
  Receipt,
  Settings,
  UserCog,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Fragment, Suspense, useEffect } from "react";
import { Outlet, useLocation } from "react-router";

import { can, useSession, type Area } from "@/app/session";
import { AbstractMotif } from "@/components/app/AbstractMotif";
import { CrumbProvider, useCrumbLabel } from "@/components/app/crumbs";
import { Link } from "@/components/app/Link";
import { Logo, LogoMark } from "@/components/app/Logo";
import { PageSkeleton } from "@/components/app/Skeletons";
import { ThemeToggle } from "@/components/app/ThemeToggle";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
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
import { AccountMenu } from "@/layouts/AccountMenu";
import { api } from "@/lib/api";
import type { Backups, Role, User } from "@/lib/types";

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
  {
    label: "Manage",
    items: [
      { href: "/reports", label: "Reports", icon: ChartColumn, area: "reports" },
      { href: "/staff", label: "Staff", icon: UserCog, area: "staff" },
      { href: "/archive", label: "Archive", icon: Archive, area: "archive" },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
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
  reports: "Reports",
  staff: "Staff",
  archive: "Archive",
  settings: "Settings",
  new: "New",
};

function Crumbs() {
  const { pathname } = useLocation();
  const named = useCrumbLabel();
  const parts = pathname.split("/").filter(Boolean);
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap text-sm">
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

function AppSidebar({ user }: { user: User }) {
  const { pathname } = useLocation();
  const { isMobile, setOpenMobile, toggleSidebar } = useSidebar();
  const overdue = useQuery({
    queryKey: ["overdue-count"],
    queryFn: () => api.get<{ count: number }>("/dashboard/overdue-count"),
    enabled: can(user.role, "rentals"),
    refetchInterval: 5 * 60_000,
  });
  const backups = useQuery({ queryKey: ["backups"], queryFn: () => api.get<Backups>("/backups"), enabled: user.role === "owner", refetchInterval: 5 * 60_000 });
  const badges: Record<string, { text: string | number; meaning: string } | false> = {
    "/rentals": (overdue.data?.count ?? 0) > 0 && { text: overdue.data?.count ?? 0, meaning: "overdue" },
    "/settings": Boolean(backups.data?.attention) && { text: "!", meaning: "backups need attention" },
  };
  // On a phone the navigation is a sheet over the page: close it once a destination is chosen.
  const close = () => isMobile && setOpenMobile(false);
  const create = CREATE.filter(allowed(user.role));
  const groups = NAV.map((group) => ({ ...group, items: group.items.filter(allowed(user.role)) })).filter((group) => group.items.length > 0);

  return (
    <Sidebar collapsible="icon">
      <nav aria-label="Main" className="contents">
        <SidebarHeader className="gap-3 px-4 pt-3 pb-1 group-data-[collapsible=icon]:px-2">
          <div className="flex h-10 items-center justify-between group-data-[collapsible=icon]:justify-center">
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
        <SidebarContent className="gap-0 px-2 group-data-[collapsible=icon]:px-0">
          {groups.map((group) => (
            <SidebarGroup key={group.label} className="pt-2 pb-0.5">
              <SidebarGroupLabel className="h-7 text-xs font-medium text-muted-foreground group-data-[collapsible=icon]:-mt-7">{group.label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map((item) => {
                    const active = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
                    const badge = badges[item.href];
                    return (
                      <SidebarMenuItem key={item.href}>
                        <SidebarMenuButton asChild isActive={active} tooltip={item.label} className={active ? "font-semibold data-active:bg-sidebar-active data-active:text-sidebar-active-foreground [&>svg]:text-current" : undefined}>
                          <Link href={item.href} onClick={close} aria-current={active ? "page" : undefined}>
                            <item.icon aria-hidden />
                            <span>{item.label}</span>
                          </Link>
                        </SidebarMenuButton>
                        {badge && (
                          <SidebarMenuBadge className="rounded-full border border-destructive/30 bg-background px-1.5 text-2xs font-semibold text-destructive peer-hover/menu-button:text-destructive peer-data-active/menu-button:text-destructive">
                            {badge.text}
                            <span className="sr-only"> {badge.meaning}</span>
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
        <SidebarFooter className="border-t border-sidebar-border p-2">
          <SidebarMenu>
            <SidebarMenuItem>
              <AccountMenu user={user} place="sidebar" />
            </SidebarMenuItem>
          </SidebarMenu>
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
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-14 hidden h-96 overflow-hidden md:block [mask-image:linear-gradient(to_bottom,black,transparent)] print:hidden">
            <AbstractMotif className="absolute -top-64 -right-56 size-[44rem] opacity-15" />
          </div>
          <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur sm:px-6">
            <SidebarTrigger aria-label="Toggle navigation" className="-ml-1 text-muted-foreground" />
            <span aria-hidden className="mr-1 h-4 w-px bg-border" />
            <Crumbs />
            <div className="ml-auto flex items-center gap-1">
              <ThemeToggle />
              <AccountMenu user={user} place="header" />
            </div>
          </header>
          <main id="main" tabIndex={-1} className="relative mx-auto w-full max-w-7xl flex-1 px-4 py-6 outline-none sm:px-6">
            <Suspense fallback={<PageSkeleton />}>
              <Outlet />
            </Suspense>
          </main>
        </SidebarInset>
      </SidebarProvider>
    </CrumbProvider>
  );
}
