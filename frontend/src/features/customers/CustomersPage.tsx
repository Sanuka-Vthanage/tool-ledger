import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { Building2, Eye, Pencil, User, UserPlus, Users } from "lucide-react";
import { useState } from "react";

import { useCan } from "@/app/session";
import { ContactButtons } from "@/components/app/ContactButtons";
import { Pagination, SortHeader, TableFrame, usePaged, useSorted, type Sort } from "@/components/app/DataTable";
import { EmptyState } from "@/components/app/EmptyState";
import { EntityCell } from "@/components/app/EntityCell";
import { IconTile } from "@/components/app/IconTile";
import { SearchField, Toolbar } from "@/components/app/ListToolbar";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { ActionsHead, IconAction, RowActions } from "@/components/app/RowActions";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CustomerDialog } from "@/features/customers/CustomerDialog";
import { useDebounced } from "@/hooks/use-list-params";
import { api, query } from "@/lib/api";
import { showDate } from "@/lib/dates";
import type { Customer } from "@/lib/types";

type Column = "name" | "added";
const sortValue = (customer: Customer, column: Column) => (column === "name" ? customer.display_name : customer.created_at);

function CustomerTable({ customers, onEdit }: { customers: Customer[]; onEdit: (customer: Customer) => void }) {
  const editable = useCan()("editCustomers");
  const [sort, setSort] = useState<Sort<Column>>();
  const paged = usePaged(useSorted(customers, sort, sortValue), 25);
  return (
    <TableFrame footer={<Pagination paged={paged} label="Customer pages" noun="customers" />}>
      <Table>
        <TableCaption className="sr-only">Customers</TableCaption>
        <TableHeader>
          <TableRow>
            <SortHeader k="name" sort={sort} onSort={setSort}>
              Customer
            </SortHeader>
            {editable && (
              <>
                <TableHead scope="col" className="hidden sm:table-cell">
                  Phone
                </TableHead>
                <TableHead scope="col" className="hidden lg:table-cell">
                  Contact
                </TableHead>
              </>
            )}
            <SortHeader k="added" sort={sort} onSort={setSort} className="hidden md:table-cell">
              Added
            </SortHeader>
            {editable && <ActionsHead />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {paged.items.map((customer) => {
            const icon = customer.name ? User : Building2;
            const sub = customer.name ? customer.company_name : null;
            return (
              <TableRow key={customer.id}>
                {editable ? (
                  <EntityCell icon={icon} href={`/customers/${customer.id}`} sub={sub}>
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
                    <TableCell className="hidden tabular-nums sm:table-cell">{customer.phone ?? "—"}</TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <ContactButtons name={customer.display_name} phone={customer.phone} whatsapp={customer.whatsapp} />
                    </TableCell>
                  </>
                )}
                <TableCell className="hidden text-muted-foreground md:table-cell">{showDate(customer.created_at)}</TableCell>
                {editable && (
                  <RowActions>
                    <IconAction icon={Eye} label={`Open ${customer.display_name}`} tip="Open" href={`/customers/${customer.id}`} />
                    <IconAction icon={Pencil} label={`Edit ${customer.display_name}`} tip="Edit" onClick={() => onEdit(customer)} />
                  </RowActions>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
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
      </Toolbar>
      <QueryView query={customers} label="Loading customers…">
        {(rows) =>
          rows.length > 0 ? (
            <CustomerTable customers={rows} onEdit={(customer) => setDialog({ customer })} />
          ) : q ? (
            <EmptyState icon={Users} title="No customers match">
              Try part of the name, or the last digits of the phone number.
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
