import type { Store } from "../db/store.js";
import { audit } from "./audit.js";

const ONLY = 1;
export interface Shop {
  name: string;
  address: string | null;
  phone: string | null;
}

/** The saved details, or the ones from the settings file until the owner has saved any. */
export async function getShop(store: Store): Promise<Shop> {
  const row = await store.col("shop_details").findOne({ _id: ONLY });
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
