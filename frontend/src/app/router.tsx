import { lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { createBrowserRouter, Navigate, Outlet, useLocation, useRouteError } from "react-router";

import { useCan, useSession, type Area } from "@/app/session";
import { EmptyState } from "@/components/app/EmptyState";
import { Link } from "@/components/app/Link";
import { LogoLoader, LogoMark } from "@/components/app/Logo";
import { Button } from "@/components/ui/button";
import { SetupPage } from "@/features/auth/SetupPage";
import { SignInPage } from "@/features/auth/SignInPage";
import { AppLayout } from "@/layouts/AppLayout";

function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return lazy(async () => ({ default: (await load())[name] }));
}

const DashboardPage = page(() => import("@/features/dashboard/DashboardPage"), "DashboardPage");
const RentalsPage = page(() => import("@/features/rentals/RentalsPage"), "RentalsPage");
const NewRentalPage = page(() => import("@/features/rentals/NewRentalPage"), "NewRentalPage");
const RentalPage = page(() => import("@/features/rentals/RentalPage"), "RentalPage");
const SalesPage = page(() => import("@/features/sales/SalesPage"), "SalesPage");
const NewSalePage = page(() => import("@/features/sales/NewSalePage"), "NewSalePage");
const SalePage = page(() => import("@/features/sales/SalePage"), "SalePage");
const CustomersPage = page(() => import("@/features/customers/CustomersPage"), "CustomersPage");
const CustomerPage = page(() => import("@/features/customers/CustomerPage"), "CustomerPage");
const InventoryPage = page(() => import("@/features/inventory/InventoryPage"), "InventoryPage");
const ItemPage = page(() => import("@/features/inventory/ItemPage"), "ItemPage");
const StaffPage = page(() => import("@/features/staff/StaffPage"), "StaffPage");
const ArchivePage = page(() => import("@/features/archive/ArchivePage"), "ArchivePage");
const ReportsPage = page(() => import("@/features/reports/ReportsPage"), "ReportsPage");
const SettingsPage = page(() => import("@/features/settings/SettingsPage"), "SettingsPage");
const PrintSalePage = page(() => import("@/features/print/PrintPages"), "PrintSalePage");
const PrintRentalPage = page(() => import("@/features/print/PrintPages"), "PrintRentalPage");
const PrintReportPage = page(() => import("@/features/print/PrintReportPage"), "PrintReportPage");

function Splash({ children }: { children?: ReactNode }) {
  return (
    <main className="grid min-h-svh place-items-center p-6 text-center">
      <div className="flex max-w-sm flex-col items-center gap-4">
        {children ? (
          <>
            <LogoMark className="size-10 rounded-xl" />
            {children}
          </>
        ) : (
          <LogoLoader label="Loading ToolLedger…" />
        )}
      </div>
    </main>
  );
}

/** Lets signed-in people through and sends everyone else to sign in, remembering where they were going. */
function SignedIn() {
  const { user, loading, problem, retry } = useSession();
  const { pathname, search } = useLocation();
  if (loading) return <Splash />;
  if (problem) {
    return (
      <Splash>
        <p role="alert">{problem.message}</p>
        <Button onClick={retry}>Try again</Button>
      </Splash>
    );
  }
  if (!user) return <Navigate to={pathname === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(pathname + search)}`} replace />;
  return (
    <Suspense fallback={<Splash />}>
      <Outlet />
    </Suspense>
  );
}

function Allowed({ area }: { area: Area }) {
  const can = useCan();
  if (can(area)) return <Outlet />;
  return (
    <EmptyState title="Not available for your role" action={<BackHome />}>
      Ask the owner if you need to use this page.
    </EmptyState>
  );
}

const BackHome = () => (
  <Button asChild variant="outline">
    <Link href="/">Go to the dashboard</Link>
  </Button>
);

const NotFound = () => (
  <EmptyState title="Page not found" action={<BackHome />}>
    The address may be wrong, or the page may have moved.
  </EmptyState>
);

function Crashed() {
  const error = useRouteError();
  console.error(error);
  return (
    <Splash>
      <p role="alert">This page stopped working. Anything you already saved is safe.</p>
      <Button onClick={() => window.location.reload()}>Reload</Button>
    </Splash>
  );
}

const area = (name: Area, children: { path: string; Component: ComponentType }[]) => ({ element: <Allowed area={name} />, children });

export const router = createBrowserRouter([
  {
    errorElement: <Crashed />,
    children: [
      { path: "/sign-in", Component: SignInPage },
      { path: "/setup", Component: SetupPage },
      {
        Component: SignedIn,
        children: [
          area("sales", [{ path: "/sales/:id/print", Component: PrintSalePage }]),
          area("rentals", [{ path: "/rentals/:id/print", Component: PrintRentalPage }]),
          area("reports", [{ path: "/reports/print", Component: PrintReportPage }]),
          {
            Component: AppLayout,
            children: [
              { path: "/", Component: DashboardPage },
              area("rentals", [
                { path: "/rentals", Component: RentalsPage },
                { path: "/rentals/new", Component: NewRentalPage },
                { path: "/rentals/:id", Component: RentalPage },
              ]),
              area("sales", [
                { path: "/sales", Component: SalesPage },
                { path: "/sales/new", Component: NewSalePage },
                { path: "/sales/:id", Component: SalePage },
              ]),
              area("customers", [{ path: "/customers", Component: CustomersPage }]),
              area("editCustomers", [{ path: "/customers/:id", Component: CustomerPage }]),
              area("inventory", [
                { path: "/inventory", Component: InventoryPage },
                { path: "/inventory/:id", Component: ItemPage },
              ]),
              { path: "/settings", Component: SettingsPage },
              area("reports", [{ path: "/reports", Component: ReportsPage }]),
              area("staff", [{ path: "/staff", Component: StaffPage }]),
              area("archive", [{ path: "/archive", Component: ArchivePage }]),
              { path: "*", Component: NotFound },
            ],
          },
        ],
      },
    ],
  },
]);
