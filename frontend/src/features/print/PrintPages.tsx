import { useMutation, useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { useMemo } from "react";
import { useParams } from "react-router";

import { LogoLoader } from "@/components/app/Logo";
import { QueryView } from "@/components/app/QueryView";
import { Button } from "@/components/ui/button";
import { CustomInvoice } from "@/features/print/CustomInvoice";
import { tryDraw } from "@/features/print/draw";
import { type InvoiceView, rentalInvoice, saleInvoice } from "@/features/print/invoice";
import { PaperFrame } from "@/features/print/Paper";
import { StandardInvoice } from "@/features/print/StandardInvoice";
import { api } from "@/lib/api";
import { desktop } from "@/lib/desktop";
import { useBranding, useShop } from "@/lib/queries";
import { toast } from "@/lib/toast";
import type { Rental, Sale } from "@/lib/types";
import { invoiceMessage, whatsappLink } from "@/lib/whatsapp";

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

type FrameProps = Omit<Parameters<typeof PaperFrame>[0], "children">;

/** An invoice on paper: in the shop's own design if it has one that works, and otherwise in the standard one. */
function Invoice({ view, back }: { view: InvoiceView; back: string }) {
  const { number, customer, message } = view;
  const shop = useShop();
  const branding = useBranding();
  const design = branding.data?.design?.active ? branding.data.design : null;
  const logo = branding.data?.logo ?? null;
  const drawn = useMemo(() => (design && shop.data ? tryDraw(design.html, view, shop.data, logo) : null), [design, view, shop.data, logo]);
  if (branding.isPending || (design && shop.isPending)) return <LogoLoader label="Loading the invoice…" className="min-h-svh" />;

  const phone = customer?.whatsapp || customer?.phone;
  const problem = branding.isError && !branding.data ? "Your logo and invoice design could not be loaded, so this is the standard design." : design && shop.data && !drawn ? "Your invoice design could not be used for this invoice, so this is the standard design. The owner can check it in Settings." : undefined;
  const frame: FrameProps = {
    name: number,
    back,
    notice: problem,
    actions: (ready) => message && customer && phone && <SendButton number={number} phone={phone} text={invoiceMessage({ customer, number, shop: ready?.name ?? "", ...message })} disabled={!ready} />,
  };
  if (!drawn)
    return (
      <PaperFrame {...frame}>
        <StandardInvoice view={view} shop={shop.data} logo={logo} />
      </PaperFrame>
    );
  return (
    <PaperFrame {...frame}>
      <h1 className="sr-only print:hidden">{`${view.title} ${number}`}</h1>
      <CustomInvoice drawn={drawn} className="sm:p-[14mm] print:p-0" />
    </PaperFrame>
  );
}

function SaleInvoice({ sale }: { sale: Sale }) {
  const view = useMemo(() => saleInvoice(sale), [sale]);
  return <Invoice view={view} back={`/sales/${sale.id}`} />;
}

function RentalInvoice({ rental }: { rental: Rental }) {
  const view = useMemo(() => rentalInvoice(rental), [rental]);
  return <Invoice view={view} back={`/rentals/${rental.id}`} />;
}

export function PrintSalePage() {
  const { id } = useParams();
  const sale = useQuery({ queryKey: ["sales", id], queryFn: () => api.get<Sale>(`/sales/${id}`) });
  return (
    <QueryView query={sale} label="Loading the invoice…" skeleton={<LogoLoader label="Loading the invoice…" className="min-h-svh" />}>
      {(data) => <SaleInvoice sale={data} />}
    </QueryView>
  );
}

export function PrintRentalPage() {
  const { id } = useParams();
  const rental = useQuery({ queryKey: ["rentals", id], queryFn: () => api.get<Rental>(`/rentals/${id}`) });
  return (
    <QueryView query={rental} label="Loading the invoice…" skeleton={<LogoLoader label="Loading the invoice…" className="min-h-svh" />}>
      {(data) => <RentalInvoice rental={data} />}
    </QueryView>
  );
}
