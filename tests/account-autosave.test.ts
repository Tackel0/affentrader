// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
