import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";

// One shop's day, in order, on an empty database: each test builds on the records of the ones before it.
test.describe.configure({ mode: "serial" });

const PASSWORD = "test-pass-123";
const SHOTS = process.env.SHOTS;
let page: Page;
const problems: string[] = [];
/** Addresses of the records made along the way: their ids are random. */
const made = { sale: "", rental: "", customer: "", item: "" };
const address = () => new URL(page.url()).pathname;

async function newPage(browser: Browser): Promise<Page> {
  const next = await (await browser.newContext()).newPage();
  next.on("pageerror", (error) => problems.push(`${next.url()}: ${error.message}`));
  next.on("console", (message) => {
    if (message.type() === "error" && !/status of 4\d\d/.test(message.text())) problems.push(`${next.url()}: ${message.text()}`);
  });
  return next;
}

async function signIn(on: Page, username: string) {
  await on.goto("/sign-in");
  await on.getByLabel("Username").fill(username);
  await on.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await on.getByRole("button", { name: "Sign in" }).click();
  await expect(on.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
}

async function choose(picker: Locator, option: RegExp) {
  await picker.click();
  await page.getByRole("option", { name: option }).click();
}

const dialog = () => page.getByRole("dialog");
/** The figure next to a label in one of the page's lists of amounts. */
const figure = (section: string, label: string) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: section, exact: true }) }).locator("dl > div").filter({ hasText: label }).locator("dd");

test.beforeAll(async ({ browser }) => {
  page = await newPage(browser);
});
test.afterAll(() => {
  expect(problems).toEqual([]);
});

test("the first visit sets up the owner", async () => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Set up ToolLedger" })).toBeVisible();
  await page.getByLabel("Your name").fill("Olive Owner");
  await page.getByLabel("Username").fill("olive");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create owner account" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
});

test("the owner adds staff", async () => {
  await page.goto("/staff");
  for (const [name, username, role] of [
    ["Cass Till", "cass", "cashier"],
    ["Reza Yard", "reza", "rental_clerk"],
    ["Sam Store", "sam", "storekeeper"],
  ] as const) {
    await page.getByRole("button", { name: "Add staff" }).click();
    await dialog().getByLabel("Full name").fill(name);
    await dialog().getByLabel("Role").selectOption(role);
    await dialog().getByLabel("Username").fill(username);
    await dialog().getByLabel("First password").fill(PASSWORD);
    await dialog().getByRole("button", { name: "Add staff" }).click();
    await expect(dialog()).toBeHidden();
    await expect(page.getByRole("cell", { name: `${name} ${username}` })).toBeVisible();
  }
});

test("items and a customer are added", async () => {
  await page.goto("/inventory");
  const add = async (values: Record<string, string>, off?: string) => {
    await page.getByRole("button", { name: "Add item" }).first().click();
    // Item and stock, then selling, then renting. Each field is filled in on the step that shows it.
    for (const step of [["Name", "SKU", "Opening stock"], ["Sale price"], ["Daily rate", "Weekly rate", "Suggested deposit"]]) {
      if (step[0] !== "Name") await dialog().getByRole("button", { name: "Next" }).click();
      if (step[0] === "Daily rate" && off) await dialog().getByLabel(off).click();
      for (const label of step) if (values[label]) await dialog().getByLabel(label).fill(values[label]);
    }
    await dialog().getByRole("button", { name: "Add item" }).click();
    await expect(dialog()).toBeHidden();
  };
  await add({ Name: "Rotary hammer", SKU: "RH-1", "Sale price": "45000", "Daily rate": "1500", "Weekly rate": "8000", "Suggested deposit": "5000", "Opening stock": "4" });
  await add({ Name: "Cutting disc", SKU: "CD-9", "Sale price": "350.50", "Opening stock": "20" }, "Can be rented");
  await expect(page.getByRole("link", { name: "Cutting disc" })).toBeVisible();

  await page.goto("/customers");
  await page.getByRole("button", { name: "Add customer" }).first().click();
  await dialog().getByRole("button", { name: "Add customer" }).click();
  await expect(dialog().getByText("Enter a name, a company name or a phone number.")).toBeVisible();
  await dialog().getByLabel("Name", { exact: true }).fill("Nimal Perera");
  await dialog().getByLabel("Phone", { exact: true }).fill("077 123 4567");
  await dialog().getByRole("button", { name: "Next" }).click();
  await dialog().getByLabel("Company name").fill("");
  await dialog().getByRole("button", { name: "Next" }).click();
  await dialog().getByLabel("Site address").fill("Site 4, Galle Road");
  await dialog().getByRole("button", { name: "Add customer" }).click();
  await expect(page.getByRole("link", { name: /Nimal Perera/ }).first()).toBeVisible();
});

