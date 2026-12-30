import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { ThemeProvider } from "next-themes";
import { useState, type ReactNode } from "react";

import { endSession, ME, SessionProvider } from "@/app/session";
import { Toaster } from "@/components/app/Toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError, messageOf } from "@/lib/api";
import { toast } from "@/lib/toast";

declare module "@tanstack/react-query" {
  interface Register {
    /**
     * Where a failed action is explained. By default a form shows what is wrong with its input (400) and everything
     * else is also a toast. "toast": there is no form, so always a toast. "inline": the page shows it, so never a toast.
     */
    mutationMeta: { errors?: "toast" | "inline" };
  }
}

export function createClient(): QueryClient {
  /** Handles what any request can run into. Returns whether the user has been told already. */
  const handled = (error: unknown): boolean => {
    if (!(error instanceof ApiError)) return false;
    // The role may have changed since the page loaded, so what is on offer is checked again.
    if (error.status === 403) void client.invalidateQueries({ queryKey: ME });
    if (error.status !== 401) return false;
    endSession(client, error);
    return true;
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        // With nothing on screen yet, the page itself shows the error (QueryView, Picker).
        if (!handled(error) && query.state.data !== undefined) toast.error(`Could not refresh. ${messageOf(error)}`);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _values, _context, mutation) => {
        if (handled(error)) return;
        const where = mutation.meta?.errors;
        const input = error instanceof ApiError && error.status === 400;
        if (where === "toast" || (where !== "inline" && !input)) toast.error(messageOf(error));
      },
      // One sale moves stock, balances and the dashboard, so after any change everything on screen is refreshed.
      onSuccess: () => void client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== ME[0] }),
    }),
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      },
    },
  });
  return client;
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(createClient);
  return (
    <ThemeProvider scriptProps={{ type: "application/json" }} attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <MotionConfig reducedMotion="user">
        <TooltipProvider delayDuration={300}>
          <QueryClientProvider client={client}>
            <SessionProvider>{children}</SessionProvider>
          </QueryClientProvider>
          <Toaster />
        </TooltipProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}
