/** `make seed` */
import { ADMIN } from "./dev-admin.js";
import { DEMO_PASSWORD, seed, STAFF } from "./mock-data.js";
import { command } from "./open.js";

await command(
  async (store) => {
    console.log("Writing eight weeks of shop activity. Over the internet this takes a few minutes.");
    await seed(store);
    const count = (name: "items" | "customers" | "sales" | "rentals") => store.col(name).countDocuments();
    console.log(`Added ${await count("items")} items, ${await count("customers")} customers, ${await count("sales")} sales and ${await count("rentals")} rentals.`);
    console.log(`Admin: ${ADMIN.username} (password: ${ADMIN.password})`);
    console.log(`Demo staff: ${STAFF.map(([username]) => username).join(", ")} (password: ${DEMO_PASSWORD})`);
  },
  { devOnly: true },
);
