import { isPositive, rupees, toCents } from "@/lib/money";

/** An amount owed: strong when there is one, quiet when there is not. Below zero, the customer has paid ahead. */
export function Owed({ amount }: { amount: string }) {
  const cents = toCents(amount) ?? 0;
  if (cents < 0) return <span className="text-success-foreground">{rupees(-cents)} in credit</span>;
  return isPositive(amount) ? <span className="font-semibold">{rupees(amount)}</span> : <span className="text-muted-foreground">{rupees(amount)}</span>;
}
