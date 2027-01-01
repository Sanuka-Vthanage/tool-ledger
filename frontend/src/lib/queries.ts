import { useQuery, type UseQueryResult } from "@tanstack/react-query";

import { api, messageOf } from "@/lib/api";
import type { Branding, Customer, Item, Shop } from "@/lib/types";

/** For a picker: what went wrong when its list could not be loaded at all. */
export const listProblem = (query: UseQueryResult<unknown>) =>
  query.isError && query.data === undefined ? { message: messageOf(query.error), retry: () => void query.refetch() } : undefined;

/** Every item, by name. Lists and pickers share it. */
export const useItems = () => useQuery({ queryKey: ["items"], queryFn: () => api.get<Item[]>("/items") });

/** Every customer, by name. */
export const useCustomers = () => useQuery({ queryKey: ["customers"], queryFn: () => api.get<Customer[]>("/customers") });

export const useShop = () => useQuery({ queryKey: ["shop"], queryFn: () => api.get<Shop>("/shop"), staleTime: Infinity });

/** The shop's logo and its own invoice design. Checked again on each visit, as another PC may have changed them. */
export const useBranding = () => useQuery({ queryKey: ["shop", "branding"], queryFn: () => api.get<Branding>("/shop/branding") });
