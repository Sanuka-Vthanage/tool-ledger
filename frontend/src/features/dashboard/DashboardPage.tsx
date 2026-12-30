import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";

import { useCan } from "@/app/session";
import { Link } from "@/components/app/Link";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { Section } from "@/components/app/Section";
import { DashboardSkeleton } from "@/components/app/Skeletons";
import { StatGrid } from "@/components/app/StatGrid";
import { Button } from "@/components/ui/button";
import { DueSoon, LowStock, Overdue, Owing, Popular, RecentActivity, Till } from "@/features/dashboard/panels";
import { WeekChart } from "@/features/dashboard/WeekChart";
import { api } from "@/lib/api";
import { plural } from "@/lib/labels";
import { isPositive, rupees } from "@/lib/money";
import type { Dashboard } from "@/lib/types";

export function DashboardPage() {
  const can = useCan();
  const board = useQuery({ queryKey: ["dashboard"], queryFn: () => api.get<Dashboard>("/dashboard"), refetchInterval: 5 * 60_000 });
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Today's takings, what is owed, what is due back and what is running low."
        actions={
          <>
            {can("sales") && (
              <Button asChild variant="outline">
                <Link href="/sales/new">
                  <Plus aria-hidden /> New sale
                </Link>
              </Button>
            )}
            {can("rentals") && (
              <Button asChild>
                <Link href="/rentals/new">
                  <Plus aria-hidden /> New rental
                </Link>
              </Button>
            )}
          </>
        }
      />
      <QueryView query={board} label="Loading the dashboard…" skeleton={<DashboardSkeleton label="Loading the dashboard…" />}>
        {(data) => (
          <>
            <StatGrid
              items={[
                { label: "Received today", value: rupees(data.today.total), hint: `${rupees(data.yesterday)} yesterday` },
                { label: "Owed to you", value: rupees(data.owed.total), hint: isPositive(data.owed.overdue) ? `${rupees(data.owed.overdue)} on overdue rentals` : undefined },
                { label: "Tools out", value: data.tools_out, hint: `On ${plural(data.rentals_out, "rental")}` },
                { label: "Returned, unpaid", value: data.returned_unpaid, tone: data.returned_unpaid > 0 ? "warning" : "default", hint: data.returned_unpaid > 0 ? "Waiting for payment" : undefined },
              ]}
            />
            {/* Cards in a row share its height. Those a role may not see are left out and the rest move up. */}
            <div className="grid gap-6 lg:grid-cols-2">
              <Section title="This week" description={`${rupees(data.week.total)} received, against ${rupees(data.last_week_so_far)} by this day last week.`}>
                <WeekChart days={data.week.daily} today={data.today.date} />
              </Section>
              <Till till={data.till} />
              <Overdue entries={data.overdue} />
              <DueSoon entries={data.due_soon} />
              {data.owing && <Owing entries={data.owing} />}
              {data.activity.length > 0 && <RecentActivity events={data.activity} />}
              <Popular tools={data.popular} />
              <LowStock items={data.low_stock} />
            </div>
          </>
        )}
      </QueryView>
    </>
  );
}
