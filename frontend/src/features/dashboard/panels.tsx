import { Banknote, CalendarCheck, CircleCheck, PackageCheck, ReceiptText, Undo2, Vault, Wrench, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useCan } from "@/app/session";
import { ContactButtons } from "@/components/app/ContactButtons";
import { EmptyState } from "@/components/app/EmptyState";
import { EntityLink } from "@/components/app/EntityCell";
import { IconTile, type TileTone } from "@/components/app/IconTile";
import { ProgressBar } from "@/components/app/motion";
import { Section } from "@/components/app/Section";
import { StatusBadge } from "@/components/app/StatusBadge";
import { showDate, showDateTime } from "@/lib/dates";
import { METHOD_LABELS, plural } from "@/lib/labels";
import { rupees, toCents } from "@/lib/money";
import type { Dashboard } from "@/lib/types";

const share = (part: number, whole: number): number => (whole > 0 ? (part / whole) * 100 : 0);

function Row({ children }: { children: ReactNode }) {
  return <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">{children}</li>;
}

/** Money in the drawer and on the statements today, for closing up. */
export function Till({ till }: { till: Dashboard["till"] }) {
  const rows = (["cash", "card", "bank"] as const).map((method) => ({ method, cents: toCents(till[method]) ?? 0 }));
  const total = rows.reduce((sum, row) => sum + row.cents, 0);
  const most = Math.max(...rows.map((row) => row.cents));
  return (
    <Section title="Money in hand today" description="Everything received less everything given back, deposits included.">
      <p className="text-2xl font-semibold tracking-tight tabular-nums">{rupees(total)}</p>
      <dl className="mt-5 grid gap-5">
        {rows.map((row) => (
          <div key={row.method} className="grid grid-cols-[1fr_auto] items-baseline gap-y-2">
            <dt className="text-muted-foreground">{METHOD_LABELS[row.method]}</dt>
            <dd className="font-medium tabular-nums">{rupees(row.cents)}</dd>
            <dd className="col-span-2">
              <ProgressBar value={share(row.cents, most)} label={`${METHOD_LABELS[row.method]} against the largest`} />
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

export function Overdue({ entries }: { entries: Dashboard["overdue"] }) {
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
            <Row key={entry.id}>
              <div className="min-w-0 flex-1 basis-44">
                <p className="truncate font-medium">{can("rentals") ? <EntityLink href={`/rentals/${entry.id}`}>{entry.customer.display_name}</EntityLink> : entry.customer.display_name}</p>
                <p className="text-xs text-muted-foreground">
                  {entry.invoice_no} · {plural(entry.items_out, "tool")} · due {showDate(entry.due_at)}
                </p>
              </div>
              <StatusBadge tone="danger">{plural(entry.days_overdue, "day")}</StatusBadge>
              <ContactButtons name={entry.customer.display_name} phone={entry.customer.phone} whatsapp={entry.customer.whatsapp} />
            </Row>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function DueSoon({ entries }: { entries: Dashboard["due_soon"] }) {
  const can = useCan();
  return (
    <Section title="Due back soon" description={entries.length > 0 ? "In the next 7 days, soonest first." : undefined} flush>
      {entries.length === 0 ? (
        <EmptyState icon={CalendarCheck} title="Nothing is due this week" className="border-0">
          No tool is due back in the next 7 days.
        </EmptyState>
      ) : (
        <ul className="max-h-[26rem] divide-y overflow-y-auto">
          {entries.map((entry) => (
            <Row key={entry.id}>
              <div className="min-w-0 flex-1 basis-44">
                <p className="truncate font-medium">{can("rentals") ? <EntityLink href={`/rentals/${entry.id}`}>{entry.customer.display_name}</EntityLink> : entry.customer.display_name}</p>
                <p className="text-xs text-muted-foreground">
                  {entry.invoice_no} · {plural(entry.items_out, "tool")} · due {showDateTime(entry.due_at)}
                </p>
              </div>
              <ContactButtons name={entry.customer.display_name} phone={entry.customer.phone} whatsapp={entry.customer.whatsapp} />
            </Row>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function Owing({ entries }: { entries: NonNullable<Dashboard["owing"]> }) {
  return (
    <Section title="Who owes the most" description={entries.length > 0 ? "Billed and not paid, on rentals and credit sales." : undefined} flush>
      {entries.length === 0 ? (
        <EmptyState icon={CircleCheck} title="Nobody owes anything" className="border-0">
          Every bill so far is paid.
        </EmptyState>
      ) : (
        <ul className="divide-y">
          {entries.map((entry) => (
            <Row key={entry.customer.id}>
              <p className="min-w-0 flex-1 basis-44 truncate font-medium">
                <EntityLink href={`/customers/${entry.customer.id}`}>{entry.customer.display_name}</EntityLink>
              </p>
              <span className="font-semibold tabular-nums">{rupees(entry.amount)}</span>
              <ContactButtons name={entry.customer.display_name} phone={entry.customer.phone} whatsapp={entry.customer.whatsapp} />
            </Row>
          ))}
        </ul>
      )}
    </Section>
  );
}

const KINDS: Record<Dashboard["activity"][number]["kind"], { title: string; icon: LucideIcon; tone: TileTone }> = {
  rental: { title: "Rental started", icon: Wrench, tone: "brand" },
  return: { title: "Tools returned", icon: PackageCheck, tone: "brand" },
  sale: { title: "Sale", icon: ReceiptText, tone: "neutral" },
  payment: { title: "Payment", icon: Banknote, tone: "green" },
  deposit_held: { title: "Deposit held", icon: Vault, tone: "blue" },
  deposit_refund: { title: "Deposit given back", icon: Undo2, tone: "neutral" },
  refund: { title: "Credit given back", icon: Undo2, tone: "neutral" },
};

export function RecentActivity({ events }: { events: Dashboard["activity"] }) {
  return (
    <Section title="Latest activity" description="Newest first." flush>
      <ol className="divide-y">
        {events.map((event, i) => {
          const kind = KINDS[event.kind];
          return (
            <li key={i} className="flex items-center gap-3 px-4 py-2.5">
              <IconTile icon={kind.icon} tone={kind.tone} />
              <div className="min-w-0 flex-1">
                <p className="truncate">
                  <span className="font-medium">{kind.title}</span> · <EntityLink href={`/${event.area}/${event.id}`}>{event.customer ?? "Walk-in customer"}</EntityLink>
                </p>
                <p className="truncate text-xs text-muted-foreground">{[showDateTime(event.at), event.by].filter(Boolean).join(" · ")}</p>
              </div>
              {event.amount && <span className="shrink-0 font-medium tabular-nums">{rupees(event.amount.replace("-", ""))}</span>}
            </li>
          );
        })}
      </ol>
    </Section>
  );
}

export function Popular({ tools }: { tools: Dashboard["popular"] }) {
  const most = Math.max(...tools.map((tool) => tool.taken));
  return (
    <Section title="Most rented" description={tools.length > 0 ? "Tools taken in the last 30 days." : undefined}>
      {tools.length === 0 ? (
        <p className="text-muted-foreground">No tool was rented in the last 30 days.</p>
      ) : (
        <ol className="grid gap-4">
          {tools.map((tool) => (
            <li key={tool.id} className="space-y-2">
              <div className="flex items-baseline justify-between gap-4">
                <span className="min-w-0 truncate font-medium">
                  <EntityLink href={`/inventory/${tool.id}`}>{tool.name}</EntityLink>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  <span className="text-sm font-semibold text-foreground">{tool.taken}</span> taken · {tool.stock_on_hand > 0 ? `${tool.stock_on_hand} in now` : "none in now"}
                </span>
              </div>
              <ProgressBar value={share(tool.taken, most)} label={`${tool.name}, against the most rented`} />
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

export function LowStock({ items }: { items: Dashboard["low_stock"] }) {
  return (
    <Section title="Running low" description={items.length > 0 ? "Goods for sale at or below their low stock level." : undefined} flush>
      {items.length === 0 ? (
        <EmptyState icon={CircleCheck} title="Stock is fine" className="border-0">
          Everything for sale is above its low stock level.
        </EmptyState>
      ) : (
        <ul className="divide-y">
          {items.map((item) => (
            <Row key={item.id}>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  <EntityLink href={`/inventory/${item.id}`}>{item.name}</EntityLink>
                </p>
                <p className="text-xs text-muted-foreground">{item.sku} · level {item.low_stock_level}</p>
              </div>
              <StatusBadge tone={item.stock_on_hand > 0 ? "warning" : "danger"}>{item.stock_on_hand > 0 ? `${item.stock_on_hand} left` : "None left"}</StatusBadge>
            </Row>
          ))}
        </ul>
      )}
    </Section>
  );
}
