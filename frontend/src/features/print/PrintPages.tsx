import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, MessageCircle, Printer } from "lucide-react";
import type { ReactNode } from "react";
import { useParams } from "react-router";

import { Link } from "@/components/app/Link";
import { LogoLoader, LogoMark } from "@/components/app/Logo";
import { QueryView } from "@/components/app/QueryView";
import { Stamp } from "@/components/app/Stamp";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { showDate, showDateTime } from "@/lib/dates";
import { desktop } from "@/lib/desktop";
import { CONDITION_LABELS, METHOD_LABELS, plural } from "@/lib/labels";
import { isPositive, rupees, toCents } from "@/lib/money";
import { paidOn } from "@/lib/payments";
import { toast } from "@/lib/toast";
import type { CustomerRef, Payment, Rental, Sale, Shop } from "@/lib/types";
import { cn } from "@/lib/utils";
import { invoiceMessage, whatsappLink } from "@/lib/whatsapp";

type Row = { key: string; name: string; detail?: string; quantity: ReactNode; price: string; amount: string };
type Status = { label: string; tone: "good" | "due" | "plain"; stamp?: { date: string | null } };

const TONES: Record<Status["tone"], string> = {
  good: "text-green-800",
  due: "text-red-800",
  plain: "text-neutral-700",
};

/** How far a bill has been paid. A paid one is stamped with the day of the last payment. */
function paidStatus(balance: string, paid: string, payments: Payment[]): Status {
  if ((toCents(balance) ?? 0) <= 0) return { label: "Paid", tone: "good", stamp: { date: paidOn(payments) } };
  return { label: isPositive(paid) ? "Part paid" : "Unpaid", tone: "due" };
}

const Heading = ({ children }: { children: ReactNode }) => <h2 className="mb-1.5 text-xs font-medium text-neutral-500">{children}</h2>;

/**
 * Opens the customer's WhatsApp chat with a message typed in. The desktop app also copies the invoice as a PDF, to paste
 * there. Whether it was sent is not known here.
 */
function SendButton({ number, phone, text, disabled }: { number: string; phone: string; text: string; disabled: boolean }) {
  const app = desktop();
  const send = useMutation({
    mutationFn: async () => {
      if (!app) return void window.open(whatsappLink(phone, text), "_blank", "noopener,noreferrer");
      const result = await app.sendInvoice({ number, phone, text });
      if (result === "copied") toast.success("Invoice copied. In the WhatsApp chat, press Ctrl+V, then Send.");
      else if (result === "saved") toast.info("Drag the PDF from the folder into the WhatsApp chat, then press Send.");
      else toast.error("The invoice could not be made into a PDF. Try again, or use Print or save as PDF.");
    },
    meta: { errors: "toast" },
  });
  return (
    <Button variant="outline" onClick={() => send.mutate()} disabled={disabled || send.isPending}>
      <MessageCircle aria-hidden />
      <span>
        <span className="max-sm:sr-only">Send on </span>WhatsApp
      </span>
    </Button>
  );
}

