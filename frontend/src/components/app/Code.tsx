import type { ReactNode } from "react";

/** An invoice number or a SKU, in the monospaced face so its characters are easy to tell apart. */
export function Code({ children }: { children: ReactNode }) {
  return <span className="font-mono text-[0.95em]">{children}</span>;
}
