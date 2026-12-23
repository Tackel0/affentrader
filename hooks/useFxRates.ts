"use client";
import { useEffect, useSyncExternalStore } from "react";
import { FALLBACK_USD_RATES, type FxRatesSnapshot } from "@/lib/market/displayCurrency";

const CLIENT_TTL_MS = 15 * 60 * 1000;

let snapshot: FxRatesSnapshot = {
  base: "USD",
  rates: { ...FALLBACK_USD_RATES },
  updatedAt: "",
  source: "EZB",
  live: false,
};
let lastFetchAt = 0;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getFxRatesSnapshot(): FxRatesSnapshot {
  return snapshot;
}

async function refreshFxRates(force = false) {
  if (typeof window === "undefined") return;
  const now = Date.now();
  if (!force && snapshot.live && now - lastFetchAt < CLIENT_TTL_MS) return;
  if (inflight) return inflight;
  lastFetchAt = now;
  inflight = fetch("/api/fx-rates", { cache: "no-store" })
    .then((res) => (res.ok ? (res.json() as Promise<FxRatesSnapshot>) : null))
    .then((data) => {
      if (data?.rates?.EUR && Number.isFinite(data.rates.EUR)) {
        snapshot = data;
        emit();
      }
    })
    .catch(() => {
      // Keep previous/fallback rates silently when offline
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function useFxRates(): FxRatesSnapshot {
  const current = useSyncExternalStore(subscribe, getFxRatesSnapshot, getFxRatesSnapshot);
  useEffect(() => {
    void refreshFxRates(false);
  }, []);
  return current;
}
