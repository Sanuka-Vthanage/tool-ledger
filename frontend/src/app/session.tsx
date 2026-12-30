import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";

import { api, ApiError } from "@/lib/api";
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

export function SessionProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const me = useQuery({
    queryKey: ME,
    queryFn: () =>
      api.get<User>("/me").catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }),
    staleTime: 60_000,
  });

  // Nothing the last person loaded may be shown to the next. The "me" query itself stays, as this component watches it.
  const switchTo = useCallback(
    (user: User | null) => {
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== ME[0] });
      client.setQueryData(ME, user);
    },
    [client],
  );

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

export type Area = "sales" | "rentals" | "customers" | "inventory" | "staff" | "editStock" | "editCustomers" | "void";

const WHO: Record<Area, readonly Role[]> = {
  sales: ["cashier"],
  rentals: ["rental_clerk"],
  customers: ["cashier", "rental_clerk", "storekeeper"],
  inventory: ["cashier", "rental_clerk", "storekeeper"],
  editStock: ["storekeeper"],
  editCustomers: ["cashier", "rental_clerk"],
  staff: [],
  void: [],
};

/** Whether a role may use a part of the app. This only decides what is shown; the server decides what is allowed. */
export const can = (role: Role, area: Area): boolean => role === "owner" || WHO[area].includes(role);

/** The signed-in user's permissions. */
export function useCan(): (area: Area) => boolean {
  const { user } = useSession();
  return (area) => user !== null && can(user.role, area);
}
