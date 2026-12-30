import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { createClient } from "@/app/providers";
import { BackupSection } from "@/features/settings/BackupSection";
import { resetToasts, toastSnapshot } from "@/lib/toast";
import type { Backups, BackupRun } from "@/lib/types";

const LINK = { account_email: "owner@example.com", folder_url: "https://drive.google.com/drive/folders/f", connected_at: "2026-12-01T00:00:00Z", needs_reconnect: false };
const RUN: BackupRun = { id: 1, trigger: "nightly", status: "done", created_at: "2026-12-29T16:30:00Z", finished_at: "2026-12-29T16:31:00Z", size_bytes: 2048, error: null };
const BASE: Backups = { configured: true, hour: 22, in_progress: false, stalled: false, overdue: false, link: null, last_success: null, recent: [] };

function show(status: Partial<Backups>, start: unknown = {}) {
  resetToasts();
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => Response.json(init.method === "GET" ? { ...BASE, ...status } : start));
  render(
    <QueryClientProvider client={createClient()}>
      <MemoryRouter>
        <BackupSection />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
afterEach(() => vi.unstubAllGlobals());

test("a linked Drive shows its account and the last backup in shop time", async () => {
  show({ link: LINK, last_success: RUN, recent: [RUN] });
  expect(await screen.findByText("owner@example.com")).toBeTruthy();
  expect(screen.getByText(/29 Dec 2026, 22:01/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Back up now" })).toHaveProperty("disabled", false);
  expect(screen.queryByRole("alert")).toBeNull();
});

test.each([
  [{ link: { ...LINK, needs_reconnect: true } }, /no longer linked/],
  [{ link: LINK, overdue: true }, /more than two days/],
  [{ link: LINK, in_progress: true, stalled: true }, /has not started/],
])("a problem is said (%#)", async (status, message) => {
  show(status);
  expect((await screen.findByRole("alert")).textContent).toMatch(message);
});

test("connecting from another address says which one to use", async () => {
  show({}, { url: "https://accounts.google.com/x", app_url: "https://shop.example.com" });
  await userEvent.click(await screen.findByRole("button", { name: "Connect Google Drive" }));
  await waitFor(() => expect(toastSnapshot()[0]?.message).toContain("https://shop.example.com"));
});
