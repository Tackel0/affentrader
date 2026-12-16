// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { SyncDialog } from "@/components/SyncDialog";
import { useSync } from "@/hooks/useSync";
import { createWorkspaceBackup, workspaceFingerprint } from "@/lib/workspaceBackup";
import { parseWorkspace } from "@/lib/workspace";
import { useChartStore } from "@/stores/useChartStore";
import { useAccountSyncStore } from "@/stores/useSyncStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

vi.mock("@/lib/accountScope", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/accountScope")>(),
  workspaceProfile: () => "a".repeat(32),
  readWorkspaceProfile: () => "a".repeat(32),
  hadLocalAccountWorkspace: () => true,
}));

const server = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", server);
  server.mockReset().mockResolvedValue(Response.json({ revision: 3, updatedAt: 123 }));
  useChartStore.setState(useChartStore.getInitialState(), true);
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  useAccountSyncStore.setState({ ...useAccountSyncStore.getInitialState(), revision: 2, status: "idle",
    remote: { revision: 2, updatedAt: 100, device: "phone" }, syncedFingerprint: workspaceFingerprint() }, true);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("includes options and analysis display settings in the validated account snapshot", () => {
  const { optionsWallsConfig, aiAnalysisLayers } = useChartStore.getState();
  const settings = { optionsWallsOn: true, optionsWallsConfig: { ...optionsWallsConfig, showWalls: false },
    aiAnalysisLayers: { ...aiAnalysisLayers, zones: false } };
  useChartStore.setState(settings);
  expect(workspaceFingerprint()).not.toBe(useAccountSyncStore.getState().syncedFingerprint);
  const data = createWorkspaceBackup();
  expect(parseWorkspace(JSON.stringify(data)).chart.state).toMatchObject(settings);
  for (const invalid of [{ optionsWallsOn: 1 }, { optionsWallsConfig: { ...settings.optionsWallsConfig, expiryMode: "invalid" } },
    { aiAnalysisLayers: { ...settings.aiAnalysisLayers, tradePlan: "false" } }]) {
    expect(() => parseWorkspace(JSON.stringify({ ...data, chart: { state: { ...data.chart.state, ...invalid } } }))).toThrow();
  }
});

it("flushes a changed theme once on backgrounding before the next timer", async () => {
  renderHook(useSync);
  useWorkspaceStore.getState().setTheme("dark");
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(server).toHaveBeenCalledOnce();
  const init = server.mock.calls[0][1]!;
  expect(init).toMatchObject({ method: "PUT", keepalive: true });
  const body = JSON.parse(String(init.body));
  expect(body.baseRevision).toBe(2);
  expect(parseWorkspace(body.data).premium?.state.theme).toBe("dark");
  expect(useAccountSyncStore.getState().revision).toBe(3);
});

it.each([{ auto: false }, { adopt: true }, { status: "conflict" as const }, { remote: null }])(
  "does not flush unverified or disabled changes on pagehide %o", patch => {
    renderHook(useSync);
    useAccountSyncStore.setState(patch);
    useWorkspaceStore.getState().setTheme("dark");
    window.dispatchEvent(new Event("pagehide"));
    expect(server).not.toHaveBeenCalled();
  },
);

it("waits for the final edit before sign-out and skips unchanged data", async () => {
  const { saveBeforeLogout } = await import("@/lib/sync");
  await saveBeforeLogout();
  expect(server).not.toHaveBeenCalled();
  useWorkspaceStore.getState().setTheme("dark");
  await saveBeforeLogout();
  expect(server).toHaveBeenCalledOnce();
  expect(useAccountSyncStore.getState().revision).toBe(3);
});

it.each([true, false])("checks the exact remote bytes after a lost response (identical=%s)", async identical => {
  const { checkRemote } = await import("@/lib/sync");
  useWorkspaceStore.getState().setTheme("dark");
  const data = createWorkspaceBackup();
  if (!identical) data.chart.state.timeframe = "1W";
  const meta = { revision: 3, device: "phone", updatedAt: 123 };
  server.mockResolvedValueOnce(Response.json(meta)).mockResolvedValueOnce(Response.json({ ...meta, data: JSON.stringify(data) }));
  await checkRemote();
  expect(useAccountSyncStore.getState()).toMatchObject(identical
    ? { revision: 3, status: "idle", syncedFingerprint: workspaceFingerprint() }
    : { revision: 2, status: "conflict" });
  expect(server).toHaveBeenCalledTimes(2);
});

it("uses a normal upload for a large workspace while the page is hidden", async () => {
  renderHook(useSync);
  useChartStore.setState({ pineDraft: { name: "test", activeId: null, source: "ä".repeat(33000) } });
  await act(async () => { window.dispatchEvent(new Event("pagehide")); });
  expect(server.mock.calls[0][1]).toMatchObject({ method: "PUT", keepalive: false });
});

