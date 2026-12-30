import { useMutation, useQuery } from "@tanstack/react-query";
import { Banknote, PackageCheck, Printer, ShoppingCart, Vault, Wrench } from "lucide-react";
import { useState } from "react";
import { useParams } from "react-router";

import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { ContactButtons } from "@/components/app/ContactButtons";
import { DetailHeader } from "@/components/app/DetailHeader";
import { EntityLink } from "@/components/app/EntityCell";
import { MoneyDialog } from "@/components/app/MoneyDialog";
import { QueryView } from "@/components/app/QueryView";
import { ReasonDialog, type ReasonAction } from "@/components/app/ReasonDialog";
import { MoreActions, type MoreItem } from "@/components/app/RowActions";
import { FactList, Section } from "@/components/app/Section";
import { StatGrid } from "@/components/app/StatGrid";
import { Summary } from "@/components/app/Summary";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AddSaleItemDialog } from "@/features/rentals/AddSaleItemDialog";
import { RentalBadge } from "@/features/rentals/RentalBadge";
import { ReturnDialog } from "@/features/rentals/ReturnDialog";
import { Timeline } from "@/features/rentals/Timeline";
import { api, messageOf } from "@/lib/api";
import { showDate, showDateTime } from "@/lib/dates";
import { METHOD_LABELS } from "@/lib/labels";
import { fromCents, isPositive, rupees, toCents } from "@/lib/money";
import { toast } from "@/lib/toast";
import type { Deposit, Rental } from "@/lib/types";

type Open = { kind: "return" | "returnAndPay" | "pay" | "sell" | "hold" } | { kind: "apply"; deposit: Deposit } | { kind: "reason"; action: ReasonAction };

