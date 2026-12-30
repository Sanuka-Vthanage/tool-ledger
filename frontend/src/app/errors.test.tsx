import { QueryClientProvider, useMutation, useQuery, type QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { createClient } from "@/app/providers";
import { ME, SessionProvider, useSession } from "@/app/session";
import { CustomerPicker } from "@/components/app/CustomerPicker";
import { api, ApiError } from "@/lib/api";
import { resetToasts, toastSnapshot } from "@/lib/toast";

const ME_BODY = { id: 1, username: "c", full_name: "C", role: "cashier", active: true, created_at: "2026-01-01T00:00:00Z" };
const refuse = (status: number, code = "x") => () => Response.json({ error: { code, message: `Problem ${status}.`, fields: {} } }, { status });
const routes: Record<string, () => Response> = {};
let client: QueryClient;

beforeEach(() => {
  resetToasts();
  for (const key of Object.keys(routes)) delete routes[key];
  routes["GET /me"] = () => Response.json(ME_BODY);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => routes[`${init.method} ${url.replace("/api/v1", "")}`]!());
  client = createClient();
  client.setDefaultOptions({ queries: { retry: false } });
});
afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
});

const toasts = () => toastSnapshot().map((t) => [t.kind, t.message]);

function Save({ errors }: { errors?: "toast" | "inline" }) {
  const save = useMutation({ mutationFn: () => api.post("/save"), meta: errors && { errors } });
  return <button onClick={() => save.mutate()}>{save.isError ? "failed" : "save"}</button>;
}

function Who() {
  const { user } = useSession();
  const board = useQuery({ queryKey: ["board"], queryFn: () => api.get<{ text: string }>("/board"), enabled: user !== null });
  return (
    <p>
      {user ? "in" : "out"} {board.data?.text}
    </p>
  );
}

const show = (children: React.ReactNode) => render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);

test.each([
  [400, undefined, 0],
  [400, "toast", 1],
  [404, undefined, 1],
  [429, undefined, 1],
  [429, "inline", 0],
  [500, undefined, 1],
] as const)("a %i on an action (%s) shows %i toasts", async (status, errors, count) => {
  routes["POST /save"] = refuse(status);
  show(<Save errors={errors} />);
  await userEvent.click(screen.getByRole("button"));
  await screen.findByText("failed");
  expect(toasts()).toEqual(count ? [["error", `Problem ${status}.`]] : []);
});

test("a failed refresh keeps the data and says so once", async () => {
  routes["GET /board"] = () => Response.json({ text: "Rs. 100" });
  show(<SessionProvider><Who /></SessionProvider>);
  await screen.findByText("in Rs. 100");
  routes["GET /board"] = refuse(500);
  await act(() => client.refetchQueries({ queryKey: ["board"] }));
  expect(screen.getByText("in Rs. 100")).toBeTruthy();
  expect(toasts()).toEqual([["error", "Could not refresh. Problem 500."]]);
});

test("when the session ends the data is cleared and the user is told once", async () => {
  routes["GET /board"] = () => Response.json({ text: "Rs. 100" });
  show(<SessionProvider><Who /></SessionProvider>);
  await screen.findByText("in Rs. 100");
  routes["GET /board"] = refuse(401, "session_expired");
  routes["GET /me"] = refuse(401, "unauthenticated");
  await act(() => client.refetchQueries({ queryKey: ["board"] }));
  await waitFor(() => expect(screen.getByText("out")).toBeTruthy());
  expect(client.getQueryData(ME)).toBeNull();
  expect(client.getQueryData(["board"])).toBeUndefined();
  expect(toasts()).toEqual([["info", "Your session has ended. Please sign in again."]]);
});

test("a first visit without a session says nothing", async () => {
  routes["GET /me"] = refuse(401, "unauthenticated");
  show(<SessionProvider><Who /></SessionProvider>);
  await screen.findByText("out");
  expect(toasts()).toEqual([]);
});

test("a picker whose list did not load says so and can try again", async () => {
  routes["GET /customers"] = refuse(500);
  const user = userEvent.setup();
  show(<CustomerPicker id="c" value={null} onChange={() => {}} />);
  await user.click(await screen.findByText("Customers could not be loaded"));
  expect((await screen.findByRole("alert")).textContent).toBe("Problem 500.");
  expect(screen.queryByText("No customers match.")).toBeNull();
  routes["GET /customers"] = () => Response.json([{ id: "abc", display_name: "Nimal", name: "Nimal", phone: null }]);
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("option", { name: /Nimal/ })).toBeTruthy();
});

test("a request that never answers is given up, with a warning if it may have saved", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted")))));
  const failed = api.post("/save").catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(30_000);
  vi.useRealTimers();
  const error = (await failed) as ApiError;
  expect([error.code, error.message.includes("may still have saved")]).toEqual(["timeout", true]);
});
