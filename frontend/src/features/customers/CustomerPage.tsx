import { useQuery } from "@tanstack/react-query";
import { Building2, History, Pencil, Plus, Receipt, User, Wrench } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useParams } from "react-router";

import { useCan } from "@/app/session";
import { Code } from "@/components/app/Code";
import { ContactButtons } from "@/components/app/ContactButtons";
import { Pagination, TableFrame, usePaged } from "@/components/app/DataTable";
import { ArchiveAction } from "@/components/app/ArchiveAction";
import { DetailHeader } from "@/components/app/DetailHeader";
import { EmptyState } from "@/components/app/EmptyState";
import { EntityLink } from "@/components/app/EntityCell";
import { Link } from "@/components/app/Link";
import { PageTabs } from "@/components/app/PageTabs";
import { QueryView } from "@/components/app/QueryView";
import { FactList, Section } from "@/components/app/Section";
import { DetailSkeleton } from "@/components/app/Skeletons";
import { StatGrid, type Stat } from "@/components/app/StatGrid";
import { StampMark } from "@/components/app/Stamp";
import { StatusBadge } from "@/components/app/StatusBadge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { CustomerDialog } from "@/features/customers/CustomerDialog";
import { RentalBadge } from "@/features/rentals/RentalBadge";
import { api } from "@/lib/api";
import { showDate, showDateTime } from "@/lib/dates";
import { customerToArchive } from "@/lib/archive";
import { STATUS } from "@/lib/labels";
import { isPositive, rupees } from "@/lib/money";
import type { CustomerProfile } from "@/lib/types";

/** The record's number: a link when the user's role may open it. */
function Ref({ kind, id, children }: { kind: "rental" | "sale"; id: string; children: ReactNode }) {
  const can = useCan();
  return can(kind === "rental" ? "rentals" : "sales") ? <EntityLink href={`/${kind}s/${id}`}><Code>{children}</Code></EntityLink> : <span className="font-medium"><Code>{children}</Code></span>;
}

