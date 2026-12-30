// The API's responses (backend/app/api/serializers.py). Money is a string with two decimals; times are ISO 8601 UTC.

export type Role = "owner" | "cashier" | "rental_clerk" | "storekeeper";
export type Money = string;
export type Method = "cash" | "card" | "bank" | "credit";

export type User = { id: number; username: string; full_name: string; role: Role; active: boolean; created_at: string };
export type Shop = { name: string; address: string | null; phone: string | null };

export type Item = {
  id: number;
  sku: string;
  name: string;
  description: string | null;
  sale_price: Money;
  rent_daily_rate: Money;
  rent_weekly_rate: Money | null;
  rent_monthly_rate: Money | null;
  deposit_amount: Money;
  stock_on_hand: number;
  can_sell: boolean;
  can_rent: boolean;
  active: boolean;
  created_at: string;
};

export type Movement = {
  id: number;
  quantity_delta: number;
  reason: string;
  department: "sales" | "rental";
  ref_type: string | null;
  ref_id: number | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
};

export type Page<T> = { items: T[]; total: number; page: number; page_size: number };
export type WithWarnings<T> = T & { warnings: string[] };

export type CustomerRef = { id: number; display_name: string; phone: string | null; whatsapp: string | null };
export type Customer = CustomerRef & {
  title: string | null;
  name: string | null;
  company_name: string | null;
  id_number: string | null;
  address: string | null;
  company_address: string | null;
  site_address: string | null;
  notes: string | null;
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
    id: number;
    invoice_no: string;
    status: RentalStatus;
    overdue: boolean;
    overdue_days: number;
    due_at: string | null;
    items_out: number;
    running_charge: Money | null;
  }[];
  credit_sales: { id: number; invoice_no: string; created_at: string; total: Money; paid: Money; balance: Money }[];
  history: { kind: "rental" | "sale"; id: number; invoice_no: string; at: string; status: RentalStatus | SaleStatus; amount: Money | null }[];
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
  id: number;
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
  items: { id: number; item_id: number; sku: string; name: string; quantity: number; unit_price: Money; line_total: Money }[];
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
  id: number;
  invoice_no: string;
  customer: CustomerRef;
  rented_out_at: string;
  due_at: string | null;
  created_at: string;
  totals: RentalTotals;
};
export type RentalItem = {
  id: number;
  item_id: number;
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
  item_id: number;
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
  owed: { total: Money; overdue: Money };
  rentals_out: number;
  tools_out: number;
  returned_unpaid: number;
  overdue: {
    id: number;
    invoice_no: string;
    customer: CustomerRef;
    due_at: string;
    days_overdue: number;
    items_out: number;
    balance: Money;
    running_charge: Money;
  }[];
};
