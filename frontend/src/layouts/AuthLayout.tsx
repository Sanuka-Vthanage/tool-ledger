import type { ReactNode } from "react";

import { AuthBackdrop } from "@/components/app/AuthBackdrop";
import { Logo } from "@/components/app/Logo";

/** The frame of the sign-in and setup pages: the logo, a title and a form, centred on a quiet backdrop. */
export function AuthLayout({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <main className="relative isolate flex min-h-svh flex-col items-center px-5">
      <title>{`${title} · ToolLedger`}</title>
      <AuthBackdrop />
      <div className="flex w-full max-w-[22.5rem] flex-1 flex-col justify-center py-12 duration-500 animate-in fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none">
        <div className="mb-9 flex justify-center">
          <Logo size="lg" />
        </div>
        <div className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mx-auto mt-2 max-w-xs text-sm text-pretty text-muted-foreground">{description}</p>}
        </div>
        <div className="mt-8 [&_button[type=submit]]:h-10 [&_input]:h-10 [&_input]:bg-background">{children}</div>
      </div>
      <p className="pb-6 text-xs text-muted-foreground">Tools, rentals and payments in one place.</p>
    </main>
  );
}