test("a credit sale is made and paid in two parts, one of which is voided", async () => {
  await page.goto("/sales/new");
  await choose(page.getByRole("combobox", { name: /^Item 1/ }), /Cutting disc/);
  await page.getByLabel("Item 1: quantity").fill("21");
  await expect(page.getByText("Only 20 in stock.")).toBeVisible();
  await page.getByLabel("Item 1: quantity").fill("4");
  await page.getByLabel("Discount").fill("2");
  await page.getByLabel("Payment", { exact: true }).selectOption("credit");
  await page.getByRole("button", { name: "Save sale" }).click();
  await expect(page.getByText("Choose a customer for a credit sale.")).toBeVisible();
  await choose(page.getByLabel("Customer", { exact: true }), /Nimal Perera/);
  await page.getByRole("button", { name: "Save sale" }).click();
  await expect(page).toHaveURL(/\/sales\/[A-Za-z0-9]{16}$/);
  made.sale = address();
  await expect(figure("Totals", "Owed")).toHaveText("Rs. 1,400.00");

  const pay = async (amount: string) => {
    await page.getByRole("button", { name: "Take payment" }).click();
    await dialog().getByLabel("Amount").fill(amount);
    await dialog().getByRole("button", { name: "Take payment" }).click();
  };
  await pay("1400.01");
  await expect(dialog().getByText("Enter Rs. 1,400.00 or less.")).toBeVisible();
  await dialog().getByLabel("Amount").fill("400");
  await dialog().getByRole("button", { name: "Take payment" }).click();
  await expect(figure("Totals", "Owed")).toHaveText("Rs. 1,000.00");
  await pay("1000");
  await expect(figure("Totals", "Owed")).toHaveText("Rs. 0.00");
  await expect(page.getByRole("button", { name: "Take payment" })).toBeHidden();

  await page.getByRole("button", { name: "Void payment of Rs. 400.00" }).click();
  await dialog().getByRole("button", { name: "Void payment" }).click();
  await expect(dialog().getByText("Enter a reason.")).toBeVisible();
  await dialog().getByLabel("Reason").fill("Typed twice");
  await dialog().getByRole("button", { name: "Void payment" }).click();
  await expect(figure("Totals", "Owed")).toHaveText("Rs. 400.00");
});

