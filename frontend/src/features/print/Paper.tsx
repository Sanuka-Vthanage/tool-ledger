import { ArrowLeft, Printer } from "lucide-react";
import type { ReactNode } from "react";

import { Link } from "@/components/app/Link";
import { LogoMark } from "@/components/app/Logo";
import { Button } from "@/components/ui/button";
import { useBranding, useShop } from "@/lib/queries";
import type { Shop } from "@/lib/types";
import { cn } from "@/lib/utils";

/** The text and colours of a sheet of paper, whatever the theme. */
export const SHEET = "flex flex-col bg-white text-[13px] leading-normal text-neutral-900";

/** An A4 page, always black on white, and a toolbar that is not printed. */
export function PaperFrame({
  name,
  back,
  actions,
  notice,
  children,
}: {
  /** The name of the tab, and of the PDF when it is saved. */
  name: string;
  back: string;
  /** More buttons, left of Print. They get the shop once all that is printed has loaded. */
  actions?: ((shop: Shop | undefined) => ReactNode) | undefined;
  /** Said above the page, and not printed. */
  notice?: string | undefined;
  children: ReactNode;
}) {
  const shop = useShop();
  const branding = useBranding();
  // The logo and design may fail to load. That must not stop the shop from printing.
  const ready = branding.isPending ? undefined : shop.data;
  return (
    <div className="flow-root min-h-svh bg-muted print:bg-white">
      <title>{`${name} · ToolLedger`}</title>
      <header className="no-print sticky top-0 z-10 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[210mm] items-center gap-3 px-4 sm:px-0">
          <Button asChild variant="ghost" className="-ml-2">
            <Link href={back}>
              <ArrowLeft aria-hidden /> Back
            </Link>
          </Button>
          <div className="ml-auto flex gap-2">
            {actions?.(ready)}
            <Button onClick={() => window.print()} disabled={!ready}>
              <Printer aria-hidden />
              <span>
                Print<span className="max-sm:sr-only"> or save as PDF</span>
              </span>
            </Button>
          </div>
        </div>
        {notice && (
          <p role="status" className="mx-auto max-w-[210mm] px-4 pb-3 text-sm text-muted-foreground sm:px-0">
            {notice}
          </p>
        )}
      </header>
      {/* Colours and shaded rows are part of the design, so they are kept on paper too. */}
      <main className={cn(SHEET, "w-full [print-color-adjust:exact] sm:mx-auto sm:my-8 sm:min-h-[297mm] sm:max-w-[210mm] sm:rounded-sm sm:shadow-md sm:ring-1 sm:ring-black/5 print:m-0 print:min-h-0 print:max-w-none print:shadow-none print:ring-0")}>
        {children}
      </main>
    </div>
  );
}

/** What the standard page holds: the shop's logo and name at the top, and a footer. */
export function PaperContent({ shop, logo, heading, footer, children }: { shop: Shop | undefined; /** Undefined while it loads. */ logo: string | null | undefined; heading: ReactNode; footer: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className="flex-1 px-5 py-6 sm:p-[14mm] print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-6">
          <div className="flex min-w-0 items-start gap-3.5">
            {logo ? <img src={logo} alt="" className="h-13 max-w-40 shrink-0 object-contain object-left" /> : <LogoMark className={logo === undefined ? "invisible size-13 rounded-xl" : "size-13 rounded-xl"} />}
            <div className="min-w-0">
              <p className="text-xl leading-tight font-semibold tracking-tight">{shop?.name ?? "\u00a0"}</p>
              {shop?.address && <p className="mt-1 max-w-64 whitespace-pre-line text-neutral-600">{shop.address}</p>}
              {shop?.phone && <p className="text-neutral-600">{shop.phone}</p>}
            </div>
          </div>
          <div className="sm:text-right print:text-right">{heading}</div>
        </header>
        {children}
      </div>
      <footer className="mx-5 flex justify-between gap-4 border-t border-neutral-200 py-4 text-xs text-neutral-600 sm:mx-[14mm] print:mx-0 print:mt-5 print:py-2 print:pb-0">{footer}</footer>
    </>
  );
}

/** The standard page with its toolbar. */
export function Paper({ heading, footer, children, ...frame }: Omit<Parameters<typeof PaperFrame>[0], "children"> & { heading: ReactNode; footer: ReactNode; children: ReactNode }) {
  const shop = useShop();
  const branding = useBranding();
  return (
    <PaperFrame {...frame}>
      <PaperContent shop={shop.data} logo={branding.isPending ? undefined : (branding.data?.logo ?? null)} heading={heading} footer={footer}>
        {children}
      </PaperContent>
    </PaperFrame>
  );
}
