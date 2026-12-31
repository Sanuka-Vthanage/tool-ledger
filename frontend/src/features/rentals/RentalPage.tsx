import { useMutation, useQuery } from "@tanstack/react-query";
import { Banknote, PackageCheck, Printer, ShoppingCart, Undo2, Vault, Wrench } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useParams } from "react-router";

import { Code } from "@/components/app/Code";
import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { ContactButtons } from "@/components/app/ContactButtons";
import { ArchiveAction } from "@/components/app/ArchiveAction";
import { DetailHeader } from "@/components/app/DetailHeader";
import { EntityLink } from "@/components/app/EntityCell";
import { ProgressBar } from "@/components/app/motion";
import { MoneyDialog } from "@/components/app/MoneyDialog";
import { QueryView } from "@/components/app/QueryView";
import { ReasonDialog, type ReasonAction } from "@/components/app/ReasonDialog";
import { MoreActions, type MoreItem } from "@/components/app/RowActions";
import { FactList, Section } from "@/components/app/Section";
import { DetailSkeleton } from "@/components/app/Skeletons";
import { Stamp } from "@/components/app/Stamp";
import { StatusStrip, type StripTone } from "@/components/app/StatusStrip";
import { Summary } from "@/components/app/Summary";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AddSaleItemDialog } from "@/features/rentals/AddSaleItemDialog";
import { RentalBadge } from "@/features/rentals/RentalBadge";
import { ReturnDialog } from "@/features/rentals/ReturnDialog";
import { Timeline } from "@/features/rentals/Timeline";
import { api } from "@/lib/api";
import { showDateTime } from "@/lib/dates";
import { rentalToArchive } from "@/lib/archive";
import { METHOD_LABELS, plural } from "@/lib/labels";
import { fromCents, isPositive, rupees, toCents } from "@/lib/money";
import { paidOn } from "@/lib/payments";
import { toast } from "@/lib/toast";
import type { Deposit, Rental } from "@/lib/types";
import { cn } from "@/lib/utils";

type Open = { kind: "return" | "returnAndPay" | "pay" | "sell" | "hold" | "giveBack" } | { kind: "apply"; deposit: Deposit } | { kind: "reason"; action: ReasonAction };

