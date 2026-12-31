/** Eight weeks of made-up shop activity for an empty development database.
 *
 * Everything goes through the app's own services, with their clock moved into the past, so stock, balances, deposits
 * and invoice numbers are what the app itself would have produced.
 */
import type { Store } from "../db/store.js";
import type { Condition, CustomerFields, Role } from "../db/types.js";
import { RuleError } from "../errors.js";
import { type Cents, cents } from "../money.js";
import { createCustomer } from "../services/customers.js";
import { adjustStock, createItem, type ItemFields, updateItem } from "../services/inventory.js";
import { createRental, recordActivity, voidPayment } from "../services/rentals.js";
import { createSale, recordSalePayment } from "../services/sales.js";
import { createUser } from "../services/users.js";
import { DAY, MINUTE, shopHour } from "../time.js";
import { ensureAdmin } from "./dev-admin.js";

export const DEMO_PASSWORD = "demo-pass-1"; // Only ever used on a development database.
export const STAFF: [username: string, name: string, role: Role][] = [
  ["demo-cashier", "Dilani Fernando", "cashier"],
  ["demo-rentals", "Kasun Silva", "rental_clerk"],
  ["demo-stock", "Ruwan Jayasuriya", "storekeeper"],
];

// sku, name, sale price, day, week, month, deposit, opening stock (0 as a rate: not for rent; 0 as a price: not for sale)
const ITEMS: [string, string, number, number, number, number, number, number][] = [
  ["RH-01", "Rotary hammer drill", 0, 1500, 8000, 26000, 5000, 6],
  ["AG-01", "Angle grinder 230mm", 0, 900, 5000, 16000, 3000, 8],
  ["CM-01", "Concrete mixer 350L", 0, 4500, 25000, 85000, 20000, 3],
  ["PC-01", "Plate compactor", 0, 5000, 28000, 95000, 25000, 2],
  ["GN-01", "Generator 5kVA", 0, 6000, 34000, 115000, 30000, 2],
  ["BR-01", "Demolition breaker", 0, 3500, 19000, 65000, 15000, 3],
  ["SC-01", "Scaffolding set", 0, 350, 1900, 6000, 2000, 40],
  ["WP-01", "Water pump 2in", 48500, 1800, 9500, 32000, 8000, 4],
  ["LD-01", "Extension ladder 6m", 32500, 700, 3800, 12000, 3000, 5],
  ["CD-09", "Cutting disc 230mm", 650, 0, 0, 0, 0, 220],
  ["DB-12", "SDS drill bit 12mm", 890, 0, 0, 0, 0, 160],
  ["CB-50", "Cement 50kg", 2350, 0, 0, 0, 0, 420],
  ["NL-03", "Wire nails 3in (1kg)", 620, 0, 0, 0, 0, 260],
  ["PT-04", "Emulsion paint white 4L", 5900, 0, 0, 0, 0, 70],
  ["GL-01", "Work gloves (pair)", 480, 0, 0, 0, 0, 150],
  ["SG-01", "Safety goggles", 950, 0, 0, 0, 0, 60],
  ["PV-20", "PVC pipe 1/2in (4m)", 780, 0, 0, 0, 0, 190],
  ["TP-05", "Measuring tape 5m", 1250, 0, 0, 0, 0, 40],
];