/** An A4 page, always black on white, with a toolbar that is not printed. */
function Sheet({
  title,
  number,
  status,
  back,
  customer,
  address,
  facts,
  message,
  children,
}: {
  title: string;
  number: string;
  status: Status;
  back: string;
  customer: CustomerRef | null;
  address: string | null;
  facts: [string, string][];
  /** What to tell the customer on WhatsApp. Without it, the invoice cannot be sent. */
  message?: { amounts: [string, string][]; note?: string };
  children: ReactNode;
}) {
  const shop = useQuery({ queryKey: ["shop"], queryFn: () => api.get<Shop>("/shop"), staleTime: Infinity });
  const phone = customer?.whatsapp || customer?.phone;
  return (
    <div className="flow-root min-h-svh bg-muted print:bg-white">
      <title>{`${number} · ToolLedger`}</title>
      <header className="no-print sticky top-0 z-10 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[210mm] items-center gap-3 px-4 sm:px-0">
          <Button asChild variant="ghost" className="-ml-2">
            <Link href={back}>
              <ArrowLeft aria-hidden /> Back
            </Link>
          </Button>
          <div className="ml-auto flex gap-2">
            {message && customer && phone && (
              <SendButton number={number} phone={phone} text={invoiceMessage({ customer, number, shop: shop.data?.name ?? "", ...message })} disabled={!shop.data} />
            )}
            <Button onClick={() => window.print()} disabled={!shop.data}>
              <Printer aria-hidden />
              <span>
                Print<span className="max-sm:sr-only"> or save as PDF</span>
              </span>
            </Button>
          </div>
        </div>
      </header>
      {/* The logo's colour and the shaded rows are part of the design, so they are kept on paper too. */}
      <main className="flex w-full flex-col bg-white text-[13px] leading-normal text-neutral-900 [print-color-adjust:exact] sm:mx-auto sm:my-8 sm:min-h-[297mm] sm:max-w-[210mm] sm:rounded-sm sm:shadow-md sm:ring-1 sm:ring-black/5 print:m-0 print:min-h-0 print:max-w-none print:shadow-none print:ring-0">
        <div className="flex-1 px-5 py-6 sm:p-[14mm] print:p-0">
          <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-6">
            <div className="flex min-w-0 items-start gap-3.5">
              <LogoMark className="size-13 rounded-xl" />
              <div className="min-w-0">
                <p className="text-xl leading-tight font-semibold tracking-tight">{shop.data?.name ?? "\u00a0"}</p>
                {shop.data?.address && <p className="mt-1 max-w-64 whitespace-pre-line text-neutral-600">{shop.data.address}</p>}
                {shop.data?.phone && <p className="text-neutral-600">{shop.data.phone}</p>}
              </div>
            </div>
            <div className="sm:text-right print:text-right">
              <h1 className="text-2xl leading-tight font-semibold tracking-tight">{title}</h1>
              <p className="mt-1 text-sm font-medium tabular-nums">{number}</p>
              {status.stamp ? <Stamp label={status.label} date={status.stamp.date} className="mt-4 mr-1 text-[#1f6b45]" /> : <p className={cn("mt-1 text-sm font-semibold", TONES[status.tone])}>{status.label}</p>}
            </div>
          </header>
          <section className="my-7 grid gap-x-8 print:my-5 print:py-3.5 gap-y-5 border-y border-neutral-200 py-5 sm:grid-cols-2 print:grid-cols-2">
            <div>
              <Heading>Billed to</Heading>
              <p className="text-sm font-semibold">{customer?.display_name ?? "Walk-in customer"}</p>
              {address && <p className="whitespace-pre-line text-neutral-600">{address}</p>}
              {customer?.phone && customer.phone !== customer.display_name && <p className="text-neutral-600">{customer.phone}</p>}
            </div>
            <div>
              <Heading>Details</Heading>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-0.5">
                {facts.map(([label, value]) => (
                  <div key={label} className="contents">
                    <dt className="text-neutral-600">{label}</dt>
                    <dd className="font-medium break-words whitespace-pre-line">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>
          {children}
        </div>
        <footer className="mx-5 flex justify-between gap-4 border-t border-neutral-200 py-4 text-xs text-neutral-600 sm:mx-[14mm] print:mx-0 print:mt-5 print:py-2 print:pb-0">
          <span>Thank you for your business.</span>
          <span className="tabular-nums">{number}</span>
        </footer>
      </main>
    </div>
  );
}

const HEAD = "bg-neutral-100 py-2 text-xs print:py-1.5 font-medium text-neutral-600";

function Lines({ caption, rows, priceLabel = "Unit price" }: { caption: string; rows: Row[]; priceLabel?: string }) {
  if (rows.length === 0) return null;
  return (
    <table className="mb-6 w-full border-collapse print:mb-4">
      <caption className="pb-2 print:pb-1.5 text-left text-sm font-semibold">{caption}</caption>
      <thead>
        <tr className="text-left">
          <th className={cn(HEAD, "rounded-l-md pr-2 pl-3")}>Item</th>
          <th className={cn(HEAD, "num px-2 sm:w-20 sm:px-3 print:w-20")}>Qty</th>
          <th className={cn(HEAD, "num px-2 sm:w-36 sm:px-3 print:w-36")}>{priceLabel}</th>
          <th className={cn(HEAD, "num rounded-r-md pr-3 pl-2 sm:w-36 print:w-36")}>Amount</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="break-inside-avoid border-b border-neutral-200 align-top">
            <td className="py-2.5 pr-2 pl-3 print:py-1.5">
              <span className="font-medium">{row.name}</span>
              {row.detail && <span className="block text-xs text-neutral-600">{row.detail}</span>}
            </td>
            <td className="num px-2 py-2.5 sm:px-3 print:py-1.5">{row.quantity}</td>
            <td className="num px-2 py-2.5 whitespace-nowrap sm:px-3 print:py-1.5">{row.price}</td>
            <td className="num py-2.5 pr-3 pl-2 font-medium print:py-1.5 whitespace-nowrap">{row.amount}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Totals({ rows, last }: { rows: [string, string][]; last: [string, string] }) {
  return (
    <dl className="ml-auto w-full break-inside-avoid sm:max-w-80 print:max-w-80">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4 px-3 py-1 print:py-0.5">
          <dt className="text-neutral-600">{label}</dt>
          <dd className="tabular-nums">{value}</dd>
        </div>
      ))}
      <div className="mt-2 flex items-baseline justify-between gap-4 rounded-md bg-neutral-900 px-3 py-2.5 text-white">
        <dt className="font-medium">{last[0]}</dt>
        <dd className="text-lg leading-none font-semibold tabular-nums">{last[1]}</dd>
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
    <section className="mt-8 break-inside-avoid print:mt-5">
      <h2 className="pb-2 text-sm font-semibold">Payments and deposits</h2>
      <ul className="border-t border-neutral-200">
        {shown.map((payment) => (
          <li key={payment.id} className="flex justify-between gap-4 border-b border-neutral-200 px-3 py-2 print:py-1.5">
            <span>
              <span className="font-medium">{label(payment)}</span>
              <span className="block text-xs text-neutral-600">
                {[showDate(payment.paid_at), METHOD_LABELS[payment.method] ?? payment.method, payment.reference && `Ref ${payment.reference}`, payment.paid_by && `${payment.kind === "refund" ? "To" : "By"} ${payment.paid_by}`].filter(Boolean).join(" · ")}
              </span>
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
    <QueryView query={sale} label="Loading the invoice…" skeleton={<LogoLoader label="Loading the invoice…" className="min-h-svh" />}>
      {(data) => (
        <Sheet
          title="Invoice"
          number={data.invoice_no}
          status={data.status === "cancelled" ? { label: "Cancelled", tone: "plain" } : paidStatus(data.balance, data.paid, data.payments)}
          back={`/sales/${data.id}`}
          customer={data.customer}
          address={data.customer_address}
          facts={[
            ["Date", showDate(data.created_at)],
            ["Payment", METHOD_LABELS[data.payment_method] ?? data.payment_method],
            ...(data.created_by ? ([["Served by", data.created_by]] as [string, string][]) : []),
          ]}
          message={
            data.status === "cancelled"
              ? undefined
              : {
                  amounts: [
                    ["Total", rupees(data.total)],
                    ["Paid", rupees(data.paid)],
                    ["Balance due", rupees(data.balance)],
                  ],
                }
          }
        >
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
    <QueryView query={rental} label="Loading the invoice…" skeleton={<LogoLoader label="Loading the invoice…" className="min-h-svh" />}>
      {(data) => {
        const { totals } = data;
        const returns = data.returns.filter((event) => !event.voided);
        const out = data.items.filter((item) => item.remaining > 0);
        const bill: [string, string][] = [
          ["Billed", rupees(totals.billed)],
          ["Paid", rupees(totals.paid)],
        ];
        const due: [string, string] = isPositive(totals.credit) ? ["In credit", rupees(totals.credit)] : ["Balance due", rupees(totals.balance)];
        const stillOut = out.length > 0 ? `${plural(totals.items_out, "tool")} still out. Rent so far: ${rupees(totals.running_charge)}, billed on return.` : undefined;
        return (
          <Sheet
            title="Rental invoice"
            number={data.invoice_no}
            status={out.length > 0 ? { label: "Tools out", tone: "plain" } : isPositive(totals.credit) ? { label: "In credit", tone: "good" } : paidStatus(totals.balance, totals.paid, data.payments)}
            back={`/rentals/${data.id}`}
            customer={data.customer}
            address={data.customer_address}
            facts={[
              ["Taken", showDateTime(data.rented_out_at)],
              ...(data.taken_by ? ([["Taken by", data.taken_by]] as [string, string][]) : []),
              ["Due back", data.due_at ? showDateTime(data.due_at) : "No due date"],
              ...(data.site_address ? ([["Site", data.site_address]] as [string, string][]) : []),
            ]}
            message={totals.status === "cancelled" ? undefined : { amounts: [...bill, due], note: stillOut }}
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
            <Totals rows={bill} last={due} />
            {stillOut && <p className="mt-3 text-right text-xs text-neutral-600">{stillOut}</p>}
            <Payments payments={data.payments} />
          </Sheet>
        );
      }}
    </QueryView>
  );
}
