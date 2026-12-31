import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from "react";

import { idleFor } from "@/lib/activity";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import type { Role, User } from "@/lib/types";

type Session = {
  user: User | null;
  loading: boolean;
  /** Set when the server could not be asked who is signed in. */
  problem: Error | null;
  retry: () => void;
  signedIn: (user: User) => void;
  signOut: () => Promise<void>;
};

const Context = createContext<Session | null>(null);
export const ME = ["me"] as const;

/** The server ends a session after this long without use (see server/src/services/sessions.ts). */
const IDLE_MS = 2 * 60 * 60_000;

/** Nothing the last person loaded may be shown to the next. The "me" query itself stays, as SessionProvider watches it. */
function forget(client: QueryClient) {
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== ME[0] });
}

/** The server says nobody is signed in any more: says so, clears the screen and lets the router show the sign-in page. */
export function endSession(client: QueryClient, error: ApiError) {
  const wasIn = Boolean(client.getQueryData(ME));
  if (wasIn || error.code === "session_expired") toast.info("Your session has ended. Please sign in again.");
  if (!wasIn) return;
  forget(client);
  client.setQueryData(ME, null);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const me = useQuery({
    queryKey: ME,
    queryFn: () =>
      api.get<User>("/me").catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) {
          endSession(client, error);
          return null;
        }
        throw error;
      }),
    staleTime: 60_000,
  });

  const switchTo = useCallback(
    (user: User | null) => {
      forget(client);
      client.setQueryData(ME, user);
    },
    [client],
  );

  // Nobody has touched this tab for as long as a session may idle: ask whether it is over, so that customer details do
  // not stay on screen. Someone working in another tab keeps the session open.
  const signedInNow = Boolean(me.data);
  const { refetch } = me;
  useEffect(() => {
    if (!signedInNow) return;
    const timer = setInterval(() => {
      if (idleFor() >= IDLE_MS) void refetch();
    }, 60_000);
    return () => clearInterval(timer);
  }, [signedInNow, refetch]);

  const value = useMemo<Session>(
    () => ({
      user: me.data ?? null,
      loading: me.isPending,
      problem: me.data === undefined ? me.error : null,
      retry: () => void me.refetch(),
      signedIn: switchTo,
      signOut: async () => {
        await api.post("/auth/logout");
        switchTo(null);
      },
    }),
    [me, switchTo],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSession(): Session {
  const value = useContext(Context);
  if (!value) throw new Error("useSession needs a SessionProvider");
  return value;
}

export type Area = "sales" | "rentals" | "customers" | "inventory" | "staff" | "editStock" | "editCustomers" | "void" | "archive" | "reports";

const WHO: Record<Area, readonly Role[]> = {
  sales: ["cashier"],
  rentals: ["rental_clerk"],
  customers: ["cashier", "rental_clerk", "storekeeper"],
  inventory: ["cashier", "rental_clerk", "storekeeper"],
  editStock: ["storekeeper"],
  editCustomers: ["cashier", "rental_clerk"],
  staff: [],
  void: [],
  archive: [],
  reports: [],
};

/** Whether a role may use a part of the app. This only decides what is shown; the server decides what is allowed. */
export const can = (role: Role, area: Area): boolean => role === "owner" || WHO[area].includes(role);

/** The signed-in user's permissions. */
export function useCan(): (area: Area) => boolean {
  const { user } = useSession();
  return (area) => user !== null && can(user.role, area);
}
