import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";

/** A value that settles a moment after the last change, so typing does not send a request per key. */
export function useDebounced<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** A list's search, filter and page, kept in the address so Back and reload return to the same view. */
export function useListParams() {
  const [params, setParams] = useSearchParams();
  const change = (changes: Record<string, string>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  const page = Math.max(1, Number(params.get("page")) || 1);
  const size = Number(params.get("size")) || 25;
  return {
    q: params.get("q") ?? "",
    status: params.get("status") ?? "",
    page,
    size,
    setQ: (q: string) => change({ q, page: "" }),
    setStatus: (status: string) => change({ status, page: "" }),
    /** The state <Pagination> needs, for a list the server pages. */
    paged: (total: number) => ({
      page,
      pages: Math.max(1, Math.ceil(total / size)),
      size,
      total,
      setPage: (next: number) => change({ page: next > 1 ? String(next) : "" }),
      setSize: (next: number) => change({ size: String(next), page: "" }),
    }),
  };
}