test("a rental goes out with goods and a deposit", async () => {
  const next = () => page.getByRole("button", { name: "Next", exact: true }).click();
  await page.goto("/rentals/new");
  await next();
  await expect(page.getByText("Choose a customer.")).toBeVisible();
  await choose(page.getByLabel("Customer", { exact: true }), /Nimal Perera/);
  await expect(page.getByLabel("Site address")).toHaveValue("Site 4, Galle Road");
  await page.getByLabel("Goes out").fill("2026-01-05T09:00");
  await page.getByLabel("Due back").fill("2026-01-04T09:00");
  await next();
  await expect(page.getByText("This must be after the tools go out.")).toBeVisible();
  await page.getByLabel("Due back").fill("2026-01-08T09:00");
  await next();
  await choose(page.getByRole("combobox", { name: /^Tool 1/ }), /Rotary hammer/);
  await page.getByLabel("Tool 1: quantity").fill("2");
  await next();
  await page.getByRole("button", { name: "Add item" }).click();
  await choose(page.getByRole("combobox", { name: /^Item 1/ }), /Cutting disc/);
  await page.getByLabel("Item 1: unit price").fill("300");
  await page.getByRole("button", { name: "Use the suggested Rs. 10,000.00" }).click();
  await expect(figure("Summary", "Rent per day")).toHaveText("Rs. 3,000.00");
  await next();
  await page.getByRole("button", { name: "Start rental" }).click();
  await expect(page).toHaveURL(/\/rentals\/[A-Za-z0-9]{16}$/);
  made.rental = address();
  await expect(page.getByText("8 Jan 2026, 09:00", { exact: true })).toBeVisible();
  await expect(page.getByText("5 Jan 2026, 09:00").first()).toBeVisible();
  await expect(figure("Bill", "Owed")).toHaveText("Rs. 300.00");
  await expect(page.getByText("Still held")).toBeVisible();
});

test("the dashboard shows it as overdue", async () => {
  await page.goto("/");
  const overdue = page.locator("section").filter({ has: page.getByRole("heading", { name: "Overdue" }) });
  await expect(overdue.getByRole("link", { name: "Nimal Perera", exact: true })).toBeVisible();
  // Paid 1,000 of the credit sale; the deposit is not income.
  await expect(page.locator("dl > div").filter({ hasText: "Received today" }).locator("dd").first()).toContainText("Rs. 1,000.00");
});

test("one tool comes back, then the rest is returned and paid", async () => {
  await page.goto("/rentals?status=overdue");
  await page.getByRole("table").getByRole("link").first().click();
  await expect(page).toHaveURL(/\/rentals\/[A-Za-z0-9]{16}$/);
  made.rental = address();
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Return without payment" }).click();
  await dialog().getByLabel("Quantity").fill("3");
  await dialog().getByRole("button", { name: "Save return" }).click();
  await expect(dialog().getByText("Only 2 out.")).toBeVisible();
  await dialog().getByLabel("Quantity").fill("1");
  await dialog().getByLabel("Condition").selectOption("damaged");
  await dialog().getByLabel("Charge").fill("250");
  await dialog().getByLabel("Came back").fill("2026-01-07T09:00");
  await dialog().getByRole("button", { name: "Save return" }).click();
  await expect(dialog()).toBeHidden();
  // 2 days at 1,500, 250 damage and 300 of goods, all covered by the 10,000 deposit.
  await expect(figure("Bill", "Billed")).toHaveText("Rs. 3,550.00");
  await expect(figure("Bill", "Owed")).toHaveText("Rs. 0.00");

  await page.getByRole("button", { name: "Return and pay" }).click();
  await dialog().getByLabel("Came back").fill("2026-01-08T09:00");
  await dialog().getByRole("button", { name: "Next" }).click();
  await expect(dialog().getByLabel("Pay the full balance")).toBeVisible();
  await dialog().getByRole("button", { name: "Next" }).click();
  await dialog().getByRole("button", { name: "Save return and payment" }).click();
  await expect(dialog()).toBeHidden();
  // The second tool is charged for its full 3 days out, at 1,500 a day.
  await expect(figure("Bill", "Billed")).toHaveText("Rs. 8,050.00");
  await expect(figure("Bill", "Owed")).toHaveText("Rs. 0.00");
  await expect(page.getByText("Deposit given back")).toBeVisible();
});

