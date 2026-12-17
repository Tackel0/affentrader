"use client";
import { useEffect } from "react";
import { useAccountSyncStore, useSyncStore } from "@/stores/useSyncStore";
import { useChartStore } from "@/stores/useChartStore";
import { checkRemote, pullWorkspace, pushWorkspace } from "@/lib/sync";
import { isPopout } from "@/lib/windowScope";
import { workspaceFingerprint } from "@/lib/workspaceBackup";
import { hadLocalAccountWorkspace, workspaceProfile } from "@/lib/accountScope";

const CHECK_MS = 30_000;
const CHANGE_MS = 10_000;

/**
 * Keeps this workspace in step with the sync server: it pushes local edits
 * when no other device has moved ahead, tells the user when a newer copy is
 * waiting, and never overwrites anything silently when both sides changed.
 */
export function useSync() {
  const key = useSyncStore((s) => s.key);
  useEffect(() => {
    const account = !key && Boolean(workspaceProfile());
    const store = account ? useAccountSyncStore : useSyncStore;
    if (!key && !account) {
      useSyncStore.getState().set({ status: "off", remote: null });
      return;
    }
    // One window syncs the shared workspace; pop-outs only follow it.
    if (isPopout()) return;
    let disposed = false, checking = false;
    let announced = 0;
    let retryAfterCheck = false;
    let resumeCount = 0;
    const initial = store.getState();
    // After a pull + reload, stores are synchronously hydrated from localStorage;
    // record the restored baseline immediately so early user edits are not swallowed.
    if (initial.adopt) initial.set({ adopt: false, syncedFingerprint: workspaceFingerprint() });
    // Store initialization writes defaults to localStorage even if the first
    // download fails. Remember their fingerprint across reloads for this account.
    if (account && !initial.revision && !initial.syncedFingerprint && !initial.initialFingerprint && !hadLocalAccountWorkspace())
      initial.set({ initialFingerprint: workspaceFingerprint() });
    const tick = async (background = false) => {
      const s = store.getState();
      if (disposed || checking || s.status === "syncing" || s.adopt || (document.hidden && !background)) return;
      // A reconnect may be the last opportunity to send edits before the OS suspends this tab.
      if (background && (!account || !s.auto || s.status === "conflict" ||
          (!s.pendingUpload && (!s.syncedFingerprint || s.syncedFingerprint === workspaceFingerprint())))) return;
      checking = true;
      const startedAtResume = resumeCount;
      try {
        const remote = await checkRemote();
        if (!remote || disposed) return;
        const state = store.getState();
        const fingerprint = workspaceFingerprint();
        const changed = state.syncedFingerprint !== fingerprint;
        // A return to the foreground during the request cannot start another
        // tick. Use this response instead of waiting for the next 30s poll.
        if (document.hidden || (background && startedAtResume === resumeCount)) {
          // Never reload a hidden workspace. Only write against a verified revision.
          if (account && state.auto && changed && state.status === "idle" && remote.revision === state.revision)
            await pushWorkspace(true);
          return;
        }
        const untouched = !changed || (state.revision === 0 && !state.syncedFingerprint && state.initialFingerprint === fingerprint);
        if (account && remote.revision > state.revision && untouched && state.auto) {
          await pullWorkspace({
            ifUnchanged: fingerprint,
            shouldContinue: () => !disposed && !document.hidden && store.getState().auto,
          });
          return;
        }
        if (remote.revision > state.revision && !changed && announced !== remote.revision) {
          announced = remote.revision;
          useChartStore.getState().toast("Neuere Workspace-Kopie", "Öffne die Synchronisierung, um den neueren Stand zu laden.", "info");
        }
        if (state.auto && changed && remote.revision === state.revision && state.status !== "conflict") await pushWorkspace();
      } finally {
        checking = false;
        if (retryAfterCheck) {
          retryAfterCheck = false;
          void tick(true);
        }
      }
    };
    const first = setTimeout(() => void tick(), account ? 150 : 3000);
    const stopResume = account ? store.subscribe((next, previous) => {
      if (next.auto && !previous.auto) void tick(document.hidden);
    }) : undefined;
    const remoteTimer = setInterval(() => void tick(), CHECK_MS);
    const saveChanges = (background: boolean) => {
      const s = store.getState();
      if (!s.auto || s.status !== "idle" || s.adopt || (!background && (checking || document.hidden))) return;
      if (s.remote?.revision === s.revision && s.syncedFingerprint !== workspaceFingerprint())
        void pushWorkspace(background);
    };
    // A brief outage can end without an online event. Recheck the server first,
    // with at most one extra foreground attempt per normal polling interval.
    let nextRetry = 0;
    const changeTimer = setInterval(() => {
      const s = store.getState();
      if (account && s.auto && !checking && !document.hidden && !s.adopt &&
          (s.status === "error" || s.status === "offline") && s.retryAt &&
          Date.now() >= Math.max(s.retryAt, nextRetry)) {
        nextRetry = Date.now() + CHECK_MS;
        void tick();
        return;
      }
      saveChanges(false);
    }, account ? 2000 : CHANGE_MS);
    let stopWaiting: (() => void) | undefined;
    const onHide = () => {
      if (!account || stopWaiting) return;
      const pending = store.getState();
      // A transient server failure need not cause an offline/online event.
      // Verify the revision again before retrying outstanding changes on hide.
      if (pending.status === "error" || pending.status === "offline") {
        void tick(true);
        return;
      }
      if (pending.status !== "syncing") {
        saveChanges(true);
        return;
      }
      if (!pending.auto || pending.adopt) return;
      // Hidden tabs skip the periodic save. Recheck once after the active upload,
      // using its acknowledged revision and fingerprint instead of racing it.
      stopWaiting = store.subscribe(next => {
        if (next.status === "syncing") return;
        stopWaiting?.();
        stopWaiting = undefined;
        if (disposed || !next.auto || next.adopt || useSyncStore.getState().key) return;
        if (next.status === "idle" && next.revision > pending.revision) saveChanges(true);
        // A PUT can fail after the tab was hidden. Only retry after checking
        // the upload ID, once the foreground tick has released its guard.
        if (next.pendingUpload && (next.status === "error" || next.status === "offline")) {
          if (checking) retryAfterCheck = true;
          else void tick(true);
        }
      });
    };
    const onVisibility = () => {
      if (document.hidden) return onHide();
      resumeCount++;
      void tick();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onHide);
    const onOnline = () => void tick(document.hidden);
    window.addEventListener("online", onOnline);
    return () => {
      disposed = true;
      stopResume?.();
      stopWaiting?.();
      clearTimeout(first);
      clearInterval(remoteTimer);
      clearInterval(changeTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("online", onOnline);
    };
  }, [key]);
}