function Deposits({ rental, open }: { rental: Rental; open: (dialog: Open) => void }) {
  const settle = useMutation({
    mutationFn: () => api.post<Rental>(`/rentals/${rental.id}/deposits/settle`),
    meta: { errors: "toast" },
    onSuccess: () => toast.success("Deposits settled."),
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
                    <span className="block text-sm font-medium text-foreground tabular-nums">{rupees(deposit.remaining)}</span>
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

/** Where the rental stands, in words. */
function standing(rental: Rental): { title: string; tone: StripTone; detail: ReactNode } {
  const { totals, due_at } = rental;
  const due = due_at && <span>{showDateTime(due_at)}</span>;
  if (totals.status === "cancelled") return { title: "Cancelled", tone: "default", detail: null };
  if (totals.overdue) return { title: `${plural(totals.overdue_days, "day")} overdue`, tone: "danger", detail: <>Was due {due}</> };
  if (totals.items_out > 0) return { title: "Out with the customer", tone: "default", detail: due ? <>Due back {due}</> : "No due date was set" };
  if (isPositive(totals.balance)) return { title: "Returned, not paid", tone: "warning", detail: "Every tool is back. The bill is still open." };
  return { title: "Returned and settled", tone: "success", detail: "Every tool is back and nothing is owed." };
}

function Tools({ rental }: { rental: Rental }) {
  return (
    <Section title="Tools" description="Charged at the cheapest mix of day, week and month rates." flush>
      <Table>
        <TableCaption className="sr-only">Tools on this rental</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Tool</TableHead>
            <TableHead scope="col">Returned</TableHead>
            <TableHead scope="col" className="num">
              Day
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
                <p className="text-xs text-muted-foreground">
                  <Code>{item.sku}</Code>
                </p>
              </TableCell>
              <TableCell>
                <span className={cn("tabular-nums", item.remaining === 0 ? "text-muted-foreground" : "font-medium")}>
                  {item.quantity - item.remaining} of {item.quantity}
                </span>
              </TableCell>
              <TableCell className="num">{rupees(item.daily_rate)}</TableCell>
              <TableCell className="num hidden md:table-cell">{rupees(item.weekly_rate)}</TableCell>
              <TableCell className="num hidden md:table-cell">{rupees(item.monthly_rate)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}

function Goods({ rental, onSell }: { rental: Rental; onSell?: () => void }) {
  const lines = rental.sale_lines.filter((line) => !line.voided);
  if (lines.length === 0 && !onSell) return null;
  return (
    <Section
      title="Goods sold"
      flush={lines.length > 0}
      action={
        onSell && (
          <Button variant="outline" size="sm" onClick={onSell}>
            <ShoppingCart aria-hidden /> Sell an item
          </Button>
        )
      }
    >
      {lines.length === 0 ? (
        <p className="text-muted-foreground">Nothing was sold with this rental.</p>
      ) : (
        <Table>
          <TableCaption className="sr-only">Goods sold with this rental</TableCaption>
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
            {lines.map((line) => (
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
  const inCredit = isPositive(totals.credit);
  const sellable = totals.status !== "paid" && totals.status !== "cancelled";
  const taken = rental.items.reduce((sum, item) => sum + item.quantity, 0);
  const back = taken - totals.items_out;
  const held = rental.deposits.reduce((sum, deposit) => sum + (deposit.voided ? 0 : (toCents(deposit.remaining) ?? 0)), 0);
  // The balance is below zero when in credit.
  const ifBackNow = (toCents(totals.balance) ?? 0) + (toCents(totals.running_charge) ?? 0);
  const more: MoreItem[] = [
    ...(isOut ? [{ label: "Return without payment", icon: PackageCheck, onSelect: () => setDialog({ kind: "return" }) }] : []),
    ...(isOut ? [{ label: "Take payment", icon: Banknote, onSelect: () => setDialog({ kind: "pay" }) }] : []),
    ...(sellable ? [{ label: "Sell an item", icon: ShoppingCart, onSelect: () => setDialog({ kind: "sell" }) }] : []),
    { label: "Hold deposit", icon: Vault, onSelect: () => setDialog({ kind: "hold" }) },
    { label: "Print or send invoice", icon: Printer, href: `/rentals/${rental.id}/print` },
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
        // Once paid, the stamp below says so.
        status={totals.status !== "paid" && <RentalBadge {...totals} />}
        meta={[<EntityLink href={`/customers/${customer.id}`}>{customer.display_name}</EntityLink>, <ContactButtons name={customer.display_name} phone={customer.phone} whatsapp={customer.whatsapp} />]}
        actions={
          <>
            <ArchiveAction record={rentalToArchive(rental)} backTo="/rentals" />
            <MoreActions label="More actions" variant="outline" items={more} />
            {isOut ? (
              <Button onClick={() => setDialog({ kind: "returnAndPay" })}>
                <PackageCheck aria-hidden /> Return and pay
              </Button>
            ) : owes ? (
              <Button onClick={() => setDialog({ kind: "pay" })}>
                <Banknote aria-hidden /> Take payment
              </Button>
            ) : (
              inCredit && (
                <Button onClick={() => setDialog({ kind: "giveBack" })}>
                  <Undo2 aria-hidden /> Give back {rupees(totals.credit)}
                </Button>
              )
            )}
          </>
        }
      />
      <StatusStrip
        {...standing(rental)}
        stamp={totals.status === "paid" && <Stamp label="Paid" date={paidOn(rental.payments)} />}
        figures={[
          inCredit
            ? { label: "In credit", value: rupees(totals.credit), tone: "success", hint: isOut ? "Used as tools come back" : "To give back to the customer" }
            : { label: "Owed now", value: rupees(totals.balance), tone: owes ? "warning" : "default", hint: "For what is billed" },
          ...(isOut ? [{ label: "Rent so far", value: rupees(totals.running_charge), hint: "Added when tools come back" }] : []),
          { label: "Deposit", value: rupees(held), hint: "Held for the customer" },
        ]}
      >
        <div className="space-y-1.5">
          <ProgressBar value={taken ? (back / taken) * 100 : 0} label="Tools returned" />
          <p className="text-xs text-muted-foreground tabular-nums">
            {back} of {plural(taken, "tool")} returned
          </p>
        </div>
      </StatusStrip>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="grid min-w-0 gap-6">
          <Tools rental={rental} />
          <Goods rental={rental} onSell={sellable ? () => setDialog({ kind: "sell" }) : undefined} />
          <Section title="Activity" description="Newest first." flush>
            <Timeline rental={rental} onVoid={(action) => setDialog({ kind: "reason", action })} />
          </Section>
        </div>
        <div className="grid min-w-0 gap-6">
          <Section title="Bill">
            <Summary rows={rows} total={inCredit ? ["In credit", rupees(totals.credit)] : ["Owed", rupees(totals.balance)]} />
            {isOut && ifBackNow > 0 && (
              <p className="mt-4 rounded-lg bg-muted px-3 py-2.5 text-xs text-muted-foreground">
                If everything came back now, about <span className="font-medium text-foreground tabular-nums">{rupees(ifBackNow)}</span> would be owed{held > 0 && ", before the deposit"}.
              </p>
            )}
          </Section>
          <Deposits rental={rental} open={setDialog} />
          <Section title="Customer and site">
            <FactList
              items={[
                ["Customer", customer.display_name],
                ...(customer.phone ? [["Phone", customer.phone] as [ReactNode, ReactNode]] : []),
                ["Taken", showDateTime(rental.rented_out_at)],
                ...(rental.taken_by ? [["Taken by", rental.taken_by] as [ReactNode, ReactNode]] : []),
                ...(rental.site_address ? [["Site", rental.site_address] as [ReactNode, ReactNode]] : []),
                ...(rental.note ? [["Note", rental.note] as [ReactNode, ReactNode]] : []),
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
          description={inCredit ? `${rupees(totals.credit)} is already in credit on ${rental.invoice_no}.` : `${rupees(totals.balance)} is owed on ${rental.invoice_no}.`}
          path={`/rentals/${rental.id}/payments`}
          submitLabel="Take payment"
          done={(amount) => `${amount} received.`}
          amount={owes ? totals.balance : ""}
          max={isOut ? undefined : totals.balance}
          hint={isOut ? "Anything above what is owed is kept as credit and used as tools come back." : undefined}
          customerId={customer.id}
          onClose={close}
        />
      )}
      {dialog?.kind === "giveBack" && (
        <MoneyDialog
          title="Give back credit"
          description={`Hand ${rupees(totals.credit)} back to the customer. It is taken off today's income.`}
          path={`/rentals/${rental.id}/refund-credit`}
          submitLabel="Record as given back"
          done={(amount) => `${amount} given back.`}
          amount={totals.credit}
          fixed
          personLabel="Given to (optional)"
          customerId={customer.id}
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
          customerId={customer.id}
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
    <QueryView query={rental} label="Loading the rental…" skeleton={<DetailSkeleton label="Loading the rental…" />}>
      {(data) => <RentalView rental={data} />}
    </QueryView>
  );
}