it("uploads an edit on the two-second account timer and stays quiet after acknowledgment", async () => {
  server.mockResolvedValueOnce(Response.json({ revision: 2, device: "phone", updatedAt: 100 }));
  renderHook(useSync);
  await act(async () => { await vi.advanceTimersByTimeAsync(150); });
  useWorkspaceStore.getState().setTheme("dark");
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(server).toHaveBeenCalledTimes(2);
  expect(server.mock.calls[1][1]?.method).toBe("PUT");
  await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
  expect(server).toHaveBeenCalledTimes(2);
});

it("limits logout waiting time when a previous upload stalls", async () => {
  const { saveBeforeLogout } = await import("@/lib/sync");
  useAccountSyncStore.setState({ status: "syncing" });
  const done = vi.fn();
  const logout = saveBeforeLogout().then(done);
  await vi.advanceTimersByTimeAsync(2999);
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await logout;
  expect(done).toHaveBeenCalledOnce();
  expect(server).not.toHaveBeenCalled();
});

it.each([true, false])("compares the winning account copy after simultaneous saves (identical=%s)", async identical => {
  const { pushWorkspace } = await import("@/lib/sync");
  useWorkspaceStore.getState().setTheme("dark");
  const sent = JSON.stringify(createWorkspaceBackup());
  const meta = { revision: 3, device: "tablet", updatedAt: 456 };
  server.mockResolvedValueOnce(Response.json({ current: meta }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ ...meta, data: identical ? sent : sent.replace('"dark"', '"light"') }));
  expect(await pushWorkspace()).toBe(identical);
  expect(useAccountSyncStore.getState()).toMatchObject(identical
    ? { status: "idle", revision: 3, remote: meta, syncedFingerprint: workspaceFingerprint(sent) }
    : { status: "conflict", revision: 2, remote: meta });
  expect(server.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(["PUT", "GET"]);
  expect(useWorkspaceStore.getState().theme).toBe("dark");
});

it.each(["offline", "error"] as const)("does not claim that the account is saved after a failed check (%s)", status => {
  useChartStore.setState({ syncOpen: true });
  useAccountSyncStore.setState({ status, error: "Check failed" });
  const dialog = render(createElement(SyncDialog));
  expect(dialog.getByRole("status").textContent).not.toContain("im Konto gespeichert");
  expect(dialog.getByText("Check failed")).toBeTruthy();
});

it("keeps later edits dirty while confirming a concurrent account save", async () => {
  const { pushWorkspace } = await import("@/lib/sync");
  useWorkspaceStore.getState().setTheme("dark");
  const sent = JSON.stringify(createWorkspaceBackup());
  const meta = { revision: 3, device: "tablet", updatedAt: 456 };
  server.mockResolvedValueOnce(Response.json({ current: meta }, { status: 409 }))
    .mockImplementationOnce(async () => {
      useWorkspaceStore.getState().setTheme("light");
      return Response.json({ ...meta, data: sent });
    });
  expect(await pushWorkspace()).toBe(true);
  expect(useAccountSyncStore.getState().syncedFingerprint).toBe(workspaceFingerprint(sent));
  expect(workspaceFingerprint()).not.toBe(workspaceFingerprint(sent));
});

it("retains the conflict when the winning revision cannot be verified", async () => {
  const { pushWorkspace } = await import("@/lib/sync");
  const meta = { revision: 3, device: "tablet", updatedAt: 456 };
  server.mockResolvedValueOnce(Response.json({ current: meta }, { status: 409 }))
    .mockRejectedValueOnce(new Error("offline"));
  expect(await pushWorkspace()).toBe(false);
  expect(useAccountSyncStore.getState()).toMatchObject({ status: "conflict", revision: 2, remote: meta });
});

it.each(["changed", "unchanged", "conflict", "disabled", "unmounted"] as const)(
  "handles a pending upload when the account tab is hidden (%s)", async scenario => {
    const { pushWorkspace } = await import("@/lib/sync");
    const hook = renderHook(useSync);
    let finish!: (response: Response) => void;
    server.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(Response.json({ revision: 4, updatedAt: 456 }));
    useWorkspaceStore.getState().setTheme("dark");
    const first = pushWorkspace();
    if (scenario !== "unchanged") useChartStore.setState({ timeframe: "1D" });
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pagehide"));
    expect(server).toHaveBeenCalledOnce();
    if (scenario === "disabled") useAccountSyncStore.setState({ auto: false });
    if (scenario === "unmounted") hook.unmount();
    await act(async () => {
      finish(scenario === "conflict" ? Response.json({ current: { revision: 3 } }, { status: 409 })
        : Response.json({ revision: 3, updatedAt: 123 }));
      await first;
    });
    const uploads = server.mock.calls.filter(([, init]) => init?.method === "PUT");
    expect(uploads).toHaveLength(scenario === "changed" ? 2 : 1);
    if (scenario === "changed") {
      const init = uploads[1][1]!;
      expect(init.keepalive).toBe(true);
      const payload = JSON.parse(String(init.body));
      expect(payload.baseRevision).toBe(3);
      expect(parseWorkspace(payload.data).chart.state.timeframe).toBe("1D");
      expect(useAccountSyncStore.getState()).toMatchObject({ revision: 4, syncedFingerprint: workspaceFingerprint() });
    }
    if (scenario === "conflict") expect(useAccountSyncStore.getState().status).toBe("conflict");
  },
);
