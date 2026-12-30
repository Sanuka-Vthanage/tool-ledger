import type { UseQueryResult } from "@tanstack/react-query";
import { SearchX } from "lucide-react";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/app/EmptyState";
import { ErrorMessage, LoadingState } from "@/components/app/Feedback";
import { Button } from "@/components/ui/button";
import { ApiError, messageOf } from "@/lib/api";

/** Shows a query's data, or a skeleton while it loads (`skeleton`, or plain rows), or what went wrong with a way to try again. */
export function QueryView<T>({ query, label, rows = 6, skeleton, children }: { query: UseQueryResult<T>; label: string; rows?: number; skeleton?: ReactNode; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isPending) return skeleton ?? <LoadingState label={label} rows={rows} />;
  if (query.error instanceof ApiError && query.error.status === 404) {
    return (
      <EmptyState icon={SearchX} title="Not found">
        This record does not exist, or the address is wrong.
      </EmptyState>
    );
  }
  return (
    <div>
      <ErrorMessage>{messageOf(query.error)}</ErrorMessage>
      <Button variant="outline" onClick={() => void query.refetch()}>
        Try again
      </Button>
    </div>
  );
}
