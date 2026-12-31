import { useQuery } from "@tanstack/react-query";
import { Ban, Banknote, Printer, Receipt } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useParams } from "react-router";

import { useCan } from "@/app/session";
import { Code } from "@/components/app/Code";
import { ContactButtons } from "@/components/app/ContactButtons";
import { ArchiveAction } from "@/components/app/ArchiveAction";
import { DetailHeader } from "@/components/app/DetailHeader";
import { EntityLink } from "@/components/app/EntityCell";
import { Link } from "@/components/app/Link";
import { MoneyDialog } from "@/components/app/MoneyDialog";
import { QueryView } from "@/components/app/QueryView";
import { ReasonDialog } from "@/components/app/ReasonDialog";
import { IconAction } from "@/components/app/RowActions";
import { FactList, Section } from "@/components/app/Section";
import { DetailSkeleton } from "@/components/app/Skeletons";
import { StatusBadge } from "@/components/app/StatusBadge";
import { Stamp } from "@/components/app/Stamp";
import { StatusStrip, type StripTone } from "@/components/app/StatusStrip";
import { Summary } from "@/components/app/Summary";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SaleBadge } from "@/features/sales/SaleBadge";
import { api } from "@/lib/api";
import { showDateTime } from "@/lib/dates";
import { saleToArchive } from "@/lib/archive";
import { METHOD_LABELS } from "@/lib/labels";
import { isPositive, rupees, toCents } from "@/lib/money";
import { paidOn } from "@/lib/payments";
import type { Payment, Sale } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Where the sale stands, in words. */
function standing(sale: Sale): { title: string; tone: StripTone; detail: string } {
  const detail = `Sold ${showDateTime(sale.created_at)}`;
  if (sale.status === "cancelled") return { title: "Cancelled", tone: "default", detail };
  if (!isPositive(sale.balance)) return { title: "Paid in full", tone: "success", detail };
  return { title: isPositive(sale.paid) ? "Partly paid" : "Waiting for payment", tone: "warning", detail };
}

