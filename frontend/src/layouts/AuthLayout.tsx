import type { ReactNode } from "react";

import { AuthBackdrop } from "@/components/app/AuthBackdrop";
import { Logo } from "@/components/app/Logo";

/** The frame of the sign-in and setup pages: the form on the left and the pattern on the right. Small screens show only the form. */
export function AuthLayout({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <main className="grid min-h-svh bg-background lg:grid-cols-2">
      <title>{`${title} · ToolLedger`}</title>
      <div className="flex min-w-0 flex-col px-5 py-6 sm:px-10">
        <Logo size="lg" />
        <div className="mx-auto flex w-full max-w-[22.5rem] flex-1 flex-col justify-center py-12 duration-500 animate-in fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-2 text-sm text-pretty text-muted-foreground">{description}</p>}
          <div className="mt-8 [&_button[type=submit]]:h-10 [&_input]:h-10 [&_input]:bg-background">{children}</div>
        </div>
        <p className="text-xs text-muted-foreground">Tools, rentals and payments in one place.</p>
      </div>
      <AuthBackdrop className="hidden border-l lg:block" />
    </main>
  );
}