// The numbers use an unassigned range, so the Call and WhatsApp buttons cannot reach a real person.
const CUSTOMERS: Record<string, Partial<CustomerFields>> = {
  nimal: { title: "Mr.", name: "Nimal Perera", phone: "0700000001", whatsapp: "0700000001", site_address: "Site 4, Galle Road, Dehiwala" },
  chathura: { title: "Eng.", name: "Chathura Bandara", phone: "0700000002", company_name: "Bandara Constructions", company_address: "18 Kandy Road, Kadawatha", site_address: "Lot 7, Ragama" },
  fathima: { title: "Mrs.", name: "Fathima Rizwan", phone: "0700000003", whatsapp: "0700000003", address: "42 Hill Street, Kandy" },
  lanka: { company_name: "Lanka Builders (Pvt) Ltd", phone: "0700000004", whatsapp: "0700000004", company_address: "5 Station Road, Nugegoda", site_address: "Block C, Malabe", notes: "Pays at the end of the month." },
  suresh: { title: "Mr.", name: "Suresh Kumar", phone: "0700000005", id_number: "DEMO-ID-005", address: "9 Main Street, Negombo" },
  ishara: { title: "Ms.", name: "Ishara Wijesinghe", phone: "0700000006", site_address: "House plan 12, Panadura" },
  green: { company_name: "Green Leaf Landscaping", name: "Tharindu Alwis", phone: "0700000007", whatsapp: "0700000007" },
  roshan: { title: "Mr.", name: "Roshan de Mel", phone: "0700000008", notes: "Ask for the ID card before renting." },
  priya: { title: "Dr.", name: "Priya Selvarajah", phone: "0700000009", address: "77 Lake Drive, Batticaloa" },
  phone: { phone: "0700000010" },
};

type Goods = Record<string, number>;
type Visit = [daysAgo: number, back: Record<string, [number, Condition, number | null]>, payment: number | "full"];

// customer, items, taken (days ago), due (days after taking, or null), deposit, goods, then the visits:
// [days ago, { sku: [quantity, condition, damage charge] }, payment]. "full" pays the whole bill, 0 uses the deposit only.
const RENTALS: [string, Goods, number, number | null, number, Goods, Visit[]][] = [
  ["nimal", { "RH-01": 1 }, 52, 3, 5000, { "DB-12": 2 }, [[49, { "RH-01": [1, "ok", 0] }, "full"]]],
  ["lanka", { "SC-01": 12, "CM-01": 1 }, 48, 14, 40000, {}, [[35, { "SC-01": [12, "ok", 0], "CM-01": [1, "ok", 0] }, 0]]],
  ["suresh", { "AG-01": 1 }, 40, 2, 3000, { "CD-09": 3 }, [[38, { "AG-01": [1, "damaged", 1800] }, "full"]]],
  ["green", { "PC-01": 1 }, 33, 2, 25000, {}, [[31, { "PC-01": [1, "ok", 0] }, 0]]],
  ["ishara", { "LD-01": 1 }, 27, 7, 3000, {}, [[20, { "LD-01": [1, "lost", null] }, 20000]]],
  ["priya", { "WP-01": 1 }, 18, 4, 8000, {}, [[14, { "WP-01": [1, "ok", 0] }, "full"]]],
  // Returned but not paid in full.
  ["roshan", { "BR-01": 1 }, 12, 3, 0, { "GL-01": 2 }, [[9, { "BR-01": [1, "ok", 0] }, 4000]]],
  ["fathima", { "AG-01": 2 }, 8, 3, 3000, {}, [[5, { "AG-01": [2, "ok", 0] }, 0]]],
  // Overdue.
  ["chathura", { "GN-01": 1, "BR-01": 1 }, 20, 9, 30000, {}, []],
  ["suresh", { "RH-01": 2 }, 10, 6, 10000, { "DB-12": 4 }, []],
  ["nimal", { "LD-01": 1 }, 4, 3, 0, {}, []],
  // Partly returned.
  ["lanka", { "SC-01": 20 }, 15, 30, 25000, {}, [[6, { "SC-01": [8, "ok", 0] }, 0]]],
  // Out and on time.
  ["green", { "CM-01": 1 }, 2, 7, 20000, { "CB-50": 5 }, []],
  ["ishara", { "WP-01": 1, "RH-01": 1 }, 1, 5, 13000, {}, []],
  ["phone", { "AG-01": 1 }, 1, null, 3000, {}, []],
];

// customer, items, days ago, discount, payments as [days ago, percent of what is owed]
const CREDIT_SALES: [string, Goods, number, number, [number, number][]][] = [
  ["lanka", { "CB-50": 60, "NL-03": 5 }, 41, 1500, [[30, 50], [12, 100]]],
  ["chathura", { "CB-50": 40, "PV-20": 15 }, 25, 0, [[10, 40]]],
  ["lanka", { "PT-04": 8, "TP-05": 2 }, 13, 500, []],
  ["green", { "GL-01": 10, "PV-20": 12 }, 3, 0, [[1, 50]]],
];

