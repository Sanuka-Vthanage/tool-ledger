import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";
import type { Customer, Item } from "@/lib/types";

/** Every item, by name. Lists and pickers share it. */
export const useItems = () => useQuery({ queryKey: ["items"], queryFn: () => api.get<Item[]>("/items") });

/** Every customer, by name. */
export const useCustomers = () => useQuery({ queryKey: ["customers"], queryFn: () => api.get<Customer[]>("/customers") });
