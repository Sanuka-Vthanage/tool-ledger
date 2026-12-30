import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { SessionProvider } from "@/app/session";
import { NewSalePage } from "@/features/sales/NewSalePage";

const answers: Record<string, unknown> = {
  "/api/v1/me": { id: 1, username: "c", full_name: "C", role: "cashier", active: true, created_at: "2026-01-01T00:00:00Z" },
  "/api/v1/customers": [],
  "/api/v1/items": [{ id: "nail7", sku: "NAIL", name: "Nails", sale_price: "50.00", rent_daily_rate: "0.00", deposit_amount: "0.00", can_sell: true, can_rent: false, active: true, stock_on_hand: 4 }],
};
const sent: unknown[] = [];

beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.method === "GET") return Response.json(answers[url.split("?")[0] ?? ""]);
    sent.push(JSON.parse(String(init.body)));
    return Response.json({ error: { code: "invalid", message: "Check the form.", fields: { "items.0.quantity": "Only 3 left." } } }, { status: 400 });
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <SessionProvider>
          <NewSalePage />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
});
afterEach(() => vi.unstubAllGlobals());

test("checks the form before sending, then shows what the server says beside the field", async () => {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Save sale" }));
  expect(await screen.findByText("Choose an item.")).toBeTruthy();

  await user.selectOptions(screen.getByLabelText("Payment"), "credit");
  await user.click(screen.getByRole("combobox", { name: /Item 1/ }));
  await user.click(await screen.findByRole("option", { name: /Nails/ }));
  await user.click(screen.getByRole("button", { name: "Save sale" }));
  expect(await screen.findByText("Choose a customer for a credit sale.")).toBeTruthy();
  expect(sent).toHaveLength(0);

  await user.selectOptions(screen.getByLabelText("Payment"), "cash");
  await user.clear(screen.getByLabelText("Item 1: quantity"));
  await user.type(screen.getByLabelText("Item 1: quantity"), "4");
  await user.click(screen.getByRole("button", { name: "Save sale" }));
  expect(await screen.findByText("Only 3 left.")).toBeTruthy();
  expect(sent).toEqual([expect.objectContaining({ payment_method: "cash", customer_id: null, items: [{ item_id: "nail7", quantity: "4" }] })]);
});
