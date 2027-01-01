import type { Store } from "../db/store.js";
import type { InvoiceDesign, ShopDetails } from "../db/types.js";
import { RuleError } from "../errors.js";
import { audit } from "./audit.js";

const ONLY = 1;
export interface Shop {
  name: string;
  address: string | null;
  phone: string | null;
}

/** The saved details, or the ones from the settings file until the owner has saved any. */
export async function getShop(store: Store): Promise<Shop> {
  const row = await store.col("shop_details").findOne({ _id: ONLY }, { projection: { name: 1, address: 1, phone: 1 } });
  if (row) return { name: row.name, address: row.address, phone: row.phone };
  const { shopName, shopAddress, shopPhone } = store.config;
  return { name: shopName || "ToolLedger", address: shopAddress || null, phone: shopPhone || null };
}

export async function updateShop(store: Store, after: Shop, by: number): Promise<Shop> {
  const before = await getShop(store);
  return store.write(async (tx) => {
    const row = await tx.get("shop_details", ONLY);
    if (row) tx.save("shop_details", Object.assign(row, after));
    else tx.add("shop_details", after, ONLY);
    audit(tx, { action: "update_shop", type: "shop", id: ONLY, reason: "Shop details updated", details: `${JSON.stringify(before)} -> ${JSON.stringify(after)}`, by });
    return after;
  });
}

// ---- the logo and the owner's own invoice design -------------------------------------------------------------------

/** In characters. Together with the JSON around them, each fits in one request (see bodyLimit in app.ts). */
export const MAX_LOGO = 400_000;
export const MAX_DESIGN = 300 * 1024;

export const isPicture = (text: string) => /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(text);

export interface Branding {
  logo: string | null;
  design: InvoiceDesign | null;
}
const branding = (row: Pick<ShopDetails, "logo" | "invoice_design"> | null): Branding => ({ logo: row?.logo ?? null, design: row?.invoice_design ?? null });

export async function getBranding(store: Store): Promise<Branding> {
  return branding(await store.col("shop_details").findOne({ _id: ONLY }, { projection: { logo: 1, invoice_design: 1 } }));
}

/** `change` returns what the audit log says: never the picture or the HTML, which are large. */
async function changeBranding(store: Store, by: number, action: string, change: (row: ShopDetails, now: Date) => { reason: string; details?: string }): Promise<Branding> {
  const shop = await getShop(store); // For a shop whose details still come from the settings file.
  return store.write(async (tx) => {
    const row = (await tx.get("shop_details", ONLY)) ?? tx.add("shop_details", shop, ONLY);
    const entry = change(row, tx.now);
    tx.save("shop_details", row);
    audit(tx, { action, type: "shop", id: ONLY, ...entry, by });
    return branding(row);
  });
}

export const saveLogo = (store: Store, logo: string | null, by: number) =>
  changeBranding(store, by, "update_logo", (row) => {
    row.logo = logo;
    return logo ? { reason: "Logo changed", details: `${logo.length} characters` } : { reason: "Logo removed" };
  });

/** Keeps the design in place of the one before, and starts using it. */
export const saveDesign = (store: Store, { name, html }: { name: string; html: string }, by: number) =>
  changeBranding(store, by, "update_invoice_design", (row, now) => {
    row.invoice_design = { name, html, active: true, uploaded_at: now };
    return { reason: "Invoice design uploaded", details: `${name}, ${html.length} characters` };
  });

export const setDesignActive = (store: Store, active: boolean, by: number) =>
  changeBranding(store, by, "update_invoice_design", (row) => {
    if (!row.invoice_design) throw new RuleError("There is no uploaded design. Upload one first.");
    row.invoice_design.active = active;
    return { reason: active ? "Uploaded invoice design turned on" : "Standard invoice design turned on", details: row.invoice_design.name };
  });

export const removeDesign = (store: Store, by: number) =>
  changeBranding(store, by, "update_invoice_design", (row) => {
    const name = row.invoice_design?.name;
    row.invoice_design = null;
    return { reason: "Invoice design removed", ...(name ? { details: name } : {}) };
  });
