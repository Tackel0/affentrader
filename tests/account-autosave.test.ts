// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { SyncDialog } from "@/components/SyncDialog";
import { useSync } from "@/hooks/useSync";
import { createWorkspaceBackup, workspaceFingerprint } from "@/lib/workspaceBackup";
import { parseWorkspace } from "@/lib/workspace";
import { useChartStore } from "@/stores/useChartStore";
import { useAccountSyncStore } from "@/stores/useSyncStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

const hadLocal = vi.hoisted(() => vi.fn(() => true));
vi.mock("@/lib/accountScope", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/accountScope")>(),
  workspaceProfile: () => "a".repeat(32),
  readWorkspaceProfile: () => "a".repeat(32),
  hadLocalAccountWorkspace: hadLocal,
}));

const server = vi.fn<typeof fetch>();
const successfulRestore: typeof import("@/lib/workspaceBackup").restoreWorkspace = async (_, canRestore, onStored) => {
  if (canRestore && !canRestore()) throw new Error("cancelled");
  onStored?.();
};
beforeEach(() => {
  hadLocal.mockReturnValue(true);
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

it.each(["identical", "different", "stale", "paused"] as const)(
  "checks shared edits after a tab missed multiple account revisions (%s)", async scenario => {
    const { checkRemote } = await import("@/lib/sync");
    useWorkspaceStore.getState().setTheme("dark");
    const data = createWorkspaceBackup();
    if (scenario === "different") data.chart.state.timeframe = "1W";
    if (scenario === "paused") useAccountSyncStore.setState({ auto: false });
    const meta = { revision: 5, device: "browser", updatedAt: 456 };
    server.mockResolvedValueOnce(Response.json(meta))
      .mockResolvedValueOnce(Response.json({ ...meta, revision: scenario === "stale" ? 4 : 5, data: JSON.stringify(data) }));
    await checkRemote();
    expect(useAccountSyncStore.getState()).toMatchObject(scenario === "identical"
      ? { revision: 5, status: "idle", syncedFingerprint: workspaceFingerprint() }
      : { revision: 2, status: "conflict" });
    expect(server).toHaveBeenCalledTimes(scenario === "paused" ? 1 : 2);
    expect(server.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  },
);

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

it.each(["revert", "new edit", "other device"])("recovers after the account accepted a PUT but its response was lost (%s)", async scenario => {
  const { pushWorkspace } = await import("@/lib/sync");
  useWorkspaceStore.getState().setTheme("dark");
  server.mockRejectedValueOnce(new Error("connection lost"));
  expect(await pushWorkspace()).toBe(false);
  const sent = JSON.parse(String(server.mock.calls[0][1]?.body));
  if (scenario === "revert") useWorkspaceStore.getState().setTheme("light");
  else useChartStore.setState({ timeframe: "1D" });
  const remote = { revision: 3, device: "phone", updatedAt: 123,
    uploadId: scenario === "other device" ? "b".repeat(32) : sent.uploadId };
  server.mockResolvedValueOnce(Response.json(remote))
    .mockResolvedValueOnce(Response.json(scenario === "other device"
      ? { ...remote, data: sent.data.replace('"dark"', '"light"') }
      : { revision: 4, updatedAt: 456 }));
  renderHook(useSync);
  await act(async () => { window.dispatchEvent(new Event("online")); });
  const uploads = server.mock.calls.filter(([, init]) => init?.method === "PUT");
  if (scenario === "other device") {
    expect(uploads).toHaveLength(1);
    expect(useAccountSyncStore.getState()).toMatchObject({ revision: 2, status: "conflict" });
    return;
  }
  expect(uploads).toHaveLength(2);
  const latest = JSON.parse(String(uploads[1][1]?.body));
  expect(latest.baseRevision).toBe(3);
  expect(latest.data).toBe(JSON.stringify(createWorkspaceBackup()));
  expect(useAccountSyncStore.getState()).toMatchObject({ revision: 4, status: "idle", syncedFingerprint: workspaceFingerprint() });
});

it("keeps the confirmed revision until a truncated upload response can be checked after reload", async () => {
  const { pushWorkspace, checkRemote } = await import("@/lib/sync");
  useWorkspaceStore.getState().setTheme("dark");
  server.mockResolvedValueOnce(new Response('{"revision":'));
  expect(await pushWorkspace()).toBe(false);
  const store = useAccountSyncStore;
  expect(store.getState()).toMatchObject({ status: "error", revision: 2 });
  const uploadId = JSON.parse(String(server.mock.calls[0][1]?.body)).uploadId;
  expect(uploadId).toMatch(/^[a-f0-9]{32}$/);
  const key = store.persist.getOptions().name;
  if (!key) throw new Error("Missing account storage key");
  const saved = localStorage.getItem(key)!;
  store.setState(store.getInitialState(), true);
  localStorage.setItem(key, saved);
  await store.persist.rehydrate();
  server.mockResolvedValueOnce(Response.json({ revision: 3, device: "phone", updatedAt: 123, uploadId }));
  await checkRemote();
  expect(store.getState()).toMatchObject({ status: "idle", revision: 3, syncedFingerprint: workspaceFingerprint() });
  expect(store.getState().pendingUpload).toBeUndefined();
  expect(server).toHaveBeenCalledTimes(2);
});

it.each(["manual", "logout", "unchanged", "offline", "conflict", "rejected"] as const)(
  "checks an uncertain account save before retrying (%s)", async scenario => {
    const { pushWorkspace, saveBeforeLogout } = await import("@/lib/sync");
    useWorkspaceStore.getState().setTheme("dark");
    server.mockRejectedValueOnce(new Error("response lost"));
    expect(await pushWorkspace()).toBe(false);
    const pending = useAccountSyncStore.getState().pendingUpload!;
    if (scenario !== "unchanged") useChartStore.setState({ timeframe: "1D" });
    const remote = { revision: scenario === "rejected" ? 2 : 3, updatedAt: 300, device: "tablet",
      uploadId: scenario === "conflict" ? "another-upload" : pending.id };
    if (scenario === "offline") server.mockRejectedValueOnce(new Error("still offline"));
    else server.mockResolvedValueOnce(Response.json(remote));
    server.mockResolvedValueOnce(Response.json(scenario === "conflict"
      ? { ...remote, data: "different" }
      : { revision: remote.revision + 1, updatedAt: 400 }));
    if (scenario === "logout") await saveBeforeLogout();
    else await pushWorkspace();
    expect(server.mock.calls[1]?.[0]).toBe("/api/sync?peek=1");
    const state = useAccountSyncStore.getState();
    const uploads = server.mock.calls.filter(([, init]) => init?.method === "PUT");
    if (scenario === "offline" || scenario === "conflict") {
      expect(uploads).toHaveLength(1);
      expect(state).toMatchObject({ revision: 2, status: scenario });
      if (scenario === "offline") expect(state.pendingUpload).toEqual(pending);
      return;
    }
    if (scenario === "unchanged") expect(uploads).toHaveLength(1);
    else {
      expect(uploads).toHaveLength(2);
      expect(JSON.parse(String(uploads[1][1]?.body))).toMatchObject({
        baseRevision: remote.revision, data: JSON.stringify(createWorkspaceBackup()),
      });
    }
    expect(state).toMatchObject({ revision: scenario === "unchanged" ? 3 : remote.revision + 1,
      status: "idle", syncedFingerprint: workspaceFingerprint() });
    expect(state.pendingUpload).toBeUndefined();
  },
);

it("saves edits made while the logout upload is waiting for confirmation", async () => {
  const { saveBeforeLogout } = await import("@/lib/sync");
  useWorkspaceStore.getState().setTheme("dark");
  server.mockImplementationOnce(async () => {
    useWorkspaceStore.getState().setTheme("light");
    return Response.json({ revision: 3, updatedAt: 300 });
  }).mockResolvedValueOnce(Response.json({ revision: 4, updatedAt: 400 }));
  await saveBeforeLogout();
  expect(server.mock.calls.map(([, init]) => {
    const payload = JSON.parse(String(init?.body));
    return [payload.baseRevision, parseWorkspace(payload.data).premium?.state.theme];
  })).toEqual([[2, "dark"], [3, "light"]]);
  expect(useAccountSyncStore.getState().syncedFingerprint).toBe(workspaceFingerprint());
});

it.each(["offline", "error"] as const)("rechecks a failed revision lookup at logout (%s)", async status => {
  const { checkRemote, saveBeforeLogout } = await import("@/lib/sync");
  if (status === "offline") server.mockRejectedValueOnce(new Error("connection interrupted"));
  else server.mockResolvedValueOnce(Response.json({}, { status: 503 }));
  await checkRemote();
  expect(useAccountSyncStore.getState()).toMatchObject({ status, remote: { revision: 2 } });
  useWorkspaceStore.getState().setTheme("dark");
  server.mockResolvedValueOnce(Response.json({ revision: 2, updatedAt: 100 }));
  await saveBeforeLogout();
  expect(server.mock.calls.map(([url, init]) => init?.method ?? url)).toEqual([
    "/api/sync?peek=1", "/api/sync?peek=1", "PUT",
  ]);
  expect(useAccountSyncStore.getState()).toMatchObject({ revision: 3, syncedFingerprint: workspaceFingerprint() });
});

it("keeps a single logout deadline and never starts another write after timeout", async () => {
  const { saveBeforeLogout } = await import("@/lib/sync");
  useWorkspaceStore.getState().setTheme("dark");
  server.mockImplementationOnce(async () => {
    await new Promise(resolve => setTimeout(resolve, 3100));
    return Response.json({ revision: 3, updatedAt: 300 });
  });
  const done = vi.fn();
  const logout = saveBeforeLogout().then(done);
  useWorkspaceStore.getState().setTheme("light");
  await vi.advanceTimersByTimeAsync(3000);
  await logout;
  expect(done).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(200);
  expect(server).toHaveBeenCalledOnce();
  expect(useAccountSyncStore.getState().syncedFingerprint).not.toBe(workspaceFingerprint());
});

it("does not overwrite a different account revision found during logout recovery", async () => {
  const { saveBeforeLogout } = await import("@/lib/sync");
  useAccountSyncStore.setState({ status: "offline" });
  useWorkspaceStore.getState().setTheme("dark");
  await saveBeforeLogout();
  expect(useAccountSyncStore.getState().status).toBe("conflict");
  expect(server.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
});

it.each(["changed", "conflict", "unchanged", "disabled", "unmounted", "still offline"] as const)(
  "checks outstanding account changes on reconnect while hidden (%s)", async scenario => {
    const hook = renderHook(useSync);
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    useAccountSyncStore.setState({ status: "offline", auto: scenario !== "disabled" });
    if (scenario !== "unchanged") useWorkspaceStore.getState().setTheme("dark");
    let finish!: (response: Response) => void;
    server.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));
    if (scenario === "disabled" || scenario === "unchanged") {
      expect(server).not.toHaveBeenCalled();
      return;
    }
    expect(server).toHaveBeenCalledOnce();
    expect(server.mock.calls[0][0]).toBe("/api/sync?peek=1");
    if (scenario === "unmounted") hook.unmount();
    await act(async () => {
      finish(Response.json({ revision: scenario === "conflict" ? 3 : 2, updatedAt: 100 },
        { status: scenario === "still offline" ? 503 : 200 }));
    });
    const uploads = server.mock.calls.filter(([, init]) => init?.method === "PUT");
    expect(uploads).toHaveLength(scenario === "changed" ? 1 : 0);
    if (scenario === "changed") {
      expect(uploads[0][1]?.keepalive).toBe(true);
      expect(useAccountSyncStore.getState().syncedFingerprint).toBe(workspaceFingerprint());
    }
    if (scenario === "conflict") expect(useAccountSyncStore.getState().status).toBe("conflict");
  },
);

it("recovers a lost acknowledgement and a local revert when reconnecting in the background", async () => {
  const { pushWorkspace } = await import("@/lib/sync");
  useWorkspaceStore.getState().setTheme("dark");
  server.mockRejectedValueOnce(new Error("lost response"));
  await pushWorkspace();
  const uploadId = useAccountSyncStore.getState().pendingUpload!.id;
  useWorkspaceStore.getState().setTheme("light");
  server.mockResolvedValueOnce(Response.json({ revision: 3, updatedAt: 200, uploadId }))
    .mockResolvedValueOnce(Response.json({ revision: 4, updatedAt: 300 }));
  renderHook(useSync);
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  await act(async () => { window.dispatchEvent(new Event("online")); });
  expect(server).toHaveBeenCalledTimes(3);
  const body = JSON.parse(String(server.mock.calls[2][1]?.body));
  expect(body.baseRevision).toBe(3);
  expect(parseWorkspace(body.data).premium?.state.theme).toBe("light");
  expect(useAccountSyncStore.getState().revision).toBe(4);
});

it("cancels an automatic restore paused during download and checks again when resumed", async () => {
  const backup = await import("@/lib/workspaceBackup");
  const restore = vi.spyOn(backup, "restoreWorkspace").mockImplementation(successfulRestore);
  const remote = createWorkspaceBackup();
  remote.chart.state.symbol = "YF:AAPL";
  const metadata = { revision: 3, device: "tablet", updatedAt: 300 };
  const response = () => Response.json({ ...metadata, data: JSON.stringify(remote) });
  server.mockResolvedValueOnce(Response.json(metadata)).mockImplementationOnce(async () => {
    useAccountSyncStore.setState({ auto: false });
    return response();
  }).mockResolvedValueOnce(Response.json(metadata)).mockResolvedValueOnce(response());
  renderHook(useSync);
  await act(async () => { await vi.advanceTimersByTimeAsync(150); });
  expect(restore).not.toHaveBeenCalled();
  expect(useAccountSyncStore.getState()).toMatchObject({ auto: false, revision: 2, status: "idle", adopt: false });
  await act(async () => {
    useAccountSyncStore.setState({ auto: true });
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(restore).toHaveBeenCalledOnce();
  expect(restore.mock.calls[0][0].chart.state.symbol).toBe("YF:AAPL");
});

it("checks the account immediately when automatic sync is re-enabled after a local edit", async () => {
  useAccountSyncStore.setState({ auto: false });
  useWorkspaceStore.getState().setTheme("dark");
  server.mockResolvedValueOnce(Response.json({ revision: 2, updatedAt: 200 }));
  renderHook(useSync);
  await act(async () => {
    useAccountSyncStore.setState({ auto: true });
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(server.mock.calls.map(([url, init]) => init?.method ?? url)).toEqual(["/api/sync?peek=1", "PUT"]);
  expect(useAccountSyncStore.getState().syncedFingerprint).toBe(workspaceFingerprint());
});

it("still allows an explicit download when automatic sync is disabled", async () => {
  const backup = await import("@/lib/workspaceBackup");
  const restore = vi.spyOn(backup, "restoreWorkspace").mockImplementation(successfulRestore);
  const { pullWorkspace } = await import("@/lib/sync");
  useAccountSyncStore.setState({ auto: false });
  server.mockResolvedValueOnce(Response.json({ revision: 3, updatedAt: 300, data: JSON.stringify(createWorkspaceBackup()) }));
  expect(await pullWorkspace()).toBe(true);
  expect(restore).toHaveBeenCalledOnce();
});

it("cancels an automatic restore paused while waiting for the workspace lock", async () => {
  const backup = await import("@/lib/workspaceBackup");
  const restore = vi.spyOn(backup, "restoreWorkspace").mockImplementation(async (_, canRestore) => {
    useAccountSyncStore.setState({ auto: false });
    if (!canRestore?.()) throw new Error("cancelled");
  });
  const metadata = { revision: 3, device: "tablet", updatedAt: 300 };
  server.mockResolvedValueOnce(Response.json(metadata)).mockResolvedValueOnce(
    Response.json({ ...metadata, data: JSON.stringify(createWorkspaceBackup()) }),
  );
  renderHook(useSync);
  await act(async () => { await vi.advanceTimersByTimeAsync(150); });
  expect(restore).toHaveBeenCalledOnce();
  expect(useAccountSyncStore.getState()).toMatchObject({ status: "idle", revision: 2, auto: false, adopt: false, error: "" });
});

it("lets users export the local side of a conflict without changing either revision", async () => {
  const download = vi.spyOn(await import("@/lib/files"), "downloadFile").mockImplementation(() => {});
  useChartStore.setState({ syncOpen: true });
  useWorkspaceStore.getState().setTheme("dark");
  useAccountSyncStore.setState({ status: "conflict", remote: { revision: 3, device: "phone", updatedAt: 300 } });
  const dialog = render(createElement(SyncDialog));
  act(() => dialog.getByRole("button", { name: "Lokale Kopie sichern" }).click());
  expect(download).toHaveBeenCalledOnce();
  expect(parseWorkspace(download.mock.calls[0][1]).premium?.state.theme).toBe("dark");
  expect(useAccountSyncStore.getState()).toMatchObject({ status: "conflict", revision: 2, remote: { revision: 3 } });
  expect(server).not.toHaveBeenCalled();
});

it("identifies unsaved changes when automatic sync is paused", () => {
  useChartStore.setState({ syncOpen: true });
  useWorkspaceStore.getState().setTheme("dark");
  useAccountSyncStore.setState({ auto: false });
  const dialog = render(createElement(SyncDialog));
  expect(dialog.getByRole("status").textContent).toContain("pausiert");
  expect(dialog.queryByRole("button", { name: "Lokale Kopie sichern" })).toBeNull();
});

it.each(["peek", "download"])("defers a foreground restore hidden during the %s until the tab returns", async phase => {
  const backup = await import("@/lib/workspaceBackup");
  const restore = vi.spyOn(backup, "restoreWorkspace").mockImplementation(successfulRestore);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const metadata = { revision: 3, updatedAt: 300, device: "phone" };
  const data = JSON.stringify(createWorkspaceBackup());
  let first = true;
  server.mockImplementation(async url => {
    const peek = String(url).includes("peek");
    if (first && (phase === "peek") === peek) {
      first = false;
      hidden.mockReturnValue(true);
      document.dispatchEvent(new Event("visibilitychange"));
    }
    return Response.json(peek ? metadata : { ...metadata, data });
  });
  renderHook(useSync);
  await act(async () => { await vi.advanceTimersByTimeAsync(150); });
  expect(restore).not.toHaveBeenCalled();
  expect(useAccountSyncStore.getState()).toMatchObject({ revision: 2, status: "idle", adopt: false });
  expect(server).toHaveBeenCalledTimes(phase === "peek" ? 1 : 2);
  hidden.mockReturnValue(false);
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(restore).toHaveBeenCalledOnce();
});

it.each([undefined, -1, 1, 2, 2.5])("rejects account downloads behind a verified revision (%s)", async revision => {
  const backup = await import("@/lib/workspaceBackup");
  const restore = vi.spyOn(backup, "restoreWorkspace").mockImplementation(successfulRestore);
  const { pullWorkspace } = await import("@/lib/sync");
  useAccountSyncStore.setState({ remote: { revision: 3, updatedAt: 300, device: "phone" } });
  server.mockResolvedValueOnce(Response.json({ revision, updatedAt: 300, data: JSON.stringify(createWorkspaceBackup()) }));
  expect(await pullWorkspace()).toBe(false);
  expect(restore).not.toHaveBeenCalled();
  expect(useAccountSyncStore.getState()).toMatchObject({ revision: 2, status: "error", adopt: false });
});

it.each(["recovered", "conflict", "still offline", "disabled", "unchanged"] as const)(
  "checks a failed account save once when switching apps without an online event (%s)", async scenario => {
    renderHook(useSync);
    useAccountSyncStore.setState({ status: "error", auto: scenario !== "disabled" });
    if (scenario !== "unchanged") useWorkspaceStore.getState().setTheme("dark");
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    server.mockResolvedValueOnce(Response.json({ revision: scenario === "conflict" ? 3 : 2, updatedAt: 200 },
      { status: scenario === "still offline" ? 503 : 200 }));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("pagehide"));
    });
    if (scenario === "disabled" || scenario === "unchanged") {
      expect(server).not.toHaveBeenCalled();
      return;
    }
    expect(server.mock.calls[0]?.[0]).toBe("/api/sync?peek=1");
    const writes = server.mock.calls.filter(([, init]) => init?.method === "PUT");
    expect(writes).toHaveLength(scenario === "recovered" ? 1 : 0);
    if (scenario === "recovered") {
      expect(writes[0][1]?.keepalive).toBe(true);
      expect(useAccountSyncStore.getState().syncedFingerprint).toBe(workspaceFingerprint());
    }
    if (scenario === "conflict") expect(useAccountSyncStore.getState().status).toBe("conflict");
  },
);

it.each([
  ["conflict", true, "Sync-Konflikt lösen"],
  ["error", true, "Sync fehlgeschlagen"],
  ["offline", true, "Sync offline"],
  ["idle", false, "Sync pausiert"],
] as const)("shows an actionable account sync state in the main menu (%s)", async (status, auto, label) => {
  const { MainMenu } = await import("@/components/WorkspaceMenus");
  useAccountSyncStore.setState({ status, auto });
  const menu = render(createElement(MainMenu, { onExport: vi.fn(), onImport: vi.fn() }));
  act(() => menu.getByRole("button", { name: "Main menu" }).click());
  act(() => menu.getByText(label, { exact: false }).click());
  expect(useChartStore.getState().syncOpen).toBe(true);
  expect(server).not.toHaveBeenCalled();
});

it.each(["timer", "foreground check", "lost response", "disabled", "still failing"] as const)(
  "rechecks a pending upload that fails after the account tab is hidden (%s)", async scenario => {
    const meta = { revision: 2, updatedAt: 200 };
    let finish!: (response: Response) => void;
    const initial = scenario === "foreground check";
    server.mockResolvedValueOnce(Response.json(meta))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
    renderHook(useSync);
    if (!initial) await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    useWorkspaceStore.getState().setTheme("dark");
    await act(async () => { await vi.advanceTimersByTimeAsync(initial ? 150 : 1850); });
    const uploadId = useAccountSyncStore.getState().pendingUpload!.id;
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pagehide"));
    if (scenario === "disabled") useAccountSyncStore.setState({ auto: false });
    server.mockResolvedValueOnce(Response.json(scenario === "lost response" ? { revision: 3, updatedAt: 300, uploadId } : meta))
      .mockResolvedValueOnce(Response.json({ revision: 3, updatedAt: 300 }, { status: scenario === "still failing" ? 503 : 200 }));
    await act(async () => { finish(Response.json({}, { status: 503 })); });
    const calls = server.mock.calls.map(([, init]) => init?.method ?? "GET");
    expect(calls).toEqual(scenario === "disabled" ? ["GET", "PUT"] : scenario === "lost response" ?
      ["GET", "PUT", "GET"] : ["GET", "PUT", "GET", "PUT"]);
    if (scenario !== "disabled" && scenario !== "still failing") {
      expect(useAccountSyncStore.getState()).toMatchObject({ revision: 3, syncedFingerprint: workspaceFingerprint() });
    }
  },
);

it.each(["network", "503", "401", "paused", "hidden", "conflict", "unmounted", "persistent"] as const)(
  "recovers a foreground account check without a visibility or online event (%s)", async scenario => {
    const unavailable = () => Response.json({}, { status: scenario === "401" ? 401 : 503 });
    if (scenario === "network") server.mockRejectedValueOnce(new TypeError("connection reset"));
    else server.mockResolvedValueOnce(unavailable());
    const remote = { revision: scenario === "conflict" ? 3 : 2, updatedAt: 250, device: "phone" };
    server.mockResolvedValueOnce(scenario === "persistent" ? unavailable() : Response.json(remote));
    const hook = renderHook(useSync);
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    useWorkspaceStore.getState().setTheme("dark");
    if (scenario === "paused") useAccountSyncStore.setState({ auto: false });
    if (scenario === "hidden") vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    if (scenario === "unmounted") hook.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(server).toHaveBeenCalledOnce();
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    const writes = server.mock.calls.filter(([, init]) => init?.method === "PUT");
    if (scenario === "network" || scenario === "503") {
      expect(writes).toHaveLength(1);
      expect(JSON.parse(String(writes[0][1]?.body)).baseRevision).toBe(2);
      expect(useAccountSyncStore.getState().syncedFingerprint).toBe(workspaceFingerprint());
    } else {
      expect(writes).toHaveLength(0);
      if (scenario === "conflict") expect(useAccountSyncStore.getState().status).toBe("conflict");
      else if (scenario === "persistent") {
        await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
        expect(server).toHaveBeenCalledTimes(2);
      } else expect(server).toHaveBeenCalledOnce();
    }
  },
);

it("recovers a lost foreground save response without duplicating a confirmed write", async () => {
  server.mockResolvedValueOnce(Response.json({ revision: 2, updatedAt: 200 }))
    .mockRejectedValueOnce(new TypeError("lost acknowledgement"));
  renderHook(useSync);
  await act(async () => { await vi.advanceTimersByTimeAsync(150); });
  useWorkspaceStore.getState().setTheme("dark");
  await act(async () => { await vi.advanceTimersByTimeAsync(1850); });
  const uploadId = useAccountSyncStore.getState().pendingUpload!.id;
  server.mockResolvedValueOnce(Response.json({ revision: 3, updatedAt: 300, uploadId }));
  await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
  expect(server.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(["GET", "PUT", "GET"]);
  expect(useAccountSyncStore.getState()).toMatchObject({ revision: 3, status: "idle", pendingUpload: undefined });
});

it.each([false, true])("compares edits after a transient account download failure (identical=%s)", async identical => {
  const backup = await import("@/lib/workspaceBackup");
  const restore = vi.spyOn(backup, "restoreWorkspace").mockImplementation(successfulRestore);
  const remote = { revision: 3, updatedAt: 300, device: "tablet" };
  server.mockResolvedValueOnce(Response.json(remote))
    .mockResolvedValueOnce(Response.json({}, { status: 502 }))
    .mockResolvedValueOnce(Response.json(remote));
  renderHook(useSync);
  await act(async () => { await vi.advanceTimersByTimeAsync(150); });
  expect(useAccountSyncStore.getState().status).toBe("error");
  const original = JSON.stringify(createWorkspaceBackup());
  useWorkspaceStore.getState().setTheme("dark");
  const data = identical ? JSON.stringify(createWorkspaceBackup()) : original;
  server.mockResolvedValueOnce(Response.json({ ...remote, data }));
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(restore).not.toHaveBeenCalled();
  expect(useAccountSyncStore.getState()).toMatchObject(identical
    ? { status: "idle", revision: 3, syncedFingerprint: workspaceFingerprint(data) }
    : { status: "conflict", revision: 2 });
  expect(useWorkspaceStore.getState().theme).toBe("dark");
  expect(server.mock.calls.map(([url]) => url)).toEqual(["/api/sync?peek=1", "/api/sync", "/api/sync?peek=1", "/api/sync"]);
});

it.each(["untouched", "edited", "paused", "existing"] as const)(
  "distinguishes first-run defaults from personal changes after reloading a failed initial download (%s)", async scenario => {
    const store = useAccountSyncStore;
    const restore = vi.spyOn(await import("@/lib/workspaceBackup"), "restoreWorkspace").mockImplementation(successfulRestore);
    const meta = { revision: 1, updatedAt: 300, device: "desktop" };
    const copy = createWorkspaceBackup();
    copy.chart.state.symbol = "YF:MSFT";
    const success = () => Response.json({ ...meta, data: JSON.stringify(copy) });
    store.setState({ ...store.getInitialState() }, true);
    if (scenario !== "existing") {
      hadLocal.mockReturnValue(false);
      server.mockResolvedValueOnce(Response.json(meta)).mockResolvedValueOnce(Response.json({}, { status: 503 }));
      const first = renderHook(useSync);
      await act(async () => { await vi.advanceTimersByTimeAsync(150); });
      expect(store.getState().status).toBe("error");
      if (scenario === "edited") useWorkspaceStore.getState().setTheme("dark");
      if (scenario === "paused") store.setState({ auto: false });
      first.unmount();
      const key = store.persist.getOptions().name;
      if (!key) throw new Error("Missing account storage key");
      const saved = localStorage.getItem(key)!;
      store.setState(store.getInitialState(), true);
      localStorage.setItem(key, saved);
      await store.persist.rehydrate();
      hadLocal.mockReturnValue(true);
    }
    server.mockReset().mockResolvedValueOnce(Response.json(meta)).mockImplementation(async () => success());
    renderHook(useSync);
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    if (scenario === "untouched") {
      expect(restore).toHaveBeenCalledOnce();
      expect(restore.mock.calls[0][0].chart.state.symbol).toBe("YF:MSFT");
      expect(server).toHaveBeenCalledTimes(2);
    } else {
      expect(restore).not.toHaveBeenCalled();
      expect(store.getState().status).toBe(scenario === "paused" ? "idle" : "conflict");
      if (scenario === "edited") expect(useWorkspaceStore.getState().theme).toBe("dark");
    }
    expect(server.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
  },
);

it.each(["clean", "edited", "paused", "uploading", "restoring"] as const)(
  "never treats another tab's revision as confirmation of this tab's chart (%s)", async scenario => {
    const { useWindowLink } = await import("@/hooks/useWindowLink");
    const store = useAccountSyncStore;
    const baseline = store.getState().syncedFingerprint;
    const restore = vi.spyOn(await import("@/lib/workspaceBackup"), "restoreWorkspace").mockImplementation(successfulRestore);
    const copy = createWorkspaceBackup();
    copy.premium!.state.theme = "dark";
    const data = JSON.stringify(copy);
    const meta = { revision: 3, updatedAt: 300, device: "other tab" };
    server.mockResolvedValueOnce(Response.json(meta)).mockResolvedValueOnce(Response.json({ ...meta, data }));
    if (scenario === "edited") useChartStore.setState({ symbol: "YF:AAPL" });
    const pendingUpload = { id: "own-upload", baseRevision: 2, fingerprint: baseline };
    if (scenario === "uploading") store.setState({ pendingUpload, status: "syncing" });
    renderHook(useWindowLink);
    renderHook(useSync);
    const key = store.persist.getOptions().name;
    if (!key) throw new Error("Missing account storage key");
    const newValue = JSON.stringify({ version: 0, state: {
      revision: 3, auto: scenario !== "paused", syncedFingerprint: workspaceFingerprint(data),
      adopt: scenario === "restoring", lastSyncedAt: 300, pendingUpload: { ...pendingUpload, id: "other-upload" },
    } });
    localStorage.setItem(key, newValue);
    await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key, newValue })); });
    expect(store.getState()).toMatchObject({ revision: 2, syncedFingerprint: baseline, auto: scenario !== "paused", adopt: false });
    expect(store.getState().pendingUpload).toEqual(scenario === "uploading" ? pendingUpload : undefined);
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(server.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
    if (scenario === "clean" || scenario === "restoring") expect(restore).toHaveBeenCalledOnce();
    else expect(restore).not.toHaveBeenCalled();
    if (scenario === "edited") expect(store.getState().status).toBe("conflict");
  },
);

it.each(["identical", "different", "unauthorized", "paused", "hidden"] as const)(
  "recovers an interrupted comparison of shared edits without uploading (%s)", async scenario => {
    useWorkspaceStore.getState().setTheme("dark");
    const meta = { revision: 4, device: "tablet", updatedAt: 400 };
    const copy = createWorkspaceBackup();
    if (scenario === "different") copy.chart.state.timeframe = "1W";
    server.mockResolvedValueOnce(Response.json(meta))
      .mockResolvedValueOnce(Response.json({}, { status: scenario === "unauthorized" ? 401 : 503 }))
      .mockResolvedValueOnce(Response.json(meta))
      .mockResolvedValueOnce(Response.json({ ...meta, data: JSON.stringify(copy) }));
    renderHook(useSync);
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    expect(useAccountSyncStore.getState()).toMatchObject({ revision: 2, status: "error" });
    if (scenario === "paused") useAccountSyncStore.setState({ auto: false });
    if (scenario === "hidden") vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    if (scenario === "identical" || scenario === "different") {
      expect(server).toHaveBeenCalledTimes(4);
      expect(useAccountSyncStore.getState()).toMatchObject(scenario === "identical"
        ? { revision: 4, status: "idle", syncedFingerprint: workspaceFingerprint() }
        : { revision: 2, status: "conflict" });
    } else expect(server).toHaveBeenCalledTimes(2);
    expect(server.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
  },
);

it.each(["peek", "push", "pull", "comparison", "offline", "server"] as const)(
  "provides a safe way back to account sync after %s fails", async scenario => {
    const { checkRemote, pushWorkspace, pullWorkspace } = await import("@/lib/sync");
    const download = vi.spyOn(await import("@/lib/files"), "downloadFile").mockImplementation(() => {});
    useChartStore.setState({ syncOpen: true });
    useWorkspaceStore.getState().setTheme("dark");
    const unauthorized = scenario !== "offline" && scenario !== "server";
    if (scenario === "comparison") server.mockResolvedValueOnce(Response.json({ revision: 3, updatedAt: 400 }));
    if (scenario === "offline") server.mockRejectedValueOnce(new Error("offline"));
    else server.mockResolvedValueOnce(Response.json({ error: "failed" }, { status: unauthorized ? 401 : 503 }));
    if (scenario === "push") await pushWorkspace();
    else if (scenario === "pull") await pullWorkspace();
    else await checkRemote();
    const dialog = render(createElement(SyncDialog));
    const link = dialog.queryByRole("link", { name: "Erneut anmelden" });
    if (unauthorized) {
      expect(link?.getAttribute("href")).toBe("/login?mode=account");
      expect(dialog.getByRole("status").textContent).toContain("demselben Konto");
      expect(dialog.queryByRole("button", { name: "Kopie aus Konto laden" })).toBeNull();
      expect(dialog.queryByRole("button", { name: "Jetzt speichern" })).toBeNull();
    } else expect(link).toBeNull();
    const calls = server.mock.calls.length;
    act(() => dialog.getByRole("button", { name: "Lokale Kopie sichern" }).click());
    expect(parseWorkspace(download.mock.calls[0][1]).premium?.state.theme).toBe("dark");
    expect(server).toHaveBeenCalledTimes(calls);
    const key = useAccountSyncStore.persist.getOptions().name!;
    expect(localStorage.getItem(key)).not.toContain("failureStatus");
    server.mockResolvedValueOnce(Response.json({ revision: 2, updatedAt: 400 }));
    await act(async () => { await checkRemote(); });
    expect(dialog.queryByRole("link", { name: "Erneut anmelden" })).toBeNull();
    expect(dialog.getByRole("button", { name: "Jetzt speichern" })).toBeTruthy();
  },
);

it("keeps both copies when another device saves after the user reviewed a conflict", async () => {
  const backup = await import("@/lib/workspaceBackup");
  const restore = vi.spyOn(backup, "restoreWorkspace").mockImplementation(successfulRestore);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  useChartStore.setState({ syncOpen: true, symbol: "YF:MSFT" });
  const phone = { revision: 3, device: "Telefon", updatedAt: Date.UTC(2026, 8, 16, 14) };
  const tablet = { revision: 4, device: "Tablet", updatedAt: Date.UTC(2026, 8, 17, 14) };
  useAccountSyncStore.setState({ status: "conflict", remote: phone });
  const copy = createWorkspaceBackup();
  copy.chart.state.symbol = "YF:AAPL";
  const response = () => Response.json({ ...tablet, data: JSON.stringify(copy) });
  server.mockResolvedValueOnce(response()).mockResolvedValueOnce(response());
  const dialog = render(createElement(SyncDialog));
  const load = () => dialog.getByRole("button", { name: "Kopie aus Konto laden" }).click();
  await act(async () => { load(); });
  expect(restore).not.toHaveBeenCalled();
  expect(useAccountSyncStore.getState()).toMatchObject({ status: "conflict", revision: 2, remote: tablet, adopt: false });
  expect(useChartStore.getState().symbol).toBe("YF:MSFT");
  expect(confirm.mock.calls[0][0]).toContain("Telefon");
  expect(dialog.getByText(/Tablet/).textContent).toContain("17.9.2026");
  await act(async () => { load(); });
  expect(confirm.mock.calls[1][0]).toContain("Tablet");
  expect(restore).toHaveBeenCalledOnce();
  expect(restore.mock.calls[0][0].chart.state.symbol).toBe("YF:AAPL");
  expect(server.mock.calls.some(([, opts]) => opts?.method === "PUT")).toBe(false);
});

it.each(["visible", "hidden", "paused", "edited"] as const)(
  "uses current tab visibility when a background account check completes (%s)", async scenario => {
    const backup = await import("@/lib/workspaceBackup");
    const restore = vi.spyOn(backup, "restoreWorkspace").mockImplementation(successfulRestore);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const metadata = { revision: 3, updatedAt: 300, device: "tablet" };
    const snapshot = createWorkspaceBackup();
    snapshot.chart.state.symbol = "YF:AAPL";
    const data = JSON.stringify(snapshot);
    const { pushWorkspace } = await import("@/lib/sync");
    useWorkspaceStore.getState().setTheme("dark");
    server.mockRejectedValueOnce(new Error("connection lost"));
    await pushWorkspace();
    useWorkspaceStore.getState().setTheme("light");
    let finish!: (response: Response) => void;
    server.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }))
      .mockImplementation(async () => Response.json({ ...metadata, data }));
    renderHook(useSync);
    window.dispatchEvent(new Event("online"));
    if (scenario !== "hidden") {
      hidden.mockReturnValue(false);
      document.dispatchEvent(new Event("visibilitychange"));
    }
    if (scenario === "paused") useAccountSyncStore.setState({ auto: false });
    if (scenario === "edited") useWorkspaceStore.getState().setTheme("dark");
    await act(async () => { finish(Response.json(metadata)); });
    expect(restore).toHaveBeenCalledTimes(scenario === "visible" ? 1 : 0);
    expect(useAccountSyncStore.getState().revision).toBe(scenario === "visible" ? 3 : 2);
    expect(server.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(1);
    if (scenario === "edited") expect(useAccountSyncStore.getState().status).toBe("conflict");
  },
);

