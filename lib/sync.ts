"use client";
import { defaultDevice, useAccountSyncStore, useSyncStore, type RemoteInfo } from "@/stores/useSyncStore";
import { isPopout } from "@/lib/windowScope";
import { ACCOUNT_SCOPE_HEADER, hadLocalAccountWorkspace, readWorkspaceProfile, workspaceProfile } from "@/lib/accountScope";
import {
  createWorkspaceBackup,
  workspaceFingerprint,
} from "@/lib/workspaceBackup";

interface PullResponse extends RemoteInfo {
  uploadId?: string;
  data: string | null;
  error?: string;
  current?: RemoteInfo;
}

function connection() {
  const profile = workspaceProfile();
  if (profile !== readWorkspaceProfile()) return null;
  const key = useSyncStore.getState().key;
  if (key) return { store: useSyncStore, header: "x-affentrader-sync", value: key };
  return profile ? { store: useAccountSyncStore, header: ACCOUNT_SCOPE_HEADER, value: profile } : null;
}

const active = (target: NonNullable<ReturnType<typeof connection>>) => {
  const current = connection();
  return current?.store === target.store && current.value === target.value;
};

async function call(
  target: NonNullable<ReturnType<typeof connection>>,
  init: RequestInit & { query?: string } = {},
): Promise<{ status: number; body: PullResponse }> {
  const response = await fetch(`/api/sync${init.query ?? ""}`, {
    ...init,
    headers: { ...(init.body ? { "content-type": "application/json" } : {}), [target.header]: target.value },
    signal: AbortSignal.timeout(30_000),
  });
  return { status: response.status, body: (await response.json().catch(() => ({}))) as PullResponse };
}

function fail(target: NonNullable<ReturnType<typeof connection>>, message: string, status: "offline" | "error" = "error", failureStatus?: number) {
  const transient = status === "offline" || (failureStatus !== undefined && failureStatus >= 500 && failureStatus < 600);
  if (active(target)) target.store.getState().set({
    status, error: message, failureStatus,
    retryAt: transient && target.store === useAccountSyncStore ? Date.now() + 3000 : undefined,
  });
}

/** Check the revision and compare possible account conflicts without applying the copy. */
export async function checkRemote({ compareWhilePaused = false }: { compareWhilePaused?: boolean } = {}): Promise<RemoteInfo | null> {
  const target = connection();
  if (!target) return null;
  const state = target.store.getState();
  try {
    const { status, body } = await call(target, { query: "?peek=1" });
    const current = target.store.getState();
    // A delayed peek must not overwrite a new connection or an in-flight upload.
    if (!active(target) || current.revision !== state.revision || current.status === "syncing") return null;
    if (status !== 200) {
      fail(target, body.error ?? `Server responded with HTTP ${status}`, "error", status);
      return null;
    }
    if (!Number.isSafeInteger(body.revision) || body.revision < 0) {
      fail(target, "Die Serverantwort enthält keinen gültigen Speicherstand.");
      return null;
    }
    const remote: RemoteInfo = { revision: body.revision, updatedAt: body.updatedAt, device: body.device };
    // Recover the exact baseline of a committed upload whose response was lost.
    // Newer edits (even a revert to the previous baseline) must stay local and dirty.
    const pending = current.pendingUpload;
    if (target.store === useAccountSyncStore && pending && pending.id === body.uploadId &&
        pending.baseRevision === current.revision && remote.revision === current.revision + 1) {
      current.set({ remote, revision: remote.revision, syncedFingerprint: pending.fingerprint,
        pendingUpload: undefined, lastSyncedAt: remote.updatedAt, status: "idle", error: "" });
      return remote;
    }
    const baseline = current.syncedFingerprint ||
      (target.store === useAccountSyncStore && current.revision === 0 ? current.initialFingerprint : undefined);
    const conflicting = remote.revision > current.revision && baseline !== workspaceFingerprint();
    // The local workspace can converge later while the remote revision stays fixed.
    // Skip downloading known differences, but verify possible matches byte for byte.
    if (current.remote?.revision === remote.revision && current.remote.copyFingerprint)
      remote.copyFingerprint = current.remote.copyFingerprint;
    // A hidden tab may receive shared watchlist edits across multiple revisions.
    // As with a lost keepalive response, acknowledge only identical bytes at this revision.
    if (conflicting && target.store === useAccountSyncStore && (current.auto || compareWhilePaused) &&
        (current.revision || hadLocalAccountWorkspace()) &&
        (!remote.copyFingerprint || remote.copyFingerprint === workspaceFingerprint())) {
      const copy = await call(target);
      const latest = target.store.getState();
      if (!active(target) || latest.revision !== state.revision || latest.status === "syncing" || latest.adopt) return null;
      // An unavailable copy is not evidence of divergent edits. Leave the
      // revision unexamined so the next check can compare it again.
      if (copy.status !== 200) {
        fail(target, copy.body.error ?? `Server responded with HTTP ${copy.status}`, "error", copy.status);
        return null;
      }
      const data = copy.body.revision === remote.revision && typeof copy.body.data === "string" ? copy.body.data : null;
      remote.copyFingerprint = data ? workspaceFingerprint(data) : undefined;
      if (data && data === JSON.stringify(createWorkspaceBackup())) {
        latest.set({ remote, pendingUpload: undefined, revision: remote.revision, syncedFingerprint: remote.copyFingerprint,
          lastSyncedAt: remote.updatedAt, status: "idle", error: "" });
        return remote;
      }
    }
    target.store.getState().set({
      remote,
      error: "",
      status: conflicting ? "conflict" : "idle",
    });
    return remote;
  } catch {
    const current = target.store.getState();
    if (!active(target) || current.revision !== state.revision || current.status === "syncing") return null;
    fail(target, "The sync server is unreachable.", "offline");
    return null;
  }
}