test("invoices show the shop, the lines and the balance", async () => {
  const href = new URL(page.url()).pathname;
  await page.goto(`${href}/print`);
  await expect(page.getByText("Test Hardware")).toBeVisible();
  await expect(page.getByText("12 Main Street, Colombo")).toBeVisible();
  await expect(page.getByText("Balance due")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await page.goto(`${made.sale}/print`);
  await expect(page.getByText("Cutting disc")).toBeVisible();
});

test("an invoice is sent on WhatsApp, to the phone number when there is no other", async ({ browser }) => {
  const send = (on: Page) => on.getByRole("button", { name: "Send on WhatsApp" });
  await page.goto(`${made.sale}/print`);
  await expect(send(page)).toBeEnabled();
  await page.emulateMedia({ media: "print" });
  await expect(send(page)).toBeHidden();
  await page.emulateMedia({ media: "screen" });

  // Stands in for the desktop app, which makes the PDF and opens the chat.
  const context = await browser.newContext({ storageState: await page.context().storageState() });
  try {
    await context.addInitScript(() => {
      const sent: unknown[] = [];
      Object.assign(window, { sent, toolledger: { sendInvoice: async (invoice: unknown) => (sent.push(invoice) === 1 ? "copied" : "failed") } });
    });
    const app = await context.newPage();
    await app.goto(`${made.sale}/print`);
    await send(app).click();
    await expect(app.getByText("Invoice copied. In the WhatsApp chat, press Ctrl+V, then Send.").first()).toBeVisible();
    // Sending again straight away must not put this message on the invoice.
    await app.emulateMedia({ media: "print" });
    await expect(app.getByText("Invoice copied.").first()).toBeHidden({ timeout: 2_000 });
    await app.emulateMedia({ media: "screen" });
    await expect(app.getByText("Invoice copied.").first()).toBeVisible();
    const [invoice] = await app.evaluate(() => (window as unknown as { sent: { number: string; phone: string; text: string }[] }).sent);
    expect(invoice?.phone).toBe("+94771234567");
    expect(invoice?.text).toBe(`Hello Nimal Perera,\nYour invoice ${invoice?.number} from Test Hardware.\nTotal: Rs. 1,400.00\nPaid: Rs. 1,000.00\nBalance due: Rs. 400.00\nThank you.`);
    await send(app).click();
    await expect(app.getByText(/could not be made into a PDF/).first()).toBeVisible();

    // A walk-in customer has no number to send to.
    await app.route(`**/api/v1${made.sale}`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), customer: null } });
    });
    await app.reload();
    await expect(app.getByText("Walk-in customer")).toBeVisible();
    await expect(send(app)).toBeHidden();
  } finally {
    await context.close();
  }
});

test("stock changes are listed on the item", async () => {
  await page.goto("/inventory");
  await page.getByRole("link", { name: "Cutting disc" }).click();
  await expect(page.getByRole("heading", { name: "Cutting disc", level: 1 })).toBeVisible();
  made.item = address();
  await page.getByRole("button", { name: "Adjust stock" }).click();
  await expect(dialog()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog()).toBeHidden();
  expect(await page.getByRole("row").count()).toBeGreaterThan(2);
});

test("the owner changes the shop details, and invoices show them", async () => {
  await page.goto("/settings");
  await expect(page.getByLabel("Shop name")).toHaveValue("Test Hardware");
  await expect(page.getByRole("button", { name: "Save shop details" })).toBeDisabled();
  await page.getByLabel("Shop name").fill("");
  await page.getByRole("button", { name: "Save shop details" }).click();
  await expect(page.getByText("Enter the shop's name.")).toBeVisible();
  await page.getByLabel("Shop name").fill("Perera Tools");
  await page.getByRole("button", { name: "Save shop details" }).click();
  await expect(page.getByText("Shop details saved.").first()).toBeVisible();
  await page.goto(`${made.sale}/print`);
  await expect(page.getByText("Perera Tools")).toBeVisible();
});

