import { useQuery, type UseQueryResult } from "@tanstack/react-query";

import { api, messageOf } from "@/lib/api";
import type { Customer, Item } from "@/lib/types";

/** For a picker: what went wrong when its list could not be loaded at all. */
export const listProblem = (query: UseQueryResult<unknown>) =>
  query.isError && query.data === undefined ? { message: messageOf(query.error), retry: () => void query.refetch() } : undefined;

/** Every item, by name. Lists and pickers share it. */
export const useItems = () => useQuery({ queryKey: ["items"], queryFn: () => api.get<Item[]>("/items") });

/** Every customer, by name. */
export const useCustomers = () => useQuery({ queryKey: ["customers"], queryFn: () => api.get<Customer[]>("/customers") });