/** Upload this workspace. Returns false when another device was ahead. */
export async function pushWorkspace(background = false): Promise<boolean> {
  const target = connection();
  if (!target) return false;
  let state = target.store.getState();
  if (state.status === "syncing" || state.adopt) return false;
  // A manual retry can precede the online event. Keep the previous upload ID
  // until the server confirms which revision the retry should build on.
  if (target.store === useAccountSyncStore && state.pendingUpload && state.status !== "idle") {
    const remote = await checkRemote();
    if (!remote || !active(target)) return false;
    state = target.store.getState();
    if (state.status !== "idle" || state.adopt || remote.revision !== state.revision) return false;
    if (state.syncedFingerprint === workspaceFingerprint()) return true;
  }
  state.set({ status: "syncing", error: "" });
  try {
    // The baseline must describe the bytes sent, not edits made while awaiting HTTP.
    const data = JSON.stringify(createWorkspaceBackup());
    const fingerprint = workspaceFingerprint(data);
    const uploadId = target.store === useAccountSyncStore
      ? Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("")
      : undefined;
    if (uploadId) state.set({ pendingUpload: { id: uploadId, baseRevision: state.revision, fingerprint } });
    const payload = JSON.stringify({ data, uploadId, baseRevision: state.revision, device: state.device || defaultDevice() });
    const { status, body } = await call(target, {
      method: "PUT",
      body: payload,
      // Fetch rejects keepalive bodies over 64 KiB, including JSON escaping.
      keepalive: background && new TextEncoder().encode(payload).byteLength <= 65536,
    });
    if (!active(target)) return false;
    if (status === 409) {
      if (uploadId) state.set({ pendingUpload: undefined });
      // Another session may have saved exactly this snapshot before our PUT arrived.
      // Compare the submitted bytes so intervening local changes remain unsynced.
      if (target.store === useAccountSyncStore && body.current && body.current.revision > state.revision) {
        const copy = await call(target).catch(() => null);
        const current = target.store.getState();
        if (!active(target) || current.revision !== state.revision || current.status !== "syncing") return false;
        // A failed or stale comparison is not evidence that the two copies differ.
        // Keep the newer revision visible and let the next check compare it again.
        if (copy?.status !== 200 || copy.body.revision !== body.current.revision || typeof copy.body.data !== "string" || !copy.body.data) {
          current.set({ status: "conflict", remote: body.current });
          if (copy?.status === 401) fail(target, "Die Anmeldung ist abgelaufen.", "error", 401);
          return false;
        }
        if (copy.body.data === data) {
          current.set({ status: "idle", revision: body.current.revision, remote: body.current,
            syncedFingerprint: fingerprint, lastSyncedAt: body.current.updatedAt, error: "" });
          return true;
        }
        current.set({ status: "conflict", remote: { ...body.current, copyFingerprint: workspaceFingerprint(copy.body.data) } });
        return false;
      }
      target.store.getState().set({ status: "conflict", remote: body.current ?? null });
      return false;
    }
    if (status !== 200) {
      fail(target, body.error ?? `Server responded with HTTP ${status}`, "error", status);
      return false;
    }
    if (uploadId && body.revision !== state.revision + 1) {
      fail(target, "Der Server hat den Speicherstand nicht bestätigt.");
      return false;
    }
    target.store.getState().set({
      revision: body.revision,
      syncedFingerprint: fingerprint,
      pendingUpload: undefined,
      lastSyncedAt: Date.now(),
      status: "idle",
      remote: { revision: body.revision, updatedAt: body.updatedAt, device: state.device || defaultDevice() },
    });
    return true;
  } catch {
    if (!active(target)) return false;
    fail(target, "The sync server is unreachable.", "offline");
    return false;
  }
}

