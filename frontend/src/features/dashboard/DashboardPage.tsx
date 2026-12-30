import { useQuery } from "@tanstack/react-query";
import { CircleCheck, Plus } from "lucide-react";

import { useCan } from "@/app/session";
import { ContactButtons } from "@/components/app/ContactButtons";
import { EmptyState } from "@/components/app/EmptyState";
import { EntityLink } from "@/components/app/EntityCell";
import { Link } from "@/components/app/Link";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { Section } from "@/components/app/Section";
import { StatGrid } from "@/components/app/StatGrid";
import { StatusBadge } from "@/components/app/StatusBadge";
import { Button } from "@/components/ui/button";
import { WeekChart } from "@/features/dashboard/WeekChart";
import { api } from "@/lib/api";
import { showDate } from "@/lib/dates";
import { plural } from "@/lib/labels";
import { isPositive, rupees } from "@/lib/money";
import type { Dashboard } from "@/lib/types";

function Overdue({ entries }: { entries: Dashboard["overdue"] }) {
  const can = useCan();
  return (
    <Section title="Overdue" description={entries.length > 0 ? "Longest overdue first." : undefined} flush>
      {entries.length === 0 ? (
        <EmptyState icon={CircleCheck} title="Nothing is overdue" className="border-0">
          Every tool that is out is still within its due date.
        </EmptyState>
      ) : (
        <ul className="max-h-[26rem] divide-y overflow-y-auto">
          {entries.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-44">
                <p className="truncate font-medium">{can("rentals") ? <EntityLink href={`/rentals/${entry.id}`}>{entry.customer.display_name}</EntityLink> : entry.customer.display_name}</p>
                <p className="text-xs text-muted-foreground">
                  {entry.invoice_no} · {plural(entry.items_out, "tool")} · due {showDate(entry.due_at)}
                </p>
              </div>
              <StatusBadge tone="danger">{plural(entry.days_overdue, "day")}</StatusBadge>
              <ContactButtons name={entry.customer.display_name} phone={entry.customer.phone} whatsapp={entry.customer.whatsapp} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function DashboardPage() {
  const can = useCan();
  const board = useQuery({ queryKey: ["dashboard"], queryFn: () => api.get<Dashboard>("/dashboard"), refetchInterval: 5 * 60_000 });
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Today's takings, what is owed, and which tools should be back by now."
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
      <QueryView query={board} label="Loading the dashboard…">
        {(data) => (
          <>
            <StatGrid
              items={[
                { label: "Received today", value: rupees(data.today.total) },
                { label: "Owed to you", value: rupees(data.owed.total), hint: isPositive(data.owed.overdue) ? `${rupees(data.owed.overdue)} on overdue rentals` : undefined },
                { label: "Tools out", value: data.tools_out, hint: `On ${plural(data.rentals_out, "rental")}` },
                { label: "Returned, unpaid", value: data.returned_unpaid, tone: data.returned_unpaid > 0 ? "warning" : "default", hint: data.returned_unpaid > 0 ? "Waiting for payment" : undefined },
              ]}
            />
            <div className="grid items-start gap-6 lg:grid-cols-2">
              <Section title="This week" description={`${rupees(data.week.total)} received: ${rupees(data.week.rental)} rental, ${rupees(data.week.sales)} sales.`}>
                <WeekChart days={data.week.daily} today={data.today.date} />
              </Section>
              <Overdue entries={data.overdue} />
            </div>
          </>
        )}
      </QueryView>
    </>
  );
}