test("the owner uploads a logo and an invoice design made elsewhere", async () => {
  const section = page.getByRole("region", { name: "Invoice design" });
  const upload = (html: string) => page.getByLabel("Invoice design file").setInputFiles({ name: "mine.html", mimeType: "text/html", buffer: Buffer.from(html) });
  const printed = page.locator("main");
  await page.goto("/settings");
  await page.getByLabel("Logo file").setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="teal"/></svg>') });
  await expect(section.getByAltText("Your logo")).toHaveAttribute("src", /^data:image\/png;base64,/);

  const preview = section.getByRole("img", { name: /^(Paid sale|Rental) in/ });
  await expect(preview).toHaveAccessibleName("Paid sale in the standard design");
  await expect(preview.getByText("S-2026-0042").first()).toBeVisible();
  if (SHOTS) await section.screenshot({ path: `${SHOTS}/preview-standard.png` });

  await upload("<p>{{shop}}</p><script>window.hacked = true</script>");
  await expect(section.getByRole("alert")).toContainText("cannot be used yet");
  await expect(section.getByText("Remove <script>.")).toBeVisible();

  // The prompt holds a whole design that works.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await section.getByRole("button", { name: "Copy AI prompt" }).click();
  await expect(page.getByText("Prompt copied. Paste it into the AI.").first()).toBeVisible();
  const prompt = (await page.evaluate(() => navigator.clipboard.readText())).replaceAll("\r\n", "\n");
  const example = prompt.slice(prompt.indexOf("<!DOCTYPE html>\n"), prompt.lastIndexOf("</html>") + 7);
  const design = example.replace("<body>", "<body><div class=\"own\">My own look</div>").replace("<style>", "<style>\n  :root { --ink: rgb(1, 2, 3); } .own { color: var(--ink); } button { display: none !important; }");
  await upload(design);
  await expect(dialog().getByText("My own look")).toBeVisible();
  await expect(dialog().getByText("S-2026-0042")).toBeVisible();
  await dialog().getByRole("button", { name: "Rental", exact: true }).click();
  await expect(dialog().getByText("Tools still out")).toBeVisible();
  await dialog().getByRole("button", { name: "Use this design" }).click();
  await expect(dialog()).toBeHidden();
  await expect(section.getByText("Your design in use")).toBeVisible();
  await expect(preview).toHaveAccessibleName("Paid sale in your design");
  await section.getByRole("button", { name: "Rental", exact: true }).click();
  await expect(preview).toHaveAccessibleName("Rental in your design");
  await expect(preview.getByText("My own look")).toBeVisible();
  await section.getByRole("button", { name: "View larger" }).click();
  await expect(dialog().getByText("My own look")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog()).toBeHidden();

  await page.goto(`${made.sale}/print`);
  await expect(printed.getByText("My own look")).toHaveCSS("color", "rgb(1, 2, 3)");
  for (const text of ["Perera Tools", "Nimal Perera", "Cutting disc", "Rs. 1,400.00", "Rs. 400.00"]) await expect(printed.getByText(text).first()).toBeVisible();
  await expect(printed.locator("img")).toBeVisible();
  // The design's styles stay on the invoice.
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Send on WhatsApp" })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await page.goto(`${made.rental}/print`);
  await expect(printed.getByText("Tools returned")).toBeVisible();
  await expect(printed.getByText("My own look")).toBeVisible();

  // A long invoice runs on over several pages.
  await page.route(`**/api/v1${made.sale}`, async (route) => {
    const response = await route.fetch();
    const sale = await response.json();
    await route.fulfill({ response, json: { ...sale, items: Array.from({ length: 60 }, (_, i) => ({ ...sale.items[0], id: i + 1, name: `Line number ${i + 1}` })) } });
  });
  await page.goto(`${made.sale}/print`);
  await expect(printed.getByText("Line number 60")).toBeAttached();
  await page.emulateMedia({ media: null }); // As the desktop app makes it, and not as an earlier test left it.
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  if (SHOTS) writeFileSync(`${SHOTS}/long-invoice.pdf`, pdf);
  expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(1);
  await page.unroute(`**/api/v1${made.sale}`);

  await page.goto("/settings");
  if (SHOTS) await section.screenshot({ path: `${SHOTS}/invoice-design.png` });
  await section.getByRole("button", { name: "Use the standard design" }).click();
  await expect(section.getByText("Standard design in use")).toBeVisible();
  await page.goto(`${made.sale}/print`);
  await expect(page.getByText("Thank you for your business.")).toBeVisible();
  await expect(page.getByText("My own look")).toHaveCount(0);
  expect(await page.evaluate(() => "hacked" in window)).toBe(false);
});