it.each(["offline", "503", "401", "different", "paused", "stale", "malformed"] as const)(
  "rechecks an unverified competing save without overwriting either device (%s)", async scenario => {
    const { pushWorkspace, checkRemote } = await import("@/lib/sync");
    const remote = { revision: 3, updatedAt: 456, device: "tablet" };
    useWorkspaceStore.getState().setTheme("dark");
    const data = JSON.stringify(createWorkspaceBackup());
    if (scenario === "paused") {
      useAccountSyncStore.setState({ auto: false });
      server.mockResolvedValueOnce(Response.json(remote));
      await checkRemote();
      useAccountSyncStore.setState({ auto: true });
    } else {
      server.mockResolvedValueOnce(Response.json({ current: remote }, { status: 409 }));
      if (scenario === "offline") server.mockRejectedValueOnce(new Error("offline"));
      else if (scenario === "stale") server.mockResolvedValueOnce(Response.json({ ...remote, revision: 2, data }));
      else if (scenario === "malformed") server.mockResolvedValueOnce(Response.json({}));
      else server.mockResolvedValueOnce(Response.json({}, { status: scenario === "401" ? 401 : 503 }));
      expect(await pushWorkspace()).toBe(false);
      if (scenario === "401") expect(useAccountSyncStore.getState()).toMatchObject({ status: "error", failureStatus: 401 });
    }
    expect(useAccountSyncStore.getState()).toMatchObject({ revision: 2, remote });
    server.mockResolvedValueOnce(Response.json(remote)).mockResolvedValueOnce(Response.json({
      ...remote, data: scenario === "different" ? data.replace('"dark"', '"light"') : data,
    }));
    await checkRemote();
    expect(useAccountSyncStore.getState()).toMatchObject(scenario === "different"
      ? { revision: 2, status: "conflict" }
      : { revision: 3, status: "idle", syncedFingerprint: workspaceFingerprint() });
    expect(server.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(scenario === "paused" ? 0 : 1);
    expect(JSON.stringify(createWorkspaceBackup())).toBe(data);
  },
);

it("keeps the last saved revision on disk until the workspace write lock is acquired", async () => {
  const { pullWorkspace } = await import("@/lib/sync");
  const owner = await import("@/lib/alerts/browserOwnership");
  let rejectLock!: (reason: Error) => void;
  let locked!: () => void;
  const waiting = new Promise<void>(resolve => { locked = resolve; });
  vi.spyOn(owner, "editAlerts").mockImplementation(() => new Promise((_, reject) => {
    rejectLock = reject;
    locked();
  }));
  const store = useAccountSyncStore;
  const storageKey = store.persist.getOptions().name!;
  const pendingUpload = { id: "offline", baseRevision: 2, fingerprint: "local" };
  store.setState({ pendingUpload, lastSyncedAt: 123 });
  server.mockResolvedValueOnce(Response.json({ revision: 3, data: JSON.stringify(createWorkspaceBackup()) }));
  const pull = pullWorkspace();
  await waiting;
  const disk = JSON.parse(localStorage.getItem(storageKey)!).state;
  const status = store.getState().status;
  rejectLock(new Error("interrupted"));
  expect(await pull).toBe(false);
  expect(disk).toMatchObject({ revision: 2, adopt: false, lastSyncedAt: 123, pendingUpload });
  expect(status).toBe("syncing");
  expect(store.getState()).toMatchObject({ revision: 2, adopt: false, lastSyncedAt: 123, pendingUpload });
});

it("keeps the device label in this account's browser and includes it only on the next save", async () => {
  const { pushWorkspace } = await import("@/lib/sync");
  const { defaultDevice } = await import("@/stores/useSyncStore");
  useChartStore.setState({ syncOpen: true });
  const before = workspaceFingerprint();
  const dialog = render(createElement(SyncDialog));
  const input = dialog.getByLabelText("Gerätename für dieses Konto") as HTMLInputElement;
  expect(input.placeholder).toBe(defaultDevice());
  expect(input.maxLength).toBe(60);
  act(() => {
    fireEvent.change(input, { target: { value: "  Pad 7  " } });
    fireEvent.blur(input);
  });
  expect(input.value).toBe("Pad 7");
  const storageKey = useAccountSyncStore.persist.getOptions().name!;
  expect(JSON.parse(localStorage.getItem(storageKey)!).state.device).toBe("Pad 7");
  expect(workspaceFingerprint()).toBe(before);
  expect(server).not.toHaveBeenCalled();
  await act(async () => { await pushWorkspace(); });
  const sent = JSON.parse(String(server.mock.calls[0][1]?.body));
  expect(sent.device).toBe("Pad 7");
  expect(sent.data).not.toContain("Pad 7");
  expect(useAccountSyncStore.getState().remote?.device).toBe("Pad 7");
  fireEvent.change(input, { target: { value: "   " } });
  fireEvent.blur(input);
  expect(useAccountSyncStore.getState().device).toBe("");
  expect(dialog.getByText(defaultDevice())).toBeTruthy();
});

it.each(["poll", "upload"] as const)("rechecks a conflict after local edits converge with the same remote revision (%s)", async source => {
  const { pushWorkspace, checkRemote } = await import("@/lib/sync");
  const meta = { revision: 3, updatedAt: 456, device: "tablet" };
  useWorkspaceStore.getState().setTheme("dark");
  useChartStore.setState({ symbol: "YF:AAPL" });
  const data = JSON.stringify(createWorkspaceBackup());
  useChartStore.setState({ symbol: "YF:MSFT" });
  server.mockResolvedValueOnce(source === "upload" ? Response.json({ current: meta }, { status: 409 }) : Response.json(meta))
    .mockResolvedValueOnce(Response.json({ ...meta, data }));
  if (source === "upload") await pushWorkspace();
  else await checkRemote();
  expect(useAccountSyncStore.getState()).toMatchObject({ revision: 2, status: "conflict" });
  server.mockClear();
  for (let i = 0; i < 2; i++) {
    server.mockResolvedValueOnce(Response.json(meta));
    await checkRemote();
  }
  expect(server).toHaveBeenCalledTimes(2);
  useChartStore.setState({ symbol: "YF:AAPL" });
  server.mockResolvedValueOnce(Response.json(meta)).mockResolvedValueOnce(Response.json({ ...meta, data }));
  await checkRemote();
  expect(useAccountSyncStore.getState()).toMatchObject({ revision: 3, status: "idle", syncedFingerprint: workspaceFingerprint(data) });
  expect(server).toHaveBeenCalledTimes(4);
  expect(server.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
});

it.each([true, false])("compares paused account copies on explicit request without restoring or saving (identical=%s)", async identical => {
  const restore = vi.spyOn(await import("@/lib/workspaceBackup"), "restoreWorkspace").mockImplementation(successfulRestore);
  const remote = { revision: 3, updatedAt: 123, device: "Tablet" };
  useChartStore.setState({ syncOpen: true });
  const original = JSON.stringify(createWorkspaceBackup());
  useWorkspaceStore.getState().setTheme("dark");
  const local = JSON.stringify(createWorkspaceBackup());
  useAccountSyncStore.setState({ auto: false, status: "conflict", remote });
  server.mockResolvedValueOnce(Response.json(remote))
    .mockResolvedValueOnce(Response.json({ ...remote, data: identical ? local : original }));
  const dialog = render(createElement(SyncDialog));
  await act(async () => { fireEvent.click(dialog.getByRole("button", { name: "Prüfen" })); });
  expect(server.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([
    ["/api/sync?peek=1", "GET"], ["/api/sync", "GET"],
  ]);
  expect(restore).not.toHaveBeenCalled();
  expect(JSON.stringify(createWorkspaceBackup())).toBe(local);
  expect(useAccountSyncStore.getState()).toMatchObject(identical
    ? { auto: false, revision: 3, status: "idle", syncedFingerprint: workspaceFingerprint(local) }
    : { auto: false, revision: 2, status: "conflict" });
  expect(dialog.getByRole("status").textContent).toContain(identical ? "gespeichert" : "Änderungen");
});

it("updates the open paused dialog when another tab edits or reverts a shared watchlist", async () => {
  const { useWatchlistStore } = await import("@/stores/useWatchlistStore");
  useChartStore.setState({ syncOpen: true });
  useAccountSyncStore.setState({ auto: false });
  const dialog = render(createElement(SyncDialog));
  const status = dialog.getByRole("status");
  expect(status.textContent).toContain("gespeichert");
  const lists = useWatchlistStore.getState().lists;
  try {
    act(() => useWatchlistStore.setState({ lists: [...lists, { id: "second", name: "Tablet", symbols: ["YF:AAPL"] }] }));
    expect(status.textContent).toContain("pausiert");
  } finally {
    act(() => useWatchlistStore.setState({ lists }));
  }
  expect(status.textContent).toContain("gespeichert");
  expect(server).not.toHaveBeenCalled();
});

it("opens the sync dialog after a chart change without updating another component during render", () => {
  const errors = vi.spyOn(console, "error");
  function ActiveCell() {
    return useWorkspaceStore(state => state.cells[0]?.symbol);
  }
  render(createElement(ActiveCell));
  useChartStore.setState({ symbol: "YF:AAPL", syncOpen: true });
  render(createElement(SyncDialog));
  expect(errors.mock.calls.flat().map(String).join(" ")).not.toContain("Cannot update a component");
});
