"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { accountScopedName } from "@/lib/accountScope";

export interface RemoteInfo {
  /** Hint for rechecking a conflict. Only a full byte comparison confirms equality. */
  copyFingerprint?: string;
  revision: number;
  updatedAt: number;
  device: string;
}

interface SyncState {
  /** Secret that names this sync space; shared by typing it on another device. */
  key: string;
  /** Revision this browser last pushed or pulled. */
  revision: number;
  /** Fingerprint of the workspace at that moment, to tell local edits apart. */
  syncedFingerprint: string;
  /** Untouched first-run defaults until the first account revision is confirmed. */
  initialFingerprint?: string;
  /** Account upload awaiting confirmation, including across a page reload. */
  pendingUpload?: { id: string; baseRevision: number; fingerprint: string };
  device: string;
  auto: boolean;
  /** Set right after a pull: the next start adopts the restored workspace as the synced baseline. */
  adopt: boolean;
  lastSyncedAt: number;
  status: "off" | "idle" | "syncing" | "conflict" | "offline" | "error";
  remote: RemoteInfo | null;
  error: string;
  /** Earliest foreground retry for a transient failure. Never persisted. */
  retryAt?: number;
  /** Last HTTP failure while in error state, scoped to this tab. */
  failureStatus?: number;
  set: (patch: Partial<Omit<SyncState, "set">>) => void;
}

export function defaultDevice(): string {
  if (typeof navigator === "undefined") return "browser";
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${browser} on ${os}`;
}

const makeSyncStore = (name: string) => create<SyncState>()(
  persist(
    (set) => ({
      key: "",
      revision: 0,
      syncedFingerprint: "",
      device: "",
      auto: true,
      adopt: false,
      lastSyncedAt: 0,
      status: "off",
      remote: null,
      error: "",
      set,
    }),
    {
      name: accountScopedName(name),
      merge: (persisted, current) => {
        const saved = persisted as Partial<SyncState> | undefined;
        // Chart and layout are per-window. Rehydrating on a storage event must
        // not acknowledge another tab's upload against this window's chart.
        // Only a fresh store may adopt the full persisted account baseline.
        if (name === "affentrader-account-sync-v1" &&
            (current.status !== "off" || current.revision || current.initialFingerprint || current.syncedFingerprint || current.pendingUpload)) {
          return {
            ...current,
            auto: typeof saved?.auto === "boolean" ? saved.auto : current.auto,
            device: typeof saved?.device === "string" ? saved.device : current.device,
          };
        }
        return { ...current, ...saved };
      },
      partialize: (s) => ({
        key: s.key,
        revision: s.revision,
        syncedFingerprint: s.syncedFingerprint,
        initialFingerprint: s.revision === 0 ? s.initialFingerprint : undefined,
        pendingUpload: s.pendingUpload,
        device: s.device,
        auto: s.auto,
        adopt: s.adopt,
        lastSyncedAt: s.lastSyncedAt,
      }),
    },
  ),
);

export const useSyncStore = makeSyncStore("affentrader-sync-v1");
export const useAccountSyncStore = makeSyncStore("affentrader-account-sync-v1");

export function newSyncKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
