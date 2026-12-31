import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import type { ReactNode } from "react";

import { Link } from "@/components/app/Link";
import { LogoMark } from "@/components/app/Logo";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { Shop } from "@/lib/types";

/** An A4 page with the shop's name, always black on white, and a toolbar that is not printed. */
export function Paper({
  name,
  back,
  actions,
  heading,
  footer,
  children,
}: {
  /** The name of the tab, and of the PDF when it is saved. */
  name: string;
  back: string;
  /** More buttons, left of Print. */
  actions?: (shop: Shop | undefined) => ReactNode;
  heading: ReactNode;
  footer: ReactNode;
  children: ReactNode;
}) {
  const shop = useQuery({ queryKey: ["shop"], queryFn: () => api.get<Shop>("/shop"), staleTime: Infinity });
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
            {actions?.(shop.data)}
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
            <div className="sm:text-right print:text-right">{heading}</div>
          </header>
          {children}
        </div>
        <footer className="mx-5 flex justify-between gap-4 border-t border-neutral-200 py-4 text-xs text-neutral-600 sm:mx-[14mm] print:mx-0 print:mt-5 print:py-2 print:pb-0">{footer}</footer>
      </main>
    </div>
  );
}
