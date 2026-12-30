import { z } from "zod";

import { toCents } from "@/lib/money";

// Shared rules for form fields. They match the server's checks, which stay the authority.

export const text = (max: number) => z.string().trim().max(max, `Use at most ${max} characters.`);
export const requiredText = (max: number, message: string) => text(max).min(1, message);

const amountMessage = "Enter an amount, for example 1500.00.";
/** An amount that may be left empty. */
export const money = z.string().trim().refine((v) => v === "" || (toCents(v) ?? -1) >= 0, amountMessage);
/** An amount above zero. */
export const positiveMoney = z.string().trim().refine((v) => (toCents(v) ?? 0) > 0, "Enter an amount above zero.");
/** A whole number of at least one, as typed. */
export const quantity = z.string().trim().regex(/^[1-9]\d{0,5}$/, "Enter 1 or more.");

/** An amount as the API takes it: no thousands separators. */
export const clean = (value: string): string => value.trim().replace(/,/g, "");

/** The attributes that tie a control to its Field label, hint and error. */
export function control(id: string, error?: string) {
  return { id, "aria-invalid": error ? true : undefined, "aria-describedby": error ? `${id}-error` : undefined } as const;
}