function ActiveRentals({ profile }: { profile: CustomerProfile }) {
  if (profile.active_rentals.length === 0) return <EmptyState icon={Wrench} title="Nothing is out with this customer" />;
  return (
    <TableFrame>
      <Table>
        <TableCaption className="sr-only">Rentals that are out</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Rental</TableHead>
            <TableHead scope="col">Status</TableHead>
            <TableHead scope="col">Due</TableHead>
            <TableHead scope="col" className="num">
              Tools out
            </TableHead>
            {profile.show_financials && (
              <TableHead scope="col" className="num">
                Charge so far
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {profile.active_rentals.map((rental) => (
            <TableRow key={rental.id}>
              <TableCell>
                <Ref kind="rental" id={rental.id}>
                  {rental.invoice_no}
                </Ref>
              </TableCell>
              <TableCell>
                <RentalBadge {...rental} />
              </TableCell>
              <TableCell>{rental.due_at ? showDateTime(rental.due_at) : "No due date"}</TableCell>
              <TableCell className="num">{rental.items_out}</TableCell>
              {profile.show_financials && <TableCell className="num">{rupees(rental.running_charge)}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableFrame>
  );
}

function CreditSales({ profile }: { profile: CustomerProfile }) {
  if (profile.credit_sales.length === 0) return <EmptyState icon={Receipt} title="No unpaid credit sales" />;
  return (
    <TableFrame>
      <Table>
        <TableCaption className="sr-only">Unpaid credit sales</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Sale</TableHead>
            <TableHead scope="col">Date</TableHead>
            <TableHead scope="col" className="num">
              Total
            </TableHead>
            <TableHead scope="col" className="num">
              Paid
            </TableHead>
            <TableHead scope="col" className="num">
              Owed
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {profile.credit_sales.map((sale) => (
            <TableRow key={sale.id}>
              <TableCell>
                <Ref kind="sale" id={sale.id}>
                  {sale.invoice_no}
                </Ref>
              </TableCell>
              <TableCell>{showDate(sale.created_at)}</TableCell>
              <TableCell className="num">{rupees(sale.total)}</TableCell>
              <TableCell className="num">{rupees(sale.paid)}</TableCell>
              <TableCell className="num font-medium">{rupees(sale.balance)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableFrame>
  );
}

function HistoryTable({ profile }: { profile: CustomerProfile }) {
  const paged = usePaged(profile.history, 10);
  if (profile.history.length === 0)
    return (
      <EmptyState icon={History} title="No history yet">
        Rentals and sales for this customer will show here.
      </EmptyState>
    );
  return (
    <TableFrame footer={<Pagination paged={paged} label="History pages" noun="records" />}>
      <Table>
        <TableCaption className="sr-only">Rentals and sales</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Date</TableHead>
            <TableHead scope="col">Record</TableHead>
            <TableHead scope="col">Status</TableHead>
            {profile.show_financials && (
              <TableHead scope="col" className="num">
                Amount
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {paged.items.map((entry) => (
            <TableRow key={`${entry.kind}-${entry.id}`}>
              <TableCell className="text-muted-foreground">{showDateTime(entry.at)}</TableCell>
              <TableCell>
                <Ref kind={entry.kind} id={entry.id}>
                  {entry.invoice_no}
                </Ref>
                <span className="ml-2 text-xs text-muted-foreground">{entry.kind === "rental" ? "Rental" : "Sale"}</span>
              </TableCell>
              <TableCell>
                {entry.status === "paid" ? <StampMark>{STATUS.paid.label}</StampMark> : <StatusBadge tone={STATUS[entry.status].tone}>{STATUS[entry.status].label}</StatusBadge>}
              </TableCell>
              {profile.show_financials && <TableCell className="num">{rupees(entry.amount)}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableFrame>
  );
}

/** Details that are filled in. A group with nothing in it is left out, or says so. */
function Facts({ title, items, empty }: { title: string; items: [string, string | null][]; empty?: string }) {
  const known = items.filter(([, value]) => value);
  if (known.length === 0 && !empty) return null;
  return <Section title={title}>{known.length > 0 ? <FactList items={known} /> : <p className="text-muted-foreground">{empty}</p>}</Section>;
}

function Profile({ profile }: { profile: CustomerProfile }) {
  const can = useCan();
  const [editing, setEditing] = useState(false);
  const stats: Stat[] = [
    ...(profile.show_financials
      ? [
          { label: "Owes now", value: rupees(profile.outstanding_balance), tone: isPositive(profile.outstanding_balance) ? ("warning" as const) : ("default" as const) },
          { label: "Total business", value: rupees(profile.total_business) },
        ]
      : []),
    { label: "Rentals", value: profile.rental_count },
    { label: "Sales", value: profile.sale_count },
    { label: "Last activity", value: showDate(profile.last_activity) },
  ];
  return (
    <>
      <DetailHeader
        icon={profile.company_name && !profile.name ? Building2 : User}
        title={profile.display_name}
        status={profile.archived && <StatusBadge tone="muted">Archived</StatusBadge>}
        meta={[profile.name ? profile.company_name : null, profile.phone === profile.display_name ? null : profile.phone]}
        actions={
          <>
            <ContactButtons name={profile.display_name} phone={profile.phone} whatsapp={profile.whatsapp} />
            {!profile.archived && (
              <>
                <ArchiveAction record={customerToArchive(profile)} backTo="/customers" />
                <Button variant="outline" onClick={() => setEditing(true)}>
                  <Pencil aria-hidden /> Edit
                </Button>
                {can("sales") && (
                  <Button asChild variant="outline">
                    <Link href={`/sales/new?customer=${profile.id}`}>
                      <Plus aria-hidden /> New sale
                    </Link>
                  </Button>
                )}
                {can("rentals") && (
                  <Button asChild>
                    <Link href={`/rentals/new?customer=${profile.id}`}>
                      <Plus aria-hidden /> New rental
                    </Link>
                  </Button>
                )}
              </>
            )}
          </>
        }
      />
      <StatGrid items={stats} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <Tabs defaultValue={profile.active_rentals.length > 0 ? "out" : "history"} className="min-w-0">
          <PageTabs
            label="Customer records"
            tabs={[
              { value: "out", label: "Out now", count: profile.active_rentals.length },
              ...(profile.show_financials ? [{ value: "credit", label: "Unpaid sales", count: profile.credit_sales.length }] : []),
              { value: "history", label: "History", count: profile.history.length },
            ]}
          />
          <TabsContent value="out">
            <ActiveRentals profile={profile} />
          </TabsContent>
          {profile.show_financials && (
            <TabsContent value="credit">
              <CreditSales profile={profile} />
            </TabsContent>
          )}
          <TabsContent value="history">
            <HistoryTable profile={profile} />
          </TabsContent>
        </Tabs>
        <div className="grid min-w-0 gap-6">
          <Facts title="Contact" items={[["Phone", profile.phone], ["WhatsApp", profile.whatsapp], ["ID number", profile.id_number], ["Address", profile.address]]} empty="No contact details yet." />
          <Facts title="Company" items={[["Name", profile.company_name], ["Address", profile.company_address]]} />
          <Facts title="Site and notes" items={[["Site address", profile.site_address], ["Notes", profile.notes]]} />
          <p className="px-1 text-xs text-muted-foreground">Customer since {showDate(profile.created_at)}</p>
        </div>
      </div>
      {editing && <CustomerDialog customer={profile} onClose={() => setEditing(false)} />}
    </>
  );
}

export function CustomerPage() {
  const { id } = useParams();
  const profile = useQuery({ queryKey: ["customers", id], queryFn: () => api.get<CustomerProfile>(`/customers/${id}`) });
  return (
    <QueryView query={profile} label="Loading the customer…" skeleton={<DetailSkeleton label="Loading the customer…" />}>
      {(data) => <Profile key={data.id} profile={data} />}
    </QueryView>
  );
}
