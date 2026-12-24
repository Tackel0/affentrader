"use client";
import { create } from "zustand";
import type { NewOrder } from "@/lib/trading/broker";
import type {
  ChallengeJoinResponse,
  ChallengeLeaderboardRow,
  ChallengeMeState,
  ChallengeMeta,
  ChallengeOrderAction,
  ChallengeOrderResponse,
  ChallengeSnapshot,
  ChallengeSummary,
} from "@/lib/challenge/types";

const STORAGE_KEY = "affentrader-wsb-challenge-session";

interface PersistedChallengeSession {
  token: string;
  redditUsername: string;
  tradingMode: "paper" | "challenge";
}

function readStoredSession(): PersistedChallengeSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedChallengeSession>;
    if (typeof parsed.token !== "string" || parsed.token.length < 16) return null;
    return {
      token: parsed.token,
      redditUsername: typeof parsed.redditUsername === "string" ? parsed.redditUsername : "",
      tradingMode: parsed.tradingMode === "challenge" ? "challenge" : "paper",
    };
  } catch {
    return null;
  }
}

function writeStoredSession(session: PersistedChallengeSession | null) {
  if (typeof window === "undefined") return;
  try {
    if (!session) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore storage quota errors
  }
}

export interface ChallengeStoreState {
  hydrated: boolean;
  token: string | null;
  redditUsername: string | null;
  tradingMode: "paper" | "challenge";
  challenge: ChallengeMeta | null;
  summary: ChallengeSummary | null;
  leaderboard: ChallengeLeaderboardRow[];
  me: ChallengeMeState | null;
  loading: boolean;
  submitting: boolean;
  error: string | null;
  hydrate: () => void;
  setTradingMode: (mode: "paper" | "challenge") => void;
  refresh: (options?: { silent?: boolean }) => Promise<ChallengeSnapshot | null>;
  join: (redditUsername: string) => Promise<{ ok: boolean; error?: string; restored?: boolean }>;
  restore: (token: string) => Promise<{ ok: boolean; error?: string }>;
  leaveLocal: () => void;
  executeAction: (
    action: ChallengeOrderAction,
  ) => Promise<{ ok: boolean; error?: string; response?: ChallengeOrderResponse }>;
  placeOrder: (
    order: NewOrder,
  ) => Promise<{ ok: boolean; error?: string; response?: ChallengeOrderResponse }>;
  closePosition: (
    symbol: string,
    quantity?: number,
  ) => Promise<{ ok: boolean; error?: string; response?: ChallengeOrderResponse }>;
  reversePosition: (
    symbol: string,
  ) => Promise<{ ok: boolean; error?: string; response?: ChallengeOrderResponse }>;
  cancelOrder: (
    orderId: string,
  ) => Promise<{ ok: boolean; error?: string; response?: ChallengeOrderResponse }>;
  cancelAll: (
    symbol?: string,
  ) => Promise<{ ok: boolean; error?: string; response?: ChallengeOrderResponse }>;
}

