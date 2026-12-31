import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { createClient } from "@/app/providers";
import { BackupSection } from "@/features/settings/BackupSection";
import type { Backups, BackupRun } from "@/lib/types";

const FOLDER = { path: "E:\\ToolLedger Backups", missing: false };
const RUN: BackupRun = { id: 1, trigger: "nightly", status: "done", pc: "COUNTER", created_at: "2026-12-29T16:31:00Z", finished_at: "2026-12-29T16:31:09Z", size_bytes: 2048, error: null };
const BASE: Backups = { hour: 22, folder: null, others: [], in_progress: false, attention: null, last_success: null, recent: [] };

function show(status: Partial<Backups>) {
  const sent: [string, unknown][] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.method !== "GET") sent.push([url, JSON.parse(String(init.body))]);
    return Response.json({ ...BASE, ...status });
  });
  render(
    <QueryClientProvider client={createClient()}>
      <BackupSection />
    </QueryClientProvider>,
  );
  return sent;
}
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, "toolledger");
});

test("shows the folder and the last backup in shop time", async () => {
  show({ folder: FOLDER, last_success: RUN, recent: [RUN] });
  expect(await screen.findByText(FOLDER.path)).toBeTruthy();
  expect(screen.getByText(/29 Dec 2026, 22:01, on COUNTER/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Back up now" })).toHaveProperty("disabled", false);
  expect(screen.queryByRole("alert")).toBeNull();
});

test.each([
  [{ folder: { ...FOLDER, missing: true }, attention: "old" as const }, /plug it in/],
  [{ folder: FOLDER, attention: "failed" as const }, /failed/],
  [{ folder: FOLDER, attention: "old" as const }, /more than a week/],
])("a problem is said (%#)", async (status, message) => {
  show(status);
  expect((await screen.findByRole("alert")).textContent).toMatch(message);
});

test("the folder picked in the desktop app is sent, and nothing when it is cancelled", async () => {
  const chooseFolder = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce("E:\\");
  Object.assign(window, { toolledger: { chooseFolder } });
  const sent = show({});
  const button = await screen.findByRole("button", { name: "Choose folder" });
  await userEvent.click(button);
  await waitFor(() => expect(button).toHaveProperty("disabled", false));
  expect(sent).toEqual([]);
  await userEvent.click(button);
  await waitFor(() => expect(sent).toEqual([["/api/v1/backups/folder", { path: "E:\\" }]]));
});

test("a normal browser says where to choose one", async () => {
  show({});
  expect(await screen.findByText(/Open the ToolLedger app/)).toBeTruthy();
});
