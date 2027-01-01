// The API's responses (server/src/api/serializers.ts). Money is a string with two decimals; times are ISO 8601 UTC.

export type Role = "owner" | "cashier" | "rental_clerk" | "storekeeper";
export type Money = string;
export type Method = "cash" | "card" | "bank" | "credit";

export type User = { id: number; username: string; full_name: string; role: Role; active: boolean; created_at: string };
export type Shop = { name: string; address: string | null; phone: string | null };
/** `logo` is a small picture as a data: address. */
export type Branding = { logo: string | null; design: { name: string; html: string; active: boolean; uploaded_at: string } | null };

export type Item = {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  sale_price: Money;
  rent_daily_rate: Money;
  rent_weekly_rate: Money | null;
  rent_monthly_rate: Money | null;
  deposit_amount: Money;
  stock_on_hand: number;
  /** Listed as running low at this many or fewer, if it is for sale. */
  low_stock_level: number;
  can_sell: boolean;
  can_rent: boolean;
  active: boolean;
  archived: boolean;
  created_at: string;
};

export type Movement = {
  id: number;
  quantity_delta: number;
  reason: string;
  department: "sales" | "rental";
  ref_type: string | null;
  ref_id: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
};

export type ArchiveKind = "sales" | "rentals" | "customers" | "items" | "users";
export type ArchiveEntry = { kind: ArchiveKind; id: string; name: string; detail: string | null; total: Money | null; at: string; by: string | null };

export type Page<T> = { items: T[]; total: number; page: number; page_size: number };
export type WithWarnings<T> = T & { warnings: string[] };

export type CustomerRef = { id: string; display_name: string; phone: string | null; whatsapp: string | null };
export type Customer = CustomerRef & {
  title: string | null;
  name: string | null;
  company_name: string | null;
  id_number: string | null;
  address: string | null;
  company_address: string | null;
  site_address: string | null;
  notes: string | null;
  archived: boolean;
  created_at: string;
};

export type RentalStatus = "active" | "partially_returned" | "returned_unpaid" | "paid" | "cancelled";
export type SaleStatus = "completed" | "cancelled";

export type CustomerProfile = Customer & {
  show_financials: boolean;
  outstanding_balance: Money | null;
  total_business: Money | null;
  rental_count: number;
  sale_count: number;
  last_activity: string | null;
  active_rentals: {
    id: string;
    invoice_no: string;
    status: RentalStatus;
    overdue: boolean;
    overdue_days: number;
    due_at: string | null;
    items_out: number;
    running_charge: Money | null;
  }[];
  credit_sales: { id: string; invoice_no: string; created_at: string; total: Money; paid: Money; balance: Money }[];
  history: { kind: "rental" | "sale"; id: string; invoice_no: string; at: string; status: RentalStatus | SaleStatus; amount: Money | null }[];
};

export type Payment = {
  id: number;
  amount: Money;
  method: Method;
  kind: "payment" | "deposit_held" | "deposit_refund" | "refund";
  department: "sales" | "rental" | null;
  paid_at: string;
  paid_by: string | null;
  reference: string | null;
  note: string | null;
  from_deposit: boolean;
  voided: boolean;
  void_reason: string | null;
  created_by: string | null;
};

export type SaleSummary = {
  id: string;
  invoice_no: string;
  customer: CustomerRef | null;
  status: SaleStatus;
  payment_method: Method;
  total: Money;
  paid: Money;
  balance: Money;
  created_at: string;
};
export type Sale = SaleSummary & {
  subtotal: Money;
  discount: Money;
  note: string | null;
  created_by: string | null;
  customer_address: string | null;
  items: { id: number; item_id: string; sku: string; name: string; quantity: number; unit_price: Money; line_total: Money }[];
  payments: Payment[];
};

