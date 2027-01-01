import type { ReactNode } from "react";

import { Stamp } from "@/components/app/Stamp";
import type { Group, InvoiceView, Status } from "@/features/print/invoice";
import { PaperContent } from "@/features/print/Paper";
import type { Shop } from "@/lib/types";
import { cn } from "@/lib/utils";

const TONES: Record<Status["tone"], string> = {
  good: "text-green-800",
  due: "text-red-800",
  plain: "text-neutral-700",
};

const Heading = ({ children }: { children: ReactNode }) => <h2 className="mb-1.5 text-xs font-medium text-neutral-500">{children}</h2>;

const HEAD = "bg-neutral-100 py-2 text-xs print:py-1.5 font-medium text-neutral-600";

function Lines({ caption, rows, priceLabel }: Group) {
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

function Payments({ payments }: Pick<InvoiceView, "payments">) {
  if (payments.length === 0) return null;
  return (
    <section className="mt-8 break-inside-avoid print:mt-5">
      <h2 className="pb-2 text-sm font-semibold">Payments and deposits</h2>
      <ul className="border-t border-neutral-200">
        {payments.map((payment) => (
          <li key={payment.key} className="flex justify-between gap-4 border-b border-neutral-200 px-3 py-2 print:py-1.5">
            <span>
              <span className="font-medium">{payment.label}</span>
              <span className="block text-xs text-neutral-600">{payment.detail}</span>
            </span>
            <span className="whitespace-nowrap tabular-nums">{payment.amount}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** An invoice in the standard design, without the page around it. */
export function StandardInvoice({ view, shop, logo }: { view: InvoiceView; shop: Shop | undefined; logo: string | null | undefined }) {
  const { title, number, status, billedTo, facts } = view;
  return (
    <PaperContent
      shop={shop}
      logo={logo}
      heading={
        <>
          <h1 className="text-2xl leading-tight font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm font-medium tabular-nums">{number}</p>
          {status.stamp ? <Stamp label={status.label} date={status.stamp.date} className="mt-4 mr-1 text-[#1f6b45]" /> : <p className={cn("mt-1 text-sm font-semibold", TONES[status.tone])}>{status.label}</p>}
        </>
      }
      footer={
        <>
          <span>Thank you for your business.</span>
          <span className="tabular-nums">{number}</span>
        </>
      }
    >
      <section className="my-7 grid gap-x-8 print:my-5 print:py-3.5 gap-y-5 border-y border-neutral-200 py-5 sm:grid-cols-2 print:grid-cols-2">
        <div>
          <Heading>Billed to</Heading>
          <p className="text-sm font-semibold">{billedTo.name}</p>
          {billedTo.address && <p className="whitespace-pre-line text-neutral-600">{billedTo.address}</p>}
          {billedTo.phone && <p className="text-neutral-600">{billedTo.phone}</p>}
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
      {view.groups.map((group) => (
        <Lines key={group.caption} {...group} />
      ))}
      <Totals rows={view.totals} last={view.balance} />
      {view.note && <p className="mt-3 text-right text-xs text-neutral-600">{view.note}</p>}
      <Payments payments={view.payments} />
    </PaperContent>
  );
}