test("the owner chooses a backup folder, and the first backup is saved there", async ({ browser }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Backups" })).toBeVisible();
  await expect(page.getByText("Open the ToolLedger app on this PC to choose a folder.")).toBeVisible();

  // Stands in for the desktop app, whose own window for picking a folder cannot be used here.
  const usb = mkdtempSync(join(tmpdir(), "toolledger-usb-"));
  const context = await browser.newContext({ storageState: await page.context().storageState() });
  try {
    await context.addInitScript((path) => Object.assign(window, { toolledger: { chooseFolder: async () => path } }), usb);
    const app = await context.newPage();
    await app.goto("/settings");
    await app.getByRole("button", { name: "Choose folder" }).click();
    await expect(app.getByText("Saved", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
    expect(readdirSync(join(usb, "ToolLedger Backups"))).toEqual([expect.stringMatching(/^toolledger-.*\.json\.gz$/)]);

    rmSync(usb, { recursive: true });
    await app.reload();
    await expect(app.getByText("The backup folder is not there right now.")).toBeVisible();
    await expect(app.getByRole("button", { name: "Back up now" })).toBeDisabled();
    await app.getByRole("button", { name: "Turn off" }).click();
    await app.getByRole("alertdialog").getByRole("button", { name: "Turn off" }).click();
    await expect(app.getByRole("button", { name: "Choose folder" })).toBeVisible();
  } finally {
    await context.close();
    rmSync(usb, { recursive: true, force: true });
  }
});

test("each role sees only its own pages", async ({ browser }) => {
  const menus: Record<string, string[]> = {
    cass: ["Dashboard", "Sales", "Customers", "Inventory"],
    reza: ["Dashboard", "Rentals", "Customers", "Inventory"],
    sam: ["Dashboard", "Inventory", "Customers"],
  };
  const all = ["Dashboard", "Rentals", "Sales", "Customers", "Inventory", "Staff", "Archive"];
  for (const [username, expected] of Object.entries(menus)) {
    const staff = await newPage(browser);
    await signIn(staff, username);
    for (const name of all) {
      const link = staff.locator("[data-sidebar=menu]").getByRole("link", { name: new RegExp(`^${name}`) });
      if (expected.includes(name)) await expect(link, `${username} ${name}`).toBeVisible();
      else await expect(link, `${username} ${name}`).toHaveCount(0);
    }
    await staff.goto("/inventory");
    await expect(staff.getByRole("link", { name: "Cutting disc" })).toBeVisible();
    await expect(staff.getByRole("button", { name: /^Archive/ })).toHaveCount(0);
    await staff.goto("/staff");
    await expect(staff.getByText("Not available for your role")).toBeVisible();
    await staff.context().close();
  }
});

test("old numbered addresses are not found", async () => {
  await page.goto("/customers");
  await page.getByRole("link", { name: /Nimal Perera/ }).first().click();
  await expect(page.getByRole("heading", { name: "Nimal Perera", level: 1 })).toBeVisible();
  made.customer = address();
  for (const path of ["/rentals/1", "/sales/1", "/customers/1", "/inventory/1"]) {
    await page.goto(path);
    await expect(page.getByText("This record does not exist, or the address is wrong.")).toBeVisible();
  }
});

test("when the session ends, signing in returns to the same page", async ({ browser }) => {
  const staff = await newPage(browser);
  await signIn(staff, "cass");
  await expect(staff.getByText("Welcome back, ").first()).toBeVisible();
  await staff.goto("/inventory?q=disc");
  await expect(staff.getByRole("link", { name: "Cutting disc" })).toBeVisible();
  await staff.request.post("/api/v1/auth/logout", { headers: { "X-Requested-With": "ToolLedger" } });
  await staff.locator("[data-sidebar=menu]").getByRole("link", { name: /^Sales/ }).click();
  await expect(staff.getByText("Your session has ended. Please sign in again.").first()).toBeVisible();
  await staff.getByLabel("Username").fill("cass");
  await staff.getByLabel("Password", { exact: true }).fill("wrong");
  await staff.getByRole("button", { name: "Sign in" }).click();
  await expect(staff.getByRole("alert").filter({ hasText: "do not match" })).toBeVisible();
  await staff.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await staff.getByRole("button", { name: "Sign in" }).click();
  await expect(staff).toHaveURL(/\/sales$/);
  await staff.context().close();
});

test("records are archived, restored and deleted for good", async () => {
  const popup = () => page.getByRole("alertdialog");
  const shelf = page.locator("section").filter({ has: page.getByRole("heading", { name: "On the shelf" }) }).locator("p").first();
  await page.goto(made.item);
  await expect(shelf).toBeVisible();
  const before = (await shelf.textContent()) ?? "";
  await page.goto("/sales/new");
  await choose(page.getByRole("combobox", { name: /^Item 1/ }), /Cutting disc/);
  await page.getByLabel("Item 1: quantity").fill("3");
  await page.getByRole("button", { name: "Save sale" }).click();
  await expect(page).toHaveURL(/\/sales\/[A-Za-z0-9]{16}$/);
  const sale = address();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^S-/);
  const invoice = (await page.getByRole("heading", { level: 1 }).textContent()) ?? "";
  const archive = page.getByRole("button", { name: "Archive", exact: true });
  await archive.click();
  await expect(popup()).toContainText("The Rs. 1,051.50 paid no longer counts as income.");
  await popup().getByRole("button", { name: "Cancel" }).click();
  await expect(popup()).toBeHidden();
  expect(address()).toBe(sale);
  await archive.click();
  await popup().getByRole("button", { name: "Archive" }).click();
  await expect(page).toHaveURL(/\/sales$/);
  await expect(page.getByText(`${invoice} archived.`).first()).toBeVisible();
  await expect(page.getByText("Could not refresh")).toHaveCount(0);
  await page.goto(made.item);
  await expect(shelf).toHaveText(before);

  await page.goto("/archive");
  await page.getByRole("button", { name: `Restore ${invoice}` }).click();
  await expect(page.getByText("The archive is empty")).toBeVisible();
  await page.goto(sale);
  await archive.click();
  await popup().getByRole("button", { name: "Archive" }).click();
  await expect(page).toHaveURL(/\/sales$/);
  await page.goto("/archive");
  await page.getByRole("button", { name: `Delete ${invoice} permanently` }).click();
  await expect(popup()).toContainText("This cannot be undone.");
  await popup().getByRole("button", { name: "Delete permanently" }).click();
  await expect(page.getByText("The archive is empty")).toBeVisible();

  // Someone on invoices can be archived, but not deleted.
  await page.goto("/customers");
  await page.getByRole("button", { name: "Archive Nimal Perera" }).click();
  await popup().getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("No customers yet")).toBeVisible();
  await page.goto("/archive");
  await page.getByRole("button", { name: "Delete Nimal Perera permanently" }).click();
  await popup().getByRole("button", { name: "Delete permanently" }).click();
  await expect(popup().getByRole("alert")).toContainText("Nimal Perera is on a sale or rental");
  await popup().getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Restore Nimal Perera" }).click();
  await expect(page.getByText("The archive is empty")).toBeVisible();

  await page.goto("/staff");
  await expect(page.getByRole("button", { name: "Archive Olive Owner" })).toHaveCount(0);
  await page.getByRole("button", { name: "Archive Sam Store" }).click();
  await popup().getByRole("button", { name: "Archive" }).click();
  await expect(page.getByRole("cell", { name: "Sam Store sam" })).toHaveCount(0);
  await page.goto("/archive");
  await expect(page.getByRole("cell", { name: "Sam Store sam" })).toBeVisible();
});