function SaleView({ sale }: { sale: Sale }) {
  const can = useCan();
  const [paying, setPaying] = useState(false);
  const [voiding, setVoiding] = useState<Payment>();
  const owed = sale.status !== "cancelled" && isPositive(sale.balance);
  // The stamp below says so already.
  const paid = sale.status !== "cancelled" && !owed;
  return (
    <>
      <DetailHeader
        icon={Receipt}
        title={sale.invoice_no}
        status={!paid && <SaleBadge sale={sale} />}
        meta={[
          sale.customer ? <EntityLink href={`/customers/${sale.customer.id}`}>{sale.customer.display_name}</EntityLink> : "Walk-in customer",
          sale.customer && <ContactButtons name={sale.customer.display_name} phone={sale.customer.phone} whatsapp={sale.customer.whatsapp} />,
        ]}
        actions={
          <>
            <ArchiveAction record={saleToArchive(sale)} backTo="/sales" />
            <Button asChild variant="outline">
              <Link href={`/sales/${sale.id}/print`}>
                <Printer aria-hidden /> Print or send invoice
              </Link>
            </Button>
            {owed && (
              <Button onClick={() => setPaying(true)}>
                <Banknote aria-hidden /> Take payment
              </Button>
            )}
          </>
        }
      />
      <StatusStrip
        {...standing(sale)}
        stamp={paid && <Stamp label="Paid" date={paidOn(sale.payments)} />}
        figures={[
          { label: "Total", value: rupees(sale.total) },
          { label: "Paid so far", value: rupees(sale.paid) },
          { label: "Still owed", value: rupees(sale.balance), tone: owed ? "warning" : "default" },
        ]}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="grid min-w-0 gap-6">
          <Section title="Items" flush>
            <Table>
              <TableCaption className="sr-only">Items sold</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Item</TableHead>
                  <TableHead scope="col" className="num">
                    Quantity
                  </TableHead>
                  <TableHead scope="col" className="num hidden sm:table-cell">
                    Unit price
                  </TableHead>
                  <TableHead scope="col" className="num">
                    Amount
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sale.items.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell>
                      <EntityLink href={`/inventory/${line.item_id}`}>{line.name}</EntityLink>
                      <p className="text-xs text-muted-foreground">
                        <Code>{line.sku}</Code>
                      </p>
                    </TableCell>
                    <TableCell className="num">{line.quantity}</TableCell>
                    <TableCell className="num hidden sm:table-cell">{rupees(line.unit_price)}</TableCell>
                    <TableCell className="num font-medium">{rupees(line.line_total)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>
          <Section title="Payments" flush={sale.payments.length > 0}>
            {sale.payments.length === 0 ? (
              <p className="text-muted-foreground">Nothing has been paid yet.</p>
            ) : (
              <ul className="divide-y">
                {sale.payments.map((payment) => (
                  <li key={payment.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className={cn("font-medium tabular-nums", payment.voided && "text-muted-foreground line-through")}>{rupees(payment.amount)}</span>
                        <span className="text-muted-foreground">{[METHOD_LABELS[payment.method] ?? payment.method, payment.reference && `Ref ${payment.reference}`].filter(Boolean).join(" · ")}</span>
                        {payment.voided && <StatusBadge tone="muted">Voided</StatusBadge>}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {[showDateTime(payment.paid_at), payment.paid_by && `Paid by ${payment.paid_by}`, payment.created_by && `recorded by ${payment.created_by}`, payment.note, payment.void_reason && `Voided: ${payment.void_reason}`].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    {can("void") && !payment.voided && (
                      <IconAction icon={Ban} tone="danger" label={`Void payment of ${rupees(payment.amount)}`} tip="Void payment" onClick={() => setVoiding(payment)} />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
        <div className="grid gap-6">
          <Section title="Totals">
            <Summary
              rows={[
                ["Subtotal", rupees(sale.subtotal)],
                ["Discount", rupees(-(toCents(sale.discount) ?? 0))],
                ["Total", rupees(sale.total)],
                ["Paid", rupees(sale.paid)],
              ]}
              total={["Owed", rupees(sale.balance)]}
            />
          </Section>
          <Section title="Details">
            <FactList
              items={[
                ["Customer", sale.customer?.display_name ?? "Walk-in customer"],
                ...(sale.customer?.phone ? [["Phone", sale.customer.phone] as [ReactNode, ReactNode]] : []),
                ["Payment", METHOD_LABELS[sale.payment_method] ?? sale.payment_method],
                ["Sold by", sale.created_by ?? "—"],
                ...(sale.note ? [["Note", sale.note] as [ReactNode, ReactNode]] : []),
              ]}
            />
          </Section>
        </div>
      </div>
      {paying && (
        <MoneyDialog
          title="Take payment"
          description={`${rupees(sale.balance)} is owed on ${sale.invoice_no}.`}
          path={`/sales/${sale.id}/payments`}
          submitLabel="Take payment"
          done={(amount) => `${amount} received.`}
          amount={sale.balance}
          max={sale.balance}
          customerId={sale.customer?.id}
          onClose={() => setPaying(false)}
        />
      )}
      {voiding && (
        <ReasonDialog
          action={{
            title: `Void payment of ${rupees(voiding.amount)}`,
            description: "It stops counting as income, and the sale goes back to being owed.",
            label: "Void payment",
            path: `/payments/${voiding.id}/void`,
            done: "Payment voided.",
          }}
          onClose={() => setVoiding(undefined)}
        />
      )}
    </>
  );
}

export function SalePage() {
  const { id } = useParams();
  const sale = useQuery({ queryKey: ["sales", id], queryFn: () => api.get<Sale>(`/sales/${id}`) });
  return (
    <QueryView query={sale} label="Loading the sale…" skeleton={<DetailSkeleton label="Loading the sale…" />}>
      {(data) => <SaleView sale={data} />}
    </QueryView>
  );
}
