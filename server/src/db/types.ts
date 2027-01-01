/** What is stored. `_id` is a number from `counters`; money is Int64 cents (see money.ts); times are UTC. */
import type { Cents } from "../money.js";

export type Role = "owner" | "cashier" | "rental_clerk" | "storekeeper";
export const ROLES: readonly Role[] = ["owner", "cashier", "rental_clerk", "storekeeper"];
export type Department = "sales" | "rental";

/** Hidden from lists and pickers. Older invoices still show it, and it can be restored. */
export interface Archived {
  at: Date;
  by_id: number;
  /** Archiving also makes an item or account inactive; this is what it goes back to. */
  was_active: boolean;
}

export interface User {
  _id: number;
  username: string;
  /** Lower case, and unique. */
  username_key: string;
  full_name: string;
  password_hash: string;
  role: Role;
  active: boolean;
  archived?: Archived | null;
  created_at: Date;
}

/** One signed-in browser. The cookie holds the token; only its hash is kept here. */
export interface UserSession {
  token_hash: string;
  user_id: number;
  /** Changes with the password, so a session made with an old one is worthless. */
  password_mark: string;
  created_at: Date;
  last_seen_at: Date;
}

export interface LoginAttempt {
  username: string;
  client: string;
  created_at: Date;
}

export interface CustomerFields {
  title: string | null;
  name: string | null;
  id_number: string | null;
  address: string | null;
  phone: string | null;
  whatsapp: string | null;
  company_name: string | null;
  company_address: string | null;
  site_address: string | null;
  notes: string | null;
}
export interface Customer extends CustomerFields {
  _id: number;
  public_id: string;
  archived?: Archived | null;
  created_at: Date;
}

export interface Item {
  _id: number;
  public_id: string;
  sku: string;
  /** Lower case, and unique. */
  sku_key: string;
  name: string;
  description: string | null;
  sale_price: Cents;
  rent_daily_rate: Cents;
  rent_weekly_rate: Cents | null;
  rent_monthly_rate: Cents | null;
  deposit_amount: Cents;
  stock_on_hand: number;
  /** Goods for sale are listed as running low at this many or fewer. At 0, only once none are left. */
  low_stock_level: number;
  can_sell: boolean;
  can_rent: boolean;
  active: boolean;
  archived?: Archived | null;
  created_at: Date;
}

export type StockReason =
  | "opening_stock" | "sale" | "sale_void" | "rent_out" | "rent_return" | "rent_return_void" | "adjustment" | "damage" | "damage_void" | "archived" | "restored";

export interface StockMovement {
  _id: number;
  item_id: number;
  quantity_delta: number;
  reason: StockReason;
  department: Department;
  ref_type: string | null;
  ref_id: number | null;
  note: string | null;
  created_by_id: number;
  created_at: Date;
}

export interface SaleItem {
  id: number;
  item_id: number;
  quantity: number;
  unit_price: Cents;
  line_total: Cents;
}
export interface Sale {
  _id: number;
  public_id: string;
  invoice_no: string;
  customer_id: number | null;
  status: "completed" | "cancelled";
  subtotal: Cents;
  discount: Cents;
  total: Cents;
  /** Kept in step with the payments by every change to them, so lists need not read payments. */
  paid: Cents;
  balance: Cents;
  payment_method: string;
  note: string | null;
  items: SaleItem[];
  paid_at: Date | null;
  created_by_id: number;
  created_at: Date;
}

export type RentalStatus = "active" | "partially_returned" | "returned_unpaid" | "paid";
export type Condition = "ok" | "damaged" | "lost";

export interface RentalItem {
  id: number;
  item_id: number;
  quantity: number;
  /** The rates on the day the tool went out. Later price changes do not touch them. */
  daily_rate: Cents;
  weekly_rate: Cents | null;
  monthly_rate: Cents | null;
}
export interface RentalSaleLine {
  id: number;
  item_id: number;
  quantity: number;
  unit_price: Cents;
  line_total: Cents;
  created_by_id: number;
  created_at: Date;
  voided: boolean;
  void_reason: string | null;
}
export interface RentalReturnLine {
  id: number;
  rental_item_id: number;
  quantity: number;
  condition: Condition;
  days_charged: number;
  charge: Cents;
  damage_charge: Cents;
}
export interface RentalReturn {
  id: number;
  returned_at: Date;
  returned_by: string | null;
  note: string | null;
  lines: RentalReturnLine[];
  created_by_id: number;
  created_at: Date;
  voided: boolean;
  void_reason: string | null;
}
export interface Rental {
  _id: number;
  public_id: string;
  invoice_no: string;
  customer_id: number;
  rented_out_at: Date;
  due_at: Date | null;
  note: string | null;
  site_address: string | null;
  /** Who came for the tools, when it was not the customer in person. */
  taken_by: string | null;
  suggested_deposit: Cents;
  items: RentalItem[];
  sale_lines: RentalSaleLine[];
  returns: RentalReturn[];
  // Worked out by syncRental() on every change to the rental or its payments, so lists need not read payments.
  status: RentalStatus;
  items_out: number;
  billed: Cents;
  paid: Cents;
  balance: Cents;
  returned_at: Date | null;
  paid_at: Date | null;
  created_by_id: number;
  created_at: Date;
}