test("the owner downloads and prints reports", async () => {
  await page.goto("/sales");
  await page.getByRole("link", { name: "Report", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible();
  const table = page.getByRole("table", { name: "Sales report" });
  const rows = table.locator("tbody tr");
  await expect(rows.first()).toBeVisible();

  const download = async () => {
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download CSV" }).click()]);
    return { name: file.suggestedFilename(), lines: readFileSync(await file.path(), "utf8").trimEnd().split("\r\n") };
  };
  const sales = await download();
  expect(sales.name).toMatch(/^sales-\d{4}-\d\d-01-to-\d{4}-\d\d-\d\d\.csv$/);
  expect(sales.lines[0]).toMatch(/^\uFEFFInvoice,Date,Customer,/);
  expect(sales.lines).toHaveLength((await rows.count()) + 1);
  for (const [i, invoice] of (await table.getByRole("link").allTextContents()).entries()) expect(sales.lines[i + 1]).toMatch(new RegExp(`^${invoice},`));

  await page.getByRole("button", { name: "By item sold" }).click();
  await expect(page.getByRole("table", { name: "Items sold on sales" })).toBeVisible();
  expect((await download()).name).toMatch(/^sales-items-/);

  await page.getByRole("button", { name: "Income", exact: true }).click();
  await page.getByRole("button", { name: "Today" }).click();
  const income = page.getByRole("table", { name: "Income report" });
  await expect(income.locator("tbody tr")).toHaveCount(1);
  // The report and its days survive a reload.
  await page.reload();
  await expect(income.locator("tbody tr")).toHaveCount(1);

  await page.getByRole("link", { name: "Print", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Income report", level: 1 })).toBeVisible();
  await expect(page.getByText("Perera Tools")).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(income).toBeVisible();

  await page.getByLabel("From").fill("2030-01-01");
  await expect(page.getByRole("alert")).toContainText("The first day must not be after the last day.");
  await expect(page.getByRole("button", { name: "Download CSV" })).toBeDisabled();
});

test("reports are for the owner only", async ({ browser }) => {
  const till = await newPage(browser);
  await signIn(till, "cass");
  await expect(till.getByRole("link", { name: "Sales", exact: true }).first()).toBeVisible();
  await expect(till.getByRole("link", { name: "Reports" })).toHaveCount(0);
  await till.goto("/reports");
  await expect(till.getByText("Not available for your role")).toBeVisible();
  await till.context().close();
});

const pages = () => ["/", "/rentals", "/rentals/new", made.rental, "/sales", "/sales/new", made.sale, "/customers", made.customer, "/inventory", made.item, "/reports", "/reports?report=income&view=payments", "/staff", "/archive", "/settings", `${made.rental}/print`, `${made.sale}/print`, "/reports/print"];

for (const theme of ["light", "dark"] as const)
  for (const size of ["desktop", "phone"] as const)
    test(`every page is accessible and fits: ${theme}, ${size}`, async () => {
      test.setTimeout(120_000);
      await page.setViewportSize(size === "phone" ? { width: 390, height: 844 } : { width: 1440, height: 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      const failures: string[] = [];
      for (const path of pages()) {
        await page.goto(path);
        await expect(page.locator("h1").first()).toBeVisible();
        await expect(page.locator("[data-slot=skeleton]")).toHaveCount(0);
        await page.waitForTimeout(700); // Figures fade in.
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${theme}-${size}-${path.slice(1).replaceAll(/[/?&=]/g, "-") || "dashboard"}.png`, fullPage: true });
        const { violations } = await new AxeBuilder({ page }).analyze();
        for (const violation of violations) failures.push(`${path}: ${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).slice(0, 3).join(" | ")}`);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (overflow > 0) failures.push(`${path}: ${overflow}px wider than the screen`);
      }
      expect.soft(failures).toEqual([]);
    });