export type RentalTotals = {
  billed: Money;
  rental_charges: Money;
  sale_charges: Money;
  damage_charges: Money;
  paid: Money;
  balance: Money;
  credit: Money;
  running_charge: Money;
  items_out: number;
  status: RentalStatus;
  overdue: boolean;
  overdue_days: number;
};
export type RentalSummary = {
  id: string;
  invoice_no: string;
  customer: CustomerRef;
  rented_out_at: string;
  due_at: string | null;
  created_at: string;
  totals: RentalTotals;
};
export type RentalItem = {
  id: number;
  item_id: string;
  sku: string;
  name: string;
  quantity: number;
  remaining: number;
  daily_rate: Money;
  weekly_rate: Money | null;
  monthly_rate: Money | null;
  sale_price: Money;
};
export type RentalSaleLine = {
  id: number;
  item_id: string;
  name: string;
  sku: string;
  quantity: number;
  unit_price: Money;
  line_total: Money;
  created_at: string;
  created_by: string | null;
  voided: boolean;
  void_reason: string | null;
};
export type Condition = "ok" | "damaged" | "lost";
export type RentalReturn = {
  id: number;
  returned_at: string;
  returned_by: string | null;
  note: string | null;
  created_by: string | null;
  voided: boolean;
  void_reason: string | null;
  lines: { id: number; name: string; quantity: number; condition: Condition; days_charged: number; charge: Money; damage_charge: Money }[];
};
export type Deposit = Payment & { remaining: Money };
export type Rental = RentalSummary & {
  site_address: string | null;
  taken_by: string | null;
  note: string | null;
  suggested_deposit: Money;
  created_by: string | null;
  customer_address: string | null;
  items: RentalItem[];
  sale_lines: RentalSaleLine[];
  returns: RentalReturn[];
  payments: Payment[];
  deposits: Deposit[];
};

export type Split = { rental: Money; sales: Money; total: Money };
export type Dashboard = {
  today: Split & { date: string };
  week: Split & { start: string; end: string; daily: (Split & { date: string })[] };
  yesterday: Money;
  /** Last week's takings up to the same weekday as today. */
  last_week_so_far: Money;
  /** What changed hands today, deposits included. */
  till: { cash: Money; card: Money; bank: Money };
  due_soon: { id: string; invoice_no: string; customer: CustomerRef; due_at: string; items_out: number }[];
  /** Null for everyone but the owner. */
  owing: { customer: CustomerRef; amount: Money }[] | null;
  popular: { id: string; name: string; taken: number; stock_on_hand: number }[];
  low_stock: { id: string; name: string; sku: string; stock_on_hand: number; low_stock_level: number }[];
  activity: {
    kind: "rental" | "return" | "sale" | Payment["kind"];
    at: string;
    area: "rentals" | "sales";
    id: string;
    invoice_no: string;
    customer: string | null;
    amount: Money | null;
    by: string | null;
  }[];
  owed: { total: Money; overdue: Money };
  rentals_out: number;
  tools_out: number;
  returned_unpaid: number;
  overdue: {
    id: string;
    invoice_no: string;
    customer: CustomerRef;
    due_at: string;
    days_overdue: number;
    items_out: number;
    balance: Money;
    running_charge: Money;
  }[];
};

export type BackupRun = {
  id: number;
  trigger: "nightly" | "manual";
  status: "running" | "done" | "failed";
  pc: string;
  created_at: string;
  finished_at: string | null;
  size_bytes: number | null;
  error: string | null;
};
export type Backups = {
  /** Hour of the nightly backup, in shop time. */
  hour: number;
  /** Where this PC saves backups. `missing`: not there right now, such as a USB drive that is not plugged in. */
  folder: { path: string; missing: boolean } | null;
  /** Other PCs that make backups too. */
  others: { pc: string; path: string }[];
  /** On this PC. */
  in_progress: boolean;
  attention: "failed" | "old" | null;
  /** From any PC. */
  last_success: BackupRun | null;
  recent: BackupRun[];
};

export type ReportCell = string | number | null;
type ReportCellType = "text" | "money" | "count" | "date" | "time";
export type Report = {
  /** The first and the last day, as plain dates. */
  from: string;
  to: string;
  /** `csv_only`: in the file, but there is no room for it on the screen. */
  columns: { label: string; type: ReportCellType; csv_only: boolean }[];
  /** `cells` are in the order of the columns. */
  rows: { link: { area: "sales" | "rentals" | "inventory"; id: string } | null; cells: ReportCell[] }[];
  totals: { label: string; type: ReportCellType; value: ReportCell }[];
  notes: string[];
};