export const useChallengeStore = create<ChallengeStoreState>((set, get) => ({
  hydrated: false,
  token: null,
  redditUsername: null,
  tradingMode: "paper",
  challenge: null,
  summary: null,
  leaderboard: [],
  me: null,
  loading: false,
  submitting: false,
  error: null,

  hydrate: () => {
    if (get().hydrated) return;
    const saved = readStoredSession();
    if (saved) {
      set({
        hydrated: true,
        token: saved.token,
        redditUsername: saved.redditUsername || null,
        tradingMode: saved.tradingMode,
      });
    } else {
      set({ hydrated: true });
    }
  },

  setTradingMode: (mode) => {
    const state = get();
    const nextMode = mode === "challenge" && !state.token ? "paper" : mode;
    set({ tradingMode: nextMode });
    if (state.token) {
      writeStoredSession({
        token: state.token,
        redditUsername: state.redditUsername ?? state.me?.redditUsername ?? "",
        tradingMode: nextMode,
      });
    }
  },

  refresh: async (options = {}) => {
    if (!get().hydrated) get().hydrate();
    const token = get().token;
    if (!options.silent) set({ loading: true, error: null });
    try {
      const headers: HeadersInit = {};
      if (token) headers["x-challenge-token"] = token;
      const res = await fetch("/api/challenge", { headers, cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as Partial<ChallengeSnapshot> & {
        error?: string;
      };
      if (!res.ok) {
        const errMsg = data.error ?? "Leaderboard konnte nicht geladen werden.";
        set({ loading: false, error: errMsg });
        return null;
      }
      const snapshot = data as ChallengeSnapshot;
      const nextUsername = snapshot.me?.redditUsername ?? get().redditUsername;
      const tokenStillValid = Boolean(!token || snapshot.me);
      if (token && !tokenStillValid) {
        writeStoredSession(null);
      } else if (token && nextUsername) {
        writeStoredSession({
          token,
          redditUsername: nextUsername,
          tradingMode: get().tradingMode,
        });
      }
      set({
        challenge: snapshot.challenge,
        summary: snapshot.summary,
        leaderboard: snapshot.leaderboard,
        me: snapshot.me,
        token: tokenStillValid ? token : null,
        redditUsername: tokenStillValid ? nextUsername : null,
        tradingMode: tokenStillValid ? get().tradingMode : "paper",
        loading: false,
        error: null,
      });
      return snapshot;
    } catch {
      set({ loading: false, error: "Netzwerkfehler beim Laden des Leaderboards." });
      return null;
    }
  },

  join: async (redditUsername) => {
    set({ submitting: true, error: null });
    try {
      const res = await fetch("/api/challenge/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ redditUsername }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<ChallengeJoinResponse> & {
        error?: string;
      };
      if (!res.ok || !data.token || !data.me) {
        const errMsg = data.error ?? "Beitritt fehlgeschlagen.";
        set({ submitting: false, error: errMsg });
        return { ok: false, error: errMsg };
      }
      writeStoredSession({
        token: data.token,
        redditUsername: data.me.redditUsername,
        tradingMode: "challenge",
      });
      set({
        hydrated: true,
        token: data.token,
        redditUsername: data.me.redditUsername,
        tradingMode: "challenge",
        challenge: data.challenge ?? get().challenge,
        summary: data.summary ?? get().summary,
        leaderboard: data.leaderboard ?? get().leaderboard,
        me: data.me,
        submitting: false,
        error: null,
      });
      return { ok: true, restored: Boolean(data.restored) };
    } catch {
      const errMsg = "Netzwerkfehler beim Beitritt.";
      set({ submitting: false, error: errMsg });
      return { ok: false, error: errMsg };
    }
  },

  restore: async (token) => {
    set({ submitting: true, error: null });
    try {
      const res = await fetch("/api/challenge/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<ChallengeJoinResponse> & {
        error?: string;
      };
      if (!res.ok || !data.token || !data.me) {
        const errMsg = data.error ?? "Zugangs-Code ungültig.";
        set({ submitting: false, error: errMsg });
        return { ok: false, error: errMsg };
      }
      writeStoredSession({
        token: data.token,
        redditUsername: data.me.redditUsername,
        tradingMode: "challenge",
      });
      set({
        hydrated: true,
        token: data.token,
        redditUsername: data.me.redditUsername,
        tradingMode: "challenge",
        challenge: data.challenge ?? get().challenge,
        summary: data.summary ?? get().summary,
        leaderboard: data.leaderboard ?? get().leaderboard,
        me: data.me,
        submitting: false,
        error: null,
      });
      return { ok: true };
    } catch {
      const errMsg = "Netzwerkfehler beim Wiederherstellen.";
      set({ submitting: false, error: errMsg });
      return { ok: false, error: errMsg };
    }
  },

  leaveLocal: () => {
    writeStoredSession(null);
    set({
      token: null,
      redditUsername: null,
      tradingMode: "paper",
      me: null,
      error: null,
    });
  },

  executeAction: async (action) => {
    const token = get().token;
    if (!token) {
      return { ok: false, error: "Bitte zuerst mit deinem Reddit-Usernamen teilnehmen." };
    }
    set({ submitting: true, error: null });
    try {
      const res = await fetch("/api/challenge/order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-challenge-token": token,
        },
        body: JSON.stringify(action),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<ChallengeOrderResponse> & {
        error?: string;
      };
      if (data.me) {
        set({
          me: data.me,
          summary: data.summary ?? get().summary,
          leaderboard: data.leaderboard ?? get().leaderboard,
        });
      }
      set({ submitting: false });
      if (!res.ok || data.ok === false) {
        const errMsg = data.message ?? data.error ?? "Order wurde abgelehnt.";
        set({ error: errMsg });
        return {
          ok: false,
          error: errMsg,
          response: data.me ? (data as ChallengeOrderResponse) : undefined,
        };
      }
      return { ok: true, response: data as ChallengeOrderResponse };
    } catch {
      const errMsg = "Netzwerkfehler bei der Challenge-Order.";
      set({ submitting: false, error: errMsg });
      return { ok: false, error: errMsg };
    }
  },

  placeOrder: (order) => get().executeAction({ action: "place", order }),
  closePosition: (symbol, quantity) => get().executeAction({ action: "close", symbol, quantity }),
  reversePosition: (symbol) => get().executeAction({ action: "reverse", symbol }),
  cancelOrder: (orderId) => get().executeAction({ action: "cancel", orderId }),
  cancelAll: (symbol) => get().executeAction({ action: "cancelAll", symbol }),
}));