/** The same numbers every time, from 0 up to 1. */
function randomFrom(state: number) {
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Refuses a database with records in it, so mock data never mixes with real ones. */
async function check(store: Store) {
  for (const name of ["customers", "items", "sales", "rentals"] as const)
    if (await store.col(name).findOne()) throw new RuleError("The database already has records, so nothing was added.");
  if (await store.col("users").findOne({ username_key: { $in: STAFF.map(([username]) => username) } })) throw new RuleError("The demo staff accounts already exist, so nothing was added.");
}

export async function seed(store: Store) {
  await check(store);
  const realNow = new Date();
  const random = randomFrom(7);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)] as T;
  const upTo = (most: number) => 1 + Math.floor(random() * most);
  const some = <T>(list: readonly T[], count: number) => {
    const left = [...list];
    return Array.from({ length: count }, () => left.splice(Math.floor(random() * left.length), 1)[0] as T);
  };
  const moment = (daysAgo: number, hour: number, minute = 0) => {
    const at = shopHour(new Date(realNow.getTime() - daysAgo * DAY), hour).getTime() + minute * MINUTE;
    return new Date(Math.min(at, realNow.getTime() - 5 * MINUTE));
  };

  const owner = await ensureAdmin(store);
  let clock = moment(60, 8);
  const { now } = store;
  store.now = () => clock;
  try {
    const staff = {} as Record<Role, number>;
    for (const [username, fullName, role] of STAFF) staff[role] = (await createUser(store, { username, fullName, role, password: DEMO_PASSWORD, by: owner._id }))._id;
    const { cashier, rental_clerk: clerk, storekeeper: keeper } = staff;

    const items: Record<string, number> = {};
    const add = async (fields: Partial<ItemFields> & { sku: string; name: string; stock_on_hand: number }) =>
      (
        await createItem(store, {
          description: null, sale_price: 0n, rent_daily_rate: 0n, rent_weekly_rate: null, rent_monthly_rate: null, deposit_amount: 0n, low_stock_level: null, can_sell: true, can_rent: false, by: keeper, ...fields,
        })
      ).item;
    for (const [sku, name, price, day, week, month, deposit, stock] of ITEMS) {
      const rates = { rent_daily_rate: cents(day), rent_weekly_rate: week ? cents(week) : null, rent_monthly_rate: month ? cents(month) : null };
      items[sku] = (await add({ sku, name, sale_price: cents(price), ...rates, deposit_amount: cents(deposit), stock_on_hand: stock, can_sell: price > 0, can_rent: day > 0 }))._id;
    }
    const nothing: CustomerFields = { title: null, name: null, id_number: null, address: null, phone: null, whatsapp: null, company_name: null, company_address: null, site_address: null, notes: null };
    const people: Record<string, number> = {};
    for (const [key, fields] of Object.entries(CUSTOMERS)) people[key] = (await createCustomer(store, { ...nothing, ...fields })).customer._id;
    const itemId = (sku: string) => items[sku] as number;
    const person = (key: string) => people[key] as number;
    const lines = (goods: Goods) => Object.entries(goods).map(([sku, quantity]) => ({ itemId: itemId(sku), quantity }));

    // Every step is queued with its time and run in order, so stock and invoice numbers move as they would in the shop.
    const steps: { when: Date; run: () => Promise<unknown> }[] = [];
    const at = (when: Date, run: () => Promise<unknown>) => void steps.push({ when, run });

    for (const [customer, tools, taken, due, deposit, goods, visits] of RENTALS) {
      const start = moment(taken, 9, Math.floor(random() * 60));
      let id = 0;
      at(start, async () => {
        const rental = await createRental(store, {
          customerId: person(customer), items: lines(tools), rentedOutAt: start, dueAt: due ? new Date(start.getTime() + due * DAY) : null, by: clerk,
          siteAddress: CUSTOMERS[customer]?.site_address, deposit: deposit ? { amount: cents(deposit), method: "cash" } : null, saleLines: lines(goods),
        });
        id = rental._id;
      });
      for (const [daysAgo, back, payment] of visits) {
        const method = pick(["cash", "card"]);
        // Earlier in the day than it went out, so three days later counts as three days.
        at(moment(daysAgo, 8, 30), async () => {
          const rental = (await store.byId("rentals", [id])).get(id);
          const lineOf = (sku: string) => rental?.items.find((line) => line.item_id === itemId(sku))?.id ?? 0;
          await recordActivity(store, id, {
            lines: Object.entries(back).map(([sku, [quantity, condition, damage]]) => ({ rentalItemId: lineOf(sku), quantity, condition, damageCharge: damage === null ? null : cents(damage) })),
            at: clock, amount: payment === "full" ? null : cents(payment), method, by: clerk,
          });
        });
      }
    }

    for (const [customer, goods, daysAgo, discount, payments] of CREDIT_SALES) {
      let id = 0;
      at(moment(daysAgo, 11), async () => {
        id = (await createSale(store, { customerId: person(customer), items: lines(goods), method: "credit", discount: cents(discount), by: cashier }))._id;
      });
      for (const [paidAgo, percent] of payments)
        at(moment(paidAgo, 15), async () => {
          const balance: Cents = (await store.byId("sales", [id])).get(id)?.balance ?? 0n;
          await recordSalePayment(store, id, { amount: (balance * BigInt(percent)) / 100n, method: "bank", by: cashier });
        });
    }

    // Counter sales on most days.
    const basket: Goods = { "CD-09": 5, "DB-12": 3, "CB-50": 6, "NL-03": 4, "PT-04": 2, "GL-01": 3, "SG-01": 2, "PV-20": 5, "TP-05": 1 };
    for (let daysAgo = 55; daysAgo >= 0; daysAgo--)
      for (const hour of some([9, 10, 12, 14, 16, 17], daysAgo > 2 ? pick([0, 1, 1, 2]) : 2)) {
        const goods = Object.fromEntries(some(Object.keys(basket), upTo(3)).map((sku) => [sku, upTo(basket[sku] ?? 1)]));
        const customerId = random() < 0.3 ? person(pick(Object.keys(CUSTOMERS))) : null;
        const method = pick(["cash", "cash", "cash", "card", "bank"]);
        at(moment(daysAgo, hour, Math.floor(random() * 60)), () => createSale(store, { customerId, items: lines(goods), method, by: cashier }));
      }

    const adjust = (sku: string, delta: number, note: string) => adjustStock(store, { itemId: itemId(sku), delta, department: "sales", by: keeper, note });
    at(moment(22, 10), () => adjust("CB-50", 150, "Delivery from supplier"));
    at(moment(7, 10), () => adjust("SG-01", -2, "Broken on the shelf"));
    at(moment(6, 13), async () => {
      const sale = await createSale(store, { customerId: person("fathima"), items: lines({ "PT-04": 1 }), method: "card", by: cashier });
      const payment = await store.col("payments").findOne({ sale_id: sale._id });
      await voidPayment(store, payment?._id ?? 0, { reason: "Card was declined", user: owner });
    });

    for (const { when, run } of steps.sort((a, b) => a.when.getTime() - b.when.getTime())) {
      clock = when;
      await run();
    }

    // One item that is used up and one that is no longer kept.
    clock = realNow;
    const left = (await store.byId("items", [itemId("SG-01")])).get(itemId("SG-01"))?.stock_on_hand;
    if (left) await adjust("SG-01", -left, "Stock count: none left");
    const old = await add({ sku: "OLD-1", name: "Hand saw (discontinued)", sale_price: cents(1100), stock_on_hand: 2 });
    const { sku, name, description, sale_price, rent_daily_rate, rent_weekly_rate, rent_monthly_rate, deposit_amount, low_stock_level, can_sell, can_rent } = old;
    await updateItem(store, old._id, {
      sku, name, description, sale_price, rent_daily_rate, rent_weekly_rate, rent_monthly_rate, deposit_amount, low_stock_level, can_sell, can_rent, active: false,
    });
  } finally {
    store.now = now;
  }
}
