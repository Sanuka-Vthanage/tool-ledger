import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { Building2, Pencil, User, UserPlus, Users } from "lucide-react";
import { useMemo, useState } from "react";

import { useCan } from "@/app/session";
import { ContactButtons } from "@/components/app/ContactButtons";
import { Pagination, SortHeader, TableFrame, usePaged, useSorted, type Sort } from "@/components/app/DataTable";
import { ArchiveAction } from "@/components/app/ArchiveAction";
import { EmptyState } from "@/components/app/EmptyState";
import { EntityCell } from "@/components/app/EntityCell";
import { FilterTabs } from "@/components/app/FilterTabs";
import { IconTile } from "@/components/app/IconTile";
import { SearchField, Toolbar } from "@/components/app/ListToolbar";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { RecordCard, RecordCards } from "@/components/app/RecordCard";
import { ActionsHead, IconAction, RowActions } from "@/components/app/RowActions";
import { TableSkeleton } from "@/components/app/Skeletons";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CustomerDialog } from "@/features/customers/CustomerDialog";
import { useDebounced } from "@/hooks/use-list-params";
import { api, query } from "@/lib/api";
import { showDate } from "@/lib/dates";
import { customerToArchive } from "@/lib/archive";
import type { Customer } from "@/lib/types";

type Kind = "all" | "people" | "companies";
const KIND: Record<Kind, (customer: Customer) => boolean> = {
  all: () => true,
  people: (customer) => !customer.company_name,
  companies: (customer) => Boolean(customer.company_name),
};

type Column = "name" | "added";
const sortValue = (customer: Customer, column: Column) => (column === "name" ? customer.display_name : customer.created_at);

function CustomerTable({ customers, onEdit }: { customers: Customer[]; onEdit: (customer: Customer) => void }) {
  const editable = useCan()("editCustomers");
  const [sort, setSort] = useState<Sort<Column>>();
  const paged = usePaged(useSorted(customers, sort, sortValue), 25);
  return (
    <TableFrame footer={<Pagination paged={paged} label="Customer pages" noun="customers" />}>
      <RecordCards label="Customers">
        {paged.items.map((customer) => (
          <RecordCard
            key={customer.id}
            href={editable ? `/customers/${customer.id}` : undefined}
            title={customer.display_name}
            sub={[customer.name ? customer.company_name : null, customer.phone].filter((part) => part && part !== customer.display_name).join(" · ")}
            action={
              editable && (
                <>
                  <ContactButtons name={customer.display_name} phone={customer.phone} whatsapp={customer.whatsapp} />
                  <Button variant="ghost" size="xs" aria-label={`Edit ${customer.display_name}`} onClick={() => onEdit(customer)}>
                    <Pencil aria-hidden /> Edit
                  </Button>
                </>
              )
            }
          />
        ))}
      </RecordCards>
      <div className="hidden sm:block">
        <Table>
          <TableCaption className="sr-only">Customers</TableCaption>
          <TableHeader>
            <TableRow>
              <SortHeader k="name" sort={sort} onSort={setSort}>
                Customer
              </SortHeader>
              {editable && (
                <>
                  <TableHead scope="col">Phone</TableHead>
                  <TableHead scope="col" className="hidden md:table-cell">
                    Contact
                  </TableHead>
                </>
              )}
              <SortHeader k="added" sort={sort} onSort={setSort} className="hidden lg:table-cell">
                Added
              </SortHeader>
              {editable && <ActionsHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {paged.items.map((customer) => {
              const icon = customer.company_name && !customer.name ? Building2 : User;
              const sub = customer.name ? customer.company_name : null;
              return (
                <TableRow key={customer.id} className={editable ? "relative" : undefined}>
                  {editable ? (
                    <EntityCell icon={icon} href={`/customers/${customer.id}`} sub={sub} stretch>
                      {customer.display_name}
                    </EntityCell>
                  ) : (
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <IconTile icon={icon} />
                        <div>
                          <p className="font-medium">{customer.display_name}</p>
                          {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
                        </div>
                      </div>
                    </TableCell>
                  )}
                  {editable && (
                    <>
                      <TableCell className="tabular-nums">{customer.phone ?? <span className="text-muted-foreground">None</span>}</TableCell>
                      <TableCell className="hidden md:table-cell">
                        <div className="relative z-10 w-fit">
                          <ContactButtons name={customer.display_name} phone={customer.phone} whatsapp={customer.whatsapp} />
                        </div>
                      </TableCell>
                    </>
                  )}
                  <TableCell className="hidden text-muted-foreground lg:table-cell">{showDate(customer.created_at)}</TableCell>
                  {editable && (
                    <RowActions>
                      <IconAction icon={Pencil} label={`Edit ${customer.display_name}`} tip="Edit" onClick={() => onEdit(customer)} />
                      <ArchiveAction record={customerToArchive(customer)} />
                    </RowActions>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </TableFrame>
  );
}

export function CustomersPage() {
  const editable = useCan()("editCustomers");
  const [typed, setTyped] = useState("");
  const q = useDebounced(typed.trim());
  // Searched on the server, which also matches phone and ID numbers written in other ways.
  const customers = useQuery({
    queryKey: ["customers", "search", q],
    queryFn: () => api.get<Customer[]>(`/customers${query({ q })}`),
    placeholderData: keepPreviousData,
  });
  const [kind, setKind] = useState<Kind>("all");
  const shown = useMemo(() => (customers.data ?? []).filter(KIND[kind]), [customers.data, kind]);
  const count = (of: Kind) => customers.data?.filter(KIND[of]).length;
  const [dialog, setDialog] = useState<{ customer?: Customer }>();
  const add = editable && (
    <Button onClick={() => setDialog({})}>
      <UserPlus aria-hidden /> Add customer
    </Button>
  );
  return (
    <>
      <PageHeader title="Customers" description="People and companies who buy from you or rent your tools." actions={add} />
      <Toolbar>
        <SearchField label={editable ? "Search by name, company, phone or ID number" : "Search by name or company"} value={typed} onChange={(e) => setTyped(e.target.value)} className="sm:max-w-md sm:flex-1" />
        <FilterTabs
          label="Show"
          value={kind}
          onChange={setKind}
          options={[
            { value: "all", label: "All", count: count("all") },
            { value: "people", label: "People", count: count("people") },
            { value: "companies", label: "Companies", count: count("companies") },
          ]}
        />
      </Toolbar>
      <QueryView query={customers} label="Loading customers…" skeleton={<TableSkeleton label="Loading customers…" />}>
        {(rows) =>
          shown.length > 0 ? (
            <CustomerTable customers={shown} onEdit={(customer) => setDialog({ customer })} />
          ) : q || rows.length > 0 ? (
            <EmptyState icon={Users} title="No customers match">
              {q ? "Try part of the name, or the last digits of the phone number." : "Try a different filter."}
            </EmptyState>
          ) : (
            <EmptyState icon={Users} title="No customers yet" action={add}>
              Add one here, or while making a sale or a rental.
            </EmptyState>
          )
        }
      </QueryView>
      {dialog && <CustomerDialog customer={dialog.customer} onClose={() => setDialog(undefined)} />}
    </>
  );
}