/** Give pending account edits time to reach the server before logout revokes the session. */
export async function saveBeforeLogout(): Promise<void> {
  const target = connection();
  if (target?.store !== useAccountSyncStore || isPopout()) return;
  const store = target.store;
  if (!store.getState().auto || store.getState().adopt) return;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe: (() => void) | undefined;
  let expired = false;
  const save = async () => {
    while (!expired && active(target)) {
      const s = store.getState();
      if (!s.auto || s.adopt || s.status === "conflict") return;
      if (s.status === "syncing") {
        await new Promise<void>(resolve => {
          unsubscribe = store.subscribe(next => {
            if (next.status === "syncing") return;
            unsubscribe?.();
            unsubscribe = undefined;
            resolve();
          });
        });
        continue;
      }
      // A lost acknowledgement can matter even when the user reverted the edit.
      const changed = s.syncedFingerprint !== workspaceFingerprint();
      if (!changed && !s.pendingUpload) return;
      // A failed peek leaves cached remote metadata behind. Verify it before saving.
      if (!s.remote || s.status === "offline" || s.status === "error") {
        if (!await checkRemote()) return;
        continue;
      }
      if (!changed || s.status !== "idle" || s.remote.revision !== s.revision) return;
      // The menu remains interactive during upload. Only follow up on confirmed writes.
      if (!await pushWorkspace(true)) return;
    }
  };
  try {
    await Promise.race([save(), new Promise<void>(resolve => {
      timeout = setTimeout(() => { expired = true; resolve(); }, 3000);
    })]);
  } finally {
    clearTimeout(timeout);
    unsubscribe?.();
  }
}

/** Download the server's copy and replace this browser's workspace with it. */
export async function pullWorkspace({
  ifUnchanged = workspaceFingerprint(), shouldContinue = () => true, confirmedAccountRevision,
}: {
  ifUnchanged?: string;
  shouldContinue?: () => boolean;
  confirmedAccountRevision?: number;
} = {}): Promise<boolean> {
  const target = connection();
  if (!target) return false;
  const state = target.store.getState();
  if (state.status === "syncing") return false;
  state.set({ status: "syncing", error: "" });
  const cancelled = () => {
    if (!active(target)) return true;
    if (shouldContinue()) return false;
    target.store.getState().set({ status: "idle", error: "" });
    return true;
  };
  try {
    const { status, body } = await call(target);
    if (cancelled()) return false;
    if (status !== 200) {
      fail(target, body.error ?? `Server responded with HTTP ${status}`, "error", status);
      return false;
    }
    if (!body.data) {
      fail(target, "Der Server hat noch keine Kopie dieses Workspace.");
      return false;
    }
    // The download may come from a replica behind the revision we just checked.
    if (target.store === useAccountSyncStore && (!Number.isSafeInteger(body.revision) ||
        body.revision < Math.max(1, state.revision, state.remote?.revision ?? 0))) {
      fail(target, "Die Kontokopie ist veraltet oder ungültig. Bitte erneut prüfen.");
      return false;
    }
    // A manual confirmation applies only to the copy the user reviewed.
    if (confirmedAccountRevision !== undefined && target.store === useAccountSyncStore && body.revision !== confirmedAccountRevision) {
      state.set({
        remote: { revision: body.revision, device: body.device, updatedAt: body.updatedAt },
        status: state.syncedFingerprint === workspaceFingerprint() ? "idle" : "conflict",
        error: "Die Kontokopie hat sich inzwischen geändert. Bitte prüfe den neuen Stand vor dem Laden.",
      });
      return false;
    }
    const parsed = body.data;
    const revision = body.revision;
    const set = target.store.getState().set;
    let validated: import("@/lib/workspace").WorkspaceBackup;
    try {
      const { parseWorkspace } = await import("@/lib/workspace");
      validated = parseWorkspace(parsed);
    } catch (error) {
      fail(target, `Die gespeicherte Kopie ist ungültig: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
    if (cancelled()) return false;
    if (workspaceFingerprint() !== ifUnchanged) {
      set({ status: "conflict", remote: { revision, updatedAt: body.updatedAt, device: body.device } });
      return false;
    }
    const { restoreWorkspace } = await import("@/lib/workspaceBackup");
    await restoreWorkspace(
      validated,
      () => active(target) && shouldContinue() && workspaceFingerprint() === ifUnchanged,
      () => set({ revision, pendingUpload: undefined, lastSyncedAt: Date.now(), adopt: true, status: "idle", error: "" }),
    );
    return true;
  } catch (error) {
    if (active(target) && target.store.getState().adopt) target.store.getState().set({ adopt: false, revision: state.revision, pendingUpload: state.pendingUpload, lastSyncedAt: state.lastSyncedAt });
    if (cancelled()) return false;
    fail(target, error instanceof Error ? error.message : String(error));
    return false;
  }
}

export async function deleteRemoteCopy(): Promise<void> {
  const target = connection();
  if (target?.header === "x-affentrader-sync") await call(target, { method: "DELETE" }).catch(() => undefined);
}
