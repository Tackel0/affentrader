"use client";
import { useEffect, useState } from "react";
import { Cloud, Copy, RefreshCw } from "lucide-react";
import { useChartStore } from "@/stores/useChartStore";
import { defaultDevice, newSyncKey, useAccountSyncStore, useSyncStore } from "@/stores/useSyncStore";
import { checkRemote, deleteRemoteCopy, pullWorkspace, pushWorkspace } from "@/lib/sync";
import { downloadFile } from "@/lib/files";
import { createWorkspaceBackup, hasLegacyWorkspace, importLegacyWorkspace, subscribeWorkspace, workspaceFingerprint } from "@/lib/workspaceBackup";
import { workspaceProfile } from "@/lib/accountScope";
import { Modal } from "./ui";

const STATUS: Record<string, string> = {
  off: "Not syncing",
  idle: "Up to date",
  syncing: "Syncing…",
  conflict: "Both this device and another changed the workspace",
  offline: "Sync server unreachable",
  error: "Sync problem",
};

export function SyncDialog() {
  const open = useChartStore((s) => s.syncOpen);
  if (!open) return null;
  return <SyncDialogBody />;
}

function SyncDialogBody() {
  const keys = useSyncStore(), accountState = useAccountSyncStore();
  const signedIn = Boolean(workspaceProfile());
  const account = signedIn && !keys.key;
  const s = account ? accountState : keys;
  const [entry, setEntry] = useState("");
  const [reveal, setReveal] = useState(false);
  const [message, setMessage] = useState("");
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  useEffect(() => {
    // Capturing a changed chart can update its layout cell. Keep that work out of render.
    const refresh = () => setFingerprint(workspaceFingerprint());
    refresh();
    return subscribeWorkspace(refresh);
  }, []);
  const close = () => useChartStore.getState().set({ syncOpen: false });
  const dirty = Boolean((account || s.key) && fingerprint !== null && s.syncedFingerprint !== fingerprint);
  const needsLogin = account && s.status === "error" && s.failureStatus === 401;
  const behind = s.remote && s.remote.revision > s.revision;
  const accountCopy = account && s.remote?.revision ? [
    s.remote.device?.trim().replace(/\s+/g, " ") || "Anderes Gerät",
    s.remote.updatedAt > 0 && Number.isFinite(new Date(s.remote.updatedAt).getTime())
      ? new Date(s.remote.updatedAt).toLocaleString("de-DE") : "",
  ].filter(Boolean).join(" · ") : "";
  const connect = (key: string, fresh: boolean) => {
    keys.set({ key, revision: 0, syncedFingerprint: "", device: keys.device || defaultDevice(), status: "idle", error: "", remote: null });
    setMessage(fresh ? "Sync key created. Push this workspace, then enter the key on your other devices." : "");
    void checkRemote();
  };
  const run = async (task: () => Promise<boolean>, success: string) => {
    setMessage("");
    const ok = await task();
    if (ok) setMessage(success);
  };
  return (
    <Modal title="Sync across devices" onClose={close} className="small-modal sync-modal">
      <div className="form-body">
        {account && <>
          <p className="form-help">Dein Konto speichert Watchlists, Chart-Layouts, Zeichnungen, Paper-Trading-Positionen, Indikatorvorlagen, Pine-Entwürfe, Alerts, Setup-Journal und deine Challenge-Verknüpfung automatisch im Backend.</p>
          <div className={`sync-status ${s.status}`} role="status">{s.status === "conflict" ? "Es gibt Änderungen auf diesem Gerät und im Konto." : s.status === "syncing" ? "Workspace wird synchronisiert…" :
            s.status === "offline" ? "Keine Verbindung zum Konto." :
            needsLogin ? "Melde dich erneut mit demselben Konto an, um lokale Änderungen zu synchronisieren." :
            s.status === "error" ? "Synchronisierung fehlgeschlagen." :
            behind ? "Im Konto liegt eine neuere Kopie." :
            dirty && !s.auto ? "Automatik pausiert. Lokale Änderungen sind noch nicht im Konto gespeichert." :
            dirty ? "Lokale Änderungen warten auf die Synchronisierung." : "Workspace im Konto gespeichert."}</div>
          <label className="check-row"><input type="checkbox" checked={s.auto} onChange={event => s.set({ auto: event.target.checked })} /> Automatisch synchronisieren</label>
          {behind && accountCopy ? (
            <p className="form-help" style={{ overflowWrap: "anywhere" }}>Stand im Konto · <bdi>{accountCopy}</bdi></p>
          ) : s.lastSyncedAt > 0 && <p className="form-help">Zuletzt synchronisiert {new Date(s.lastSyncedAt).toLocaleString("de-DE")}</p>}
          {s.status === "conflict" && <p className="form-help">Die Kontokopie ersetzt deine lokalen Änderungen. Du kannst sie vorher als Datei sichern.</p>}
          <div className="sync-actions">
            {needsLogin && <a className="button small primary" href="/login?mode=account">Erneut anmelden</a>}
            {(s.status === "conflict" || s.status === "error" || s.status === "offline") && <button type="button" className="button small" onClick={() =>
              downloadFile("affentrader-workspace-lokal.json", JSON.stringify(createWorkspaceBackup(), null, 2))
            }>Lokale Kopie sichern</button>}
            <button type="button" className="button small" disabled={s.status === "syncing"} onClick={() => void run(() => checkRemote({ compareWhilePaused: true }).then(Boolean), "")}>Prüfen</button>
            {!needsLogin && <button type="button" className="button small" disabled={s.status === "syncing" || Boolean(behind)} onClick={() => void run(pushWorkspace, "")}>Jetzt speichern</button>}
            {!needsLogin && <button type="button" className="button small" disabled={s.status === "syncing" || !s.remote?.revision} onClick={() => {
              if (s.remote && window.confirm(`Den lokalen Workspace durch diese Kontokopie ersetzen?\n\n${accountCopy}`)) {
                void pullWorkspace({ confirmedAccountRevision: s.remote.revision });
              }
            }}>Kopie aus Konto laden</button>}
          </div>
          <details className="device-name">
            <summary>Dieses Gerät · <bdi>{s.device.trim() || defaultDevice()}</bdi></summary>
            <label>
              Gerätename für dieses Konto
              <input
                autoComplete="off"
                placeholder={defaultDevice()}
                maxLength={60}
                value={s.device}
                onChange={event => s.set({ device: event.target.value.trimStart() })}
                onBlur={event => {
                  const device = event.target.value.trim();
                  if (device !== s.device) s.set({ device });
                }}
              />
            </label>
            <p className="form-help">Der Name kennzeichnet die nächste Kontokopie aus diesem Browser. Leer lassen für den Standardnamen.</p>
          </details>
          {hasLegacyWorkspace() && <button type="button" className="button small" disabled={s.status === "syncing"} onClick={() => {
            if (window.confirm("Den bisherigen Workspace dieses Browsers in dein Konto übernehmen? Der aktuell geöffnete Workspace wird dabei ersetzt.")) {
              void importLegacyWorkspace().catch(error => setMessage(error instanceof Error ? error.message : "Der bisherige Workspace konnte nicht übernommen werden."));
            }
          }}>Bisherigen Browser-Workspace übernehmen</button>}
        </>}
        {!s.key ? (
          <details open={account ? undefined : true}>
            <summary>{account ? "Optional: Anonymer Sync-Schlüssel (ohne Konto)" : "Mit einem Schlüssel synchronisieren"}</summary>
            <p className="form-help">
              {account
                ? "Dein Konto synchronisiert bereits automatisch im Backend. Ein manueller Schlüssel ist nur für anonyme Browser ohne Anmeldung nötig."
                : "Der Schlüssel öffnet einen eigenen Synchronisierungsbereich im Backend. Alternativ kannst du ein kostenloses Konto für automatische Cloud-Synchronisierung erstellen."}
            </p>
            <button className="button primary" onClick={() => connect(newSyncKey(), true)}>
              <Cloud size={14} /> Create a sync key
            </button>
            <label>
              Or enter a key from another device
              <input
                aria-label="Sync key"
                type="password"
                autoComplete="off"
                placeholder="48-character key"
                value={entry}
                onChange={(e) => setEntry(e.target.value.trim().toLowerCase())}
              />
            </label>
            <button className="button" disabled={!/^[a-f0-9]{32,64}$/.test(entry)} onClick={() => connect(entry, false)}>
              Use this key
            </button>
          </details>
        ) : (
          <>
            <div className={`sync-status ${s.status}`}>
              <span className={`status-dot ${s.status === "idle" ? "" : "amber"}`} />
              {STATUS[s.status] ?? s.status}
              {behind ? " · a newer copy is waiting" : dirty ? " · local changes not pushed" : ""}
            </div>
            <label>
              Sync key
              <div className="key-row">
                <input readOnly aria-label="Your sync key" type={reveal ? "text" : "password"} value={s.key} />
                <button type="button" className="button small" onClick={() => setReveal(!reveal)}>
                  {reveal ? "Hide" : "Show"}
                </button>
                <button
                  type="button"
                  className="button small"
                  aria-label="Copy sync key"
                  onClick={() => {
                    void navigator.clipboard?.writeText(s.key);
                    setMessage("Key copied.");
                  }}
                >
                  <Copy size={12} />
                </button>
              </div>
            </label>
            <label>
              This device is called
              <input value={s.device} maxLength={60} onChange={(e) => s.set({ device: e.target.value })} />
            </label>
            <label className="check-row">
              <input type="checkbox" checked={s.auto} onChange={(e) => s.set({ auto: e.target.checked })} />
              Push my changes automatically
            </label>
            <p className="form-help">
              {s.remote?.revision
                ? `Server copy: revision ${s.remote.revision} from ${s.remote.device || "another device"} · ${new Date(s.remote.updatedAt).toLocaleString()}`
                : "The server has no copy yet."}
              {s.lastSyncedAt ? ` · last synced ${new Date(s.lastSyncedAt).toLocaleTimeString()}` : ""}
            </p>
            {s.status === "conflict" ? (
              <p className="error-message">
                Another device synced while you also made changes. Pull to take the server copy (your local changes on this device are replaced), or push to keep yours only after pulling once.
              </p>
            ) : null}
            <div className="sync-actions">
              <button className="button small" onClick={() => void run(() => checkRemote().then(Boolean), "Checked.")}>
                <RefreshCw size={12} /> Check
              </button>
              <button
                className="button small"
                disabled={s.status === "syncing" || Boolean(behind)}
                onClick={() => void run(pushWorkspace, "Pushed to the server.")}
              >
                Push now
              </button>
              <button
                className="button small"
                disabled={s.status === "syncing" || !s.remote?.revision}
                onClick={() => {
                  if (window.confirm("Replace this browser's workspace with the synced copy? The page reloads.")) void pullWorkspace();
                }}
              >
                Pull and reload
              </button>
            </div>
            <div className="sync-actions">
              <button
                className="link-button"
                onClick={() => {
                  if (window.confirm("Stop syncing on this device? Other devices keep their copies.")) {
                    if (signedIn) accountState.set({ auto: false, status: "off", remote: null });
                    keys.set({ key: "", revision: 0, syncedFingerprint: "", status: "off", remote: null });
                  }
                }}
              >
                Disconnect this device
              </button>
              <button
                className="link-button"
                onClick={() => {
                  if (window.confirm("Delete the copy stored on the server? Devices keep their local data.")) {
                    void deleteRemoteCopy().then(() => s.set({ revision: 0, remote: null }));
                  }
                }}
              >
                Delete server copy
              </button>
            </div>
          </>
        )}
        {s.error && !needsLogin ? <p className="error-message">{s.error}</p> : null}
        {message ? <p className="ticket-ok">{message}</p> : null}
      </div>
      <div className="modal-actions">
        <button className="button primary" onClick={close}>
          Done
        </button>
      </div>
    </Modal>
  );
}
