import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import type { ReactNode } from "react";
import { useParams } from "react-router";

import { Link } from "@/components/app/Link";
import { QueryView } from "@/components/app/QueryView";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { showDate, showDateTime } from "@/lib/dates";
import { CONDITION_LABELS, METHOD_LABELS, plural } from "@/lib/labels";
import { isPositive, rupees, toCents } from "@/lib/money";
import type { CustomerRef, Payment, Rental, Sale, Shop } from "@/lib/types";

type Row = { key: string; name: string; detail?: string; quantity: ReactNode; price: string; amount: string };

/** An A4 page, always black on white, with a toolbar that is not printed. */
function Sheet({
  title,
  number,
  date,
  back,
  customer,
  address,
  facts,
  children,
}: {
  title: string;
  number: string;
  date: string;
  back: string;
  customer: CustomerRef | null;
  address: string | null;
  facts?: [string, string][];
  children: ReactNode;
}) {
  const shop = useQuery({ queryKey: ["shop"], queryFn: () => api.get<Shop>("/shop"), staleTime: Infinity });
  return (
    <div className="min-h-svh bg-muted print:bg-white">
      <title>{`${number} · ToolLedger`}</title>
      <header className="no-print sticky top-0 flex items-center justify-between gap-3 border-b bg-background px-4 py-3">
        <Button asChild variant="ghost">
          <Link href={back}>
            <ArrowLeft aria-hidden /> Back
          </Link>
        </Button>
        <Button onClick={() => window.print()} disabled={!shop.data}>
          <Printer aria-hidden /> Print or save as PDF
        </Button>
      </header>
      <main className="mx-auto my-6 w-full max-w-[210mm] bg-white p-6 text-[13px] text-neutral-900 shadow-sm sm:p-[14mm] print:m-0 print:max-w-none print:p-0 print:shadow-none">
        <header className="flex flex-wrap justify-between gap-6 border-b-2 border-neutral-900 pb-5">
          <div>
            <p className="text-xl font-semibold">{shop.data?.name ?? "\u00a0"}</p>
            {shop.data?.address && <p className="mt-1 max-w-xs whitespace-pre-line text-neutral-600">{shop.data.address}</p>}
            {shop.data?.phone && <p className="text-neutral-600">{shop.data.phone}</p>}
          </div>
          <div className="sm:text-right">
            <h1 className="text-xl font-semibold">{title}</h1>
            <p className="mt-1 font-medium">{number}</p>
            <p className="text-neutral-600">{showDate(date)}</p>
          </div>
        </header>
        <section className="grid gap-6 py-5 sm:grid-cols-2 print:grid-cols-2">
          <div>
            <h2 className="text-xs font-medium text-neutral-500">Customer</h2>
            <p className="font-medium">{customer?.display_name ?? "Walk-in customer"}</p>
            {address && <p className="whitespace-pre-line text-neutral-600">{address}</p>}
            {customer?.phone && customer.phone !== customer.display_name && <p className="text-neutral-600">{customer.phone}</p>}
          </div>
          {facts && (
            <dl className="grid grid-cols-[auto_1fr] content-start gap-x-4 gap-y-1 sm:justify-self-end">
              {facts.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-neutral-500">{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
        {children}
      </main>
    </div>
  );
}

function Lines({ caption, rows, priceLabel = "Unit price" }: { caption: string; rows: Row[]; priceLabel?: string }) {
  if (rows.length === 0) return null;
  return (
    <table className="mb-5 w-full border-collapse">
      <caption className="pb-1.5 text-left font-semibold">{caption}</caption>
      <thead>
        <tr className="border-y border-neutral-300 text-left text-xs text-neutral-600">
          <th className="py-1.5 pr-3 font-medium">Item</th>
          <th className="num px-3 font-medium">Quantity</th>
          <th className="num px-3 font-medium">{priceLabel}</th>
          <th className="num pl-3 font-medium">Amount</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="break-inside-avoid border-b border-neutral-200 align-top">
            <td className="py-2 pr-3">
              {row.name}
              {row.detail && <span className="block text-xs text-neutral-600">{row.detail}</span>}
            </td>
            <td className="num px-3 py-2">{row.quantity}</td>
            <td className="num px-3 py-2 whitespace-nowrap">{row.price}</td>
            <td className="num py-2 pl-3 whitespace-nowrap">{row.amount}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Totals({ rows, last }: { rows: [string, string][]; last: [string, string] }) {
  return (
    <dl className="ml-auto w-full max-w-72 break-inside-avoid space-y-1.5">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt className="text-neutral-600">{label}</dt>
          <dd className="tabular-nums">{value}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t-2 border-neutral-900 pt-2 text-base font-semibold">
        <dt>{last[0]}</dt>
        <dd className="tabular-nums">{last[1]}</dd>
      </div>
    </dl>
  );
}

function Payments({ payments }: { payments: Payment[] }) {
  const shown = payments.filter((payment) => !payment.voided);
  if (shown.length === 0) return null;
  const label = (payment: Payment) =>
    payment.kind === "deposit_held" ? "Deposit held" : payment.kind === "deposit_refund" ? "Deposit given back" : payment.kind === "refund" ? "Credit given back" : payment.from_deposit ? "From deposit" : "Payment";
  return (
    <section className="mt-6 break-inside-avoid">
      <h2 className="pb-1.5 font-semibold">Payments and deposits</h2>
      <ul className="border-t border-neutral-300">
        {shown.map((payment) => (
          <li key={payment.id} className="flex justify-between gap-4 border-b border-neutral-200 py-1.5">
            <span>
              {label(payment)}, {(METHOD_LABELS[payment.method] ?? payment.method).toLowerCase()}{" "}
              <span className="text-neutral-600">{[showDate(payment.paid_at), payment.reference && `Ref ${payment.reference}`, payment.paid_by && `${payment.kind === "refund" ? "to" : "by"} ${payment.paid_by}`].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="whitespace-nowrap tabular-nums">{rupees(payment.amount)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PrintSalePage() {
  const { id } = useParams();
  const sale = useQuery({ queryKey: ["sales", id], queryFn: () => api.get<Sale>(`/sales/${id}`) });
  return (
    <QueryView query={sale} label="Loading the invoice…">
      {(data) => (
        <Sheet title="Invoice" number={data.invoice_no} date={data.created_at} back={`/sales/${data.id}`} customer={data.customer} address={data.customer_address}>
          <Lines
            caption="Items"
            rows={data.items.map((line) => ({ key: String(line.id), name: line.name, detail: line.sku, quantity: line.quantity, price: rupees(line.unit_price), amount: rupees(line.line_total) }))}
          />
          <Totals
            rows={[
              ["Subtotal", rupees(data.subtotal)],
              ...(isPositive(data.discount) ? ([["Discount", rupees(-(toCents(data.discount) ?? 0))]] as [string, string][]) : []),
              ["Total", rupees(data.total)],
              ["Paid", rupees(data.paid)],
            ]}
            last={["Balance due", rupees(data.balance)]}
          />
          <Payments payments={data.payments} />
        </Sheet>
      )}
    </QueryView>
  );
}

export function PrintRentalPage() {
  const { id } = useParams();
  const rental = useQuery({ queryKey: ["rentals", id], queryFn: () => api.get<Rental>(`/rentals/${id}`) });
  return (
    <QueryView query={rental} label="Loading the invoice…">
      {(data) => {
        const { totals } = data;
        const returns = data.returns.filter((event) => !event.voided);
        const out = data.items.filter((item) => item.remaining > 0);
        return (
          <Sheet
            title="Rental invoice"
            number={data.invoice_no}
            date={data.rented_out_at}
            back={`/rentals/${data.id}`}
            customer={data.customer}
            address={data.customer_address}
            facts={[
              ["Taken", showDateTime(data.rented_out_at)],
              ...(data.taken_by ? ([["Taken by", data.taken_by]] as [string, string][]) : []),
              ["Due back", data.due_at ? showDateTime(data.due_at) : "No due date"],
              ...(data.site_address ? ([["Site", data.site_address]] as [string, string][]) : []),
            ]}
          >
            <Lines
              caption="Tools returned"
              priceLabel="Days"
              rows={returns.flatMap((event) =>
                event.lines.map((line) => ({
                  key: `${event.id}-${line.id}`,
                  name: line.name,
                  detail: [`Returned ${showDate(event.returned_at)}${event.returned_by ? ` by ${event.returned_by}` : ""}`, line.condition !== "ok" && `${CONDITION_LABELS[line.condition]}: ${rupees(line.damage_charge)}`].filter(Boolean).join(" · "),
                  quantity: line.quantity,
                  price: String(line.days_charged),
                  amount: rupees((toCents(line.charge) ?? 0) + (toCents(line.damage_charge) ?? 0)),
                })),
              )}
            />
            <Lines
              caption="Goods sold"
              rows={data.sale_lines
                .filter((line) => !line.voided)
                .map((line) => ({ key: String(line.id), name: line.name, detail: line.sku, quantity: line.quantity, price: rupees(line.unit_price), amount: rupees(line.line_total) }))}
            />
            <Lines caption="Tools still out" priceLabel="Day rate" rows={out.map((item) => ({ key: String(item.id), name: item.name, detail: item.sku, quantity: item.remaining, price: rupees(item.daily_rate), amount: "On return" }))} />
            <Totals
              rows={[
                ["Billed", rupees(totals.billed)],
                ["Paid", rupees(totals.paid)],
              ]}
              last={isPositive(totals.credit) ? ["In credit", rupees(totals.credit)] : ["Balance due", rupees(totals.balance)]}
            />
            {out.length > 0 && (
              <p className="mt-3 text-right text-xs text-neutral-600">
                {plural(totals.items_out, "tool")} still out. Rent so far: {rupees(totals.running_charge)}, billed on return.
              </p>
            )}
            <Payments payments={data.payments} />
          </Sheet>
        );
      }}
    </QueryView>
  );
}