/** `refund` is credit handed back to the customer; it and `deposit_refund` have a negative amount. */
export type PaymentKind = "payment" | "deposit_held" | "deposit_refund" | "refund";
/** What counts towards the bill and as income. */
export const BILL_KINDS: readonly PaymentKind[] = ["payment", "refund"];

export interface Payment {
  _id: number;
  rental_id: number | null;
  sale_id: number | null;
  amount: Cents;
  method: string;
  department: Department;
  kind: PaymentKind;
  /** Taken at the counter as part of making the sale. */
  with_sale: boolean;
  paid_by: string | null;
  reference: string | null;
  note: string | null;
  paid_at: Date;
  /** The deposit this money came from. */
  source_payment_id: number | null;
  /** Parts of one payment share the id of the first, and are voided together. */
  group_id: number | null;
  created_by_id: number;
  created_at: Date;
  voided: boolean;
  void_reason: string | null;
}

/** A sale or rental taken out of the books with its payments, as a whole. */
export interface ArchivedInvoice {
  _id: number;
  kind: "sales" | "rentals";
  record: Sale | Rental;
  payments: Payment[];
  archived_by_id: number;
  archived_at: Date;
}

export interface AuditLog {
  _id: number;
  action: string;
  entity_type: string;
  entity_id: number | null;
  reason: string;
  details: string | null;
  created_by_id: number;
  created_at: Date;
}

/** One document, with id 1, once the owner has saved it. */
export interface ShopDetails {
  _id: number;
  name: string;
  address: string | null;
  phone: string | null;
  /** A small PNG or JPEG as a data: address. */
  logo?: string | null;
  invoice_design?: InvoiceDesign | null;
}
/** The owner's own look for invoices: an HTML file with placeholders, filled in by frontend/src/features/print. */
export interface InvoiceDesign {
  name: string;
  html: string;
  /** When off, the standard design is used and this one is only kept. */
  active: boolean;
  uploaded_at: Date;
}

/** Where one PC saves its backups. Left out of the backups themselves, as it means nothing on another PC. */
export interface BackupFolder {
  _id: number;
  client: string;
  pc: string;
  path: string;
  chosen_at: Date;
}
export interface BackupRun {
  _id: number;
  trigger: "nightly" | "manual";
  status: "running" | "done" | "failed";
  /** The PC making it, by its id and by its name. */
  client: string;
  pc: string;
  folder: string;
  file_name: string;
  created_at: Date;
  finished_at: Date | null;
  size_bytes: number | null;
  error: string | null;
  /** When it was deleted to make room for newer ones. */
  removed_at: Date | null;
}

/** One document, "main". Every change to shop data starts by writing to it, so changes happen one at a time. */
export interface Counters {
  _id: string;
  revision: number;
  /** The layout of the data. An app older than the data must not write to it. */
  data_version: number;
  ids: Record<string, number>;
  /** The last number used, by "S-2026" or "R-2026". */
  invoices: Record<string, number>;
}

/** Collections whose documents have an id from `counters` and are changed through a Tx. */
export interface Records {
  users: User;
  customers: Customer;
  items: Item;
  stock_movements: StockMovement;
  sales: Sale;
  rentals: Rental;
  payments: Payment;
  archived_invoices: ArchivedInvoice;
  audit_logs: AuditLog;
  shop_details: ShopDetails;
  backup_folders: BackupFolder;
  backup_runs: BackupRun;
}
export type RecordName = keyof Records;
export const RECORD_NAMES: readonly RecordName[] = [
  "users", "customers", "items", "stock_movements", "sales", "rentals", "payments", "archived_invoices", "audit_logs", "shop_details", "backup_folders", "backup_runs",
];