function Deposits({ rental, open }: { rental: Rental; open: (dialog: Open) => void }) {
  const settle = useMutation({
    mutationFn: () => api.post<Rental>(`/rentals/${rental.id}/deposits/settle`),
    onSuccess: () => toast.success("Deposits settled."),
    onError: (error) => toast.error(messageOf(error)),
  });
  const deposits = rental.deposits.filter((deposit) => !deposit.voided);
  const held = deposits.some((deposit) => isPositive(deposit.remaining));
  const owes = isPositive(rental.totals.balance);
  return (
    <Section
      title="Deposits"
      flush={deposits.length > 0}
      action={
        <Button variant="outline" size="xs" onClick={() => open({ kind: "hold" })}>
          Hold deposit
        </Button>
      }
    >
      {deposits.length === 0 ? (
        <p className="text-muted-foreground">No deposit is held.</p>
      ) : (
        <>
          <ul className="divide-y">
            {deposits.map((deposit) => (
              <li key={deposit.id} className="space-y-2 px-4 py-3">
                <div className="flex justify-between gap-3">
                  <div>
                    <p className="font-medium tabular-nums">{rupees(deposit.amount)}</p>
                    <p className="text-xs text-muted-foreground">
                      {METHOD_LABELS[deposit.method] ?? deposit.method} · {showDateTime(deposit.paid_at)}
                    </p>
                  </div>
                  <p className="text-right text-xs text-muted-foreground">
                    Still held
                    <span className="block text-[13px] font-medium text-foreground tabular-nums">{rupees(deposit.remaining)}</span>
                  </p>
                </div>
                {isPositive(deposit.remaining) && (
                  <div className="flex gap-2">
                    {owes && (
                      <Button variant="outline" size="xs" onClick={() => open({ kind: "apply", deposit })}>
                        Use for bill
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() =>
                        open({
                          kind: "reason",
                          action: {
                            title: `Give back ${rupees(deposit.remaining)}`,
                            description: "Record that the rest of this deposit was handed back to the customer.",
                            label: "Give back deposit",
                            path: `/deposits/${deposit.id}/refund`,
                            done: "Deposit given back.",
                          },
                        })
                      }
                    >
                      Give back
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {held && (owes || rental.totals.items_out === 0) && (
            <div className="border-t p-3">
              <ConfirmDialog
                trigger={
                  <Button variant="secondary" size="sm" className="w-full" disabled={settle.isPending}>
                    Settle deposits
                  </Button>
                }
                title="Settle deposits?"
                description="Held deposits are put towards what is owed. Anything left over is given back once every tool is returned."
                confirm="Settle deposits"
                onConfirm={() => settle.mutate()}
              />
            </div>
          )}
        </>
      )}
    </Section>
  );
}

function RentalView({ rental }: { rental: Rental }) {
  const [dialog, setDialog] = useState<Open>();
  const close = () => setDialog(undefined);
  const { totals, customer } = rental;
  const isOut = totals.items_out > 0;
  const owes = isPositive(totals.balance);
  const sellable = totals.status !== "paid" && totals.status !== "cancelled";
  const more: MoreItem[] = [
    ...(isOut ? [{ label: "Return without payment", icon: PackageCheck, onSelect: () => setDialog({ kind: "return" }) }] : []),
    ...(isOut && owes ? [{ label: "Take payment", icon: Banknote, onSelect: () => setDialog({ kind: "pay" }) }] : []),
    ...(sellable ? [{ label: "Sell an item", icon: ShoppingCart, onSelect: () => setDialog({ kind: "sell" }) }] : []),
    { label: "Hold deposit", icon: Vault, onSelect: () => setDialog({ kind: "hold" }) },
    { label: "Print invoice", icon: Printer, href: `/rentals/${rental.id}/print` },
  ];
  const rows: [string, string][] = [
    ["Rent", rupees(totals.rental_charges)],
    ["Goods sold", rupees(totals.sale_charges)],
    ["Damage and loss", rupees(totals.damage_charges)],
    ["Billed", rupees(totals.billed)],
    ["Paid", rupees(totals.paid)],
  ];

  return (
    <>
      <DetailHeader
        icon={Wrench}
        title={rental.invoice_no}
        status={<RentalBadge {...totals} />}
        meta={[<EntityLink href={`/customers/${customer.id}`}>{customer.display_name}</EntityLink>, <ContactButtons name={customer.display_name} phone={customer.phone} whatsapp={customer.whatsapp} />]}
        actions={
          <>
            <MoreActions label="More actions" variant="outline" items={more} />
            {isOut ? (
              <Button onClick={() => setDialog({ kind: "returnAndPay" })}>
                <PackageCheck aria-hidden /> Return and pay
              </Button>
            ) : (
              owes && (
                <Button onClick={() => setDialog({ kind: "pay" })}>
                  <Banknote aria-hidden /> Take payment
                </Button>
              )
            )}
          </>
        }
      />
      <StatGrid
        items={[
          isPositive(totals.credit)
            ? { label: "Customer is in credit", value: rupees(totals.credit) }
            : { label: "Owed now", value: rupees(totals.balance), tone: owes ? "warning" : "default" },
          { label: "Tools out", value: totals.items_out },
          { label: "Running charge", value: rupees(totals.running_charge), hint: isOut ? "Added when the tools come back" : undefined },
          { label: "Due back", value: rental.due_at ? showDate(rental.due_at) : "No due date", hint: rental.due_at ? showDateTime(rental.due_at) : undefined, tone: totals.overdue ? "danger" : "default" },
        ]}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid gap-6">
          <Section title="Tools" flush>
            <Table>
              <TableCaption className="sr-only">Tools on this rental</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Tool</TableHead>
                  <TableHead scope="col" className="num">
                    Taken
                  </TableHead>
                  <TableHead scope="col" className="num">
                    Still out
                  </TableHead>
                  <TableHead scope="col" className="num hidden sm:table-cell">
                    Day rate
                  </TableHead>
                  <TableHead scope="col" className="num hidden md:table-cell">
                    Week
                  </TableHead>
                  <TableHead scope="col" className="num hidden md:table-cell">
                    Month
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rental.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <EntityLink href={`/inventory/${item.item_id}`}>{item.name}</EntityLink>
                      <p className="text-xs text-muted-foreground">{item.sku}</p>
                    </TableCell>
                    <TableCell className="num">{item.quantity}</TableCell>
                    <TableCell className="num font-medium">{item.remaining}</TableCell>
                    <TableCell className="num hidden sm:table-cell">{rupees(item.daily_rate)}</TableCell>
                    <TableCell className="num hidden md:table-cell">{rupees(item.weekly_rate)}</TableCell>
                    <TableCell className="num hidden md:table-cell">{rupees(item.monthly_rate)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>
          <Section title="Timeline" flush>
            <Timeline rental={rental} onVoid={(action) => setDialog({ kind: "reason", action })} />
          </Section>
        </div>
        <div className="grid gap-6">
          <Section title="Bill">
            <Summary rows={rows} total={isPositive(totals.credit) ? ["In credit", rupees(totals.credit)] : ["Owed", rupees(totals.balance)]} />
          </Section>
          <Deposits rental={rental} open={setDialog} />
          <Section title="Details">
            <FactList
              items={[
                ["Taken", showDateTime(rental.rented_out_at)],
                ["Site", rental.site_address ?? "—"],
                ["Note", rental.note ?? "—"],
                ["Handled by", rental.created_by ?? "—"],
              ]}
            />
          </Section>
        </div>
      </div>

      {(dialog?.kind === "return" || dialog?.kind === "returnAndPay") && <ReturnDialog rental={rental} pay={dialog.kind === "returnAndPay"} onClose={close} />}
      {dialog?.kind === "sell" && <AddSaleItemDialog rental={rental} onClose={close} />}
      {dialog?.kind === "pay" && (
        <MoneyDialog
          title="Take payment"
          description={`${rupees(totals.balance)} is owed on ${rental.invoice_no}.`}
          path={`/rentals/${rental.id}/payments`}
          submitLabel="Take payment"
          done={(amount) => `${amount} received.`}
          amount={totals.balance}
          max={totals.balance}
          onClose={close}
        />
      )}
      {dialog?.kind === "hold" && (
        <MoneyDialog
          title="Hold deposit"
          description="Held for the customer. It is not income until it is put towards the bill."
          path={`/rentals/${rental.id}/deposits`}
          submitLabel="Hold deposit"
          done={(amount) => `${amount} deposit held.`}
          amount={rental.deposits.length === 0 && isPositive(rental.suggested_deposit) ? rental.suggested_deposit : ""}
          onClose={close}
        />
      )}
      {dialog?.kind === "apply" && (
        <MoneyDialog
          title="Use deposit for the bill"
          description={`${rupees(dialog.deposit.remaining)} is held and ${rupees(totals.balance)} is owed.`}
          path={`/deposits/${dialog.deposit.id}/apply`}
          submitLabel="Use for bill"
          done={(amount) => `${amount} put towards the bill.`}
          amount={fromCents(Math.min(toCents(dialog.deposit.remaining) ?? 0, toCents(totals.balance) ?? 0))}
          max={fromCents(Math.min(toCents(dialog.deposit.remaining) ?? 0, toCents(totals.balance) ?? 0))}
          withMethod={false}
          onClose={close}
        />
      )}
      {dialog?.kind === "reason" && <ReasonDialog action={dialog.action} onClose={close} />}
    </>
  );
}

export function RentalPage() {
  const { id } = useParams();
  const rental = useQuery({ queryKey: ["rentals", id], queryFn: () => api.get<Rental>(`/rentals/${id}`) });
  return (
    <QueryView query={rental} label="Loading the rental…">
      {(data) => <RentalView rental={data} />}
    </QueryView>
  );
}
