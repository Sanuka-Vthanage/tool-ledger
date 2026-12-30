import { Ban, Banknote, PackageCheck, ShoppingCart, Undo2, Vault, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useCan } from "@/app/session";
import type { ReasonAction } from "@/components/app/ReasonDialog";
import { IconTile, type TileTone } from "@/components/app/IconTile";
import { IconAction } from "@/components/app/RowActions";
import { StatusBadge } from "@/components/app/StatusBadge";
import { showDateTime } from "@/lib/dates";
import { CONDITION_LABELS, METHOD_LABELS } from "@/lib/labels";
import { isPositive, rupees } from "@/lib/money";
import type { Payment, Rental } from "@/lib/types";
import { cn } from "@/lib/utils";

type Event = {
  key: string;
  at: string;
  icon: LucideIcon;
  tone: TileTone;
  title: string;
  amount?: string;
  body?: ReactNode;
  /** Who came, for example "Paid by Nimal". */
  person?: string | false | null;
  by: string | null;
  note: string | null;
  voided: boolean;
  void_reason: string | null;
  undo: ReasonAction;
};

const PAYMENTS: Record<Payment["kind"], { title: string; icon: LucideIcon; tone: TileTone }> = {
  payment: { title: "Payment", icon: Banknote, tone: "green" },
  deposit_held: { title: "Deposit held", icon: Vault, tone: "blue" },
  deposit_refund: { title: "Deposit given back", icon: Undo2, tone: "neutral" },
  refund: { title: "Credit given back", icon: Undo2, tone: "neutral" },
};

/** Everything that happened on a rental, newest first. */
export function timelineOf(rental: Rental): Event[] {
  const events: Event[] = [
    ...rental.returns.map((event): Event => ({
      key: `return-${event.id}`,
      at: event.returned_at,
      icon: PackageCheck,
      tone: "brand",
      title: "Tools returned",
      body: (
        <ul className="space-y-0.5">
          {event.lines.map((line) => (
            <li key={line.id}>
              {line.quantity} × {line.name}
              {line.condition !== "ok" && <span className="text-destructive"> ({CONDITION_LABELS[line.condition].toLowerCase()})</span>}
              <span className="text-muted-foreground">
                {" "}
                · {line.days_charged} {line.days_charged === 1 ? "day" : "days"}, {rupees(line.charge)}
                {isPositive(line.damage_charge) && ` + ${rupees(line.damage_charge)} damage`}
              </span>
            </li>
          ))}
        </ul>
      ),
      person: event.returned_by && `Brought by ${event.returned_by}`,
      by: event.created_by,
      note: event.note,
      voided: event.voided,
      void_reason: event.void_reason,
      undo: {
        title: "Void this return",
        description: "Its charges are removed from the bill, and the tools count as out with the customer again.",
        label: "Void return",
        path: `/returns/${event.id}/void`,
        done: "Return voided.",
      },
    })),
    ...rental.payments.map((payment): Event => {
      const kind = PAYMENTS[payment.kind];
      return {
        key: `payment-${payment.id}`,
        at: payment.paid_at,
        icon: kind.icon,
        tone: kind.tone,
        title: payment.kind === "payment" && payment.from_deposit ? "Deposit put towards the bill" : kind.title,
        amount: payment.amount.replace("-", ""),
        body: <span className="text-muted-foreground">{[METHOD_LABELS[payment.method] ?? payment.method, payment.reference && `Ref ${payment.reference}`].filter(Boolean).join(" · ")}</span>,
        person: payment.paid_by && `${payment.kind === "refund" ? "Given to" : "Paid by"} ${payment.paid_by}`,
        by: payment.created_by,
        note: payment.note,
        voided: payment.voided,
        void_reason: payment.void_reason,
        undo: {
          title: `Void: ${kind.title.toLowerCase()}`,
          description: "It stops counting on this rental and in the income figures.",
          label: "Void",
          path: `/payments/${payment.id}/void`,
          done: `${kind.title} voided.`,
        },
      };
    }),
    ...rental.sale_lines.map((line): Event => ({
      key: `sale-${line.id}`,
      at: line.created_at,
      icon: ShoppingCart,
      tone: "neutral",
      title: "Item sold",
      amount: line.line_total,
      body: `${line.quantity} × ${line.name} at ${rupees(line.unit_price)}`,
      by: line.created_by,
      note: null,
      voided: line.voided,
      void_reason: line.void_reason,
      undo: {
        title: `Void: ${line.name}`,
        description: "It is taken off the bill and put back into stock.",
        label: "Void item",
        path: `/sale-lines/${line.id}/void`,
        done: "Item voided.",
      },
    })),
  ];
  return events.sort((a, b) => b.at.localeCompare(a.at));
}

export function Timeline({ rental, onVoid }: { rental: Rental; onVoid: (action: ReasonAction) => void }) {
  const can = useCan();
  const events = timelineOf(rental);
  return (
    <ol className="divide-y">
      {events.map((event) => (
        <li key={event.key} className="flex gap-3 px-4 py-3">
          <IconTile icon={event.icon} tone={event.voided ? "neutral" : event.tone} />
          <div className={cn("min-w-0 flex-1 space-y-0.5", event.voided && "opacity-75")}>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium">{event.title}</span>
              {event.amount && <span className={cn("font-medium tabular-nums", event.voided && "line-through")}>{rupees(event.amount)}</span>}
              {event.voided && <StatusBadge tone="muted">Voided</StatusBadge>}
            </p>
            {event.body && <div>{event.body}</div>}
            {event.person && <p>{event.person}</p>}
            <p className="text-xs text-muted-foreground">
              {[showDateTime(event.at), event.by && `recorded by ${event.by}`, event.note, event.void_reason && `Voided: ${event.void_reason}`].filter(Boolean).join(" · ")}
            </p>
          </div>
          {can("void") && !event.voided && <IconAction icon={Ban} tone="danger" label={`Void: ${event.title}, ${showDateTime(event.at)}`} tip="Void" onClick={() => onVoid(event.undo)} />}
        </li>
      ))}
      <li className="flex gap-3 px-4 py-3">
        <IconTile icon={PackageCheck} />
        <div className="space-y-0.5">
          <p className="font-medium">Tools taken</p>
          {rental.taken_by && <p>Taken by {rental.taken_by}</p>}
          <p className="text-xs text-muted-foreground">{[showDateTime(rental.rented_out_at), rental.created_by && `recorded by ${rental.created_by}`].filter(Boolean).join(" · ")}</p>
        </div>
      </li>
    </ol>
  );
}
