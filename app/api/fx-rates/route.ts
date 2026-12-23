import { NextResponse } from "next/server";
import { FALLBACK_USD_RATES, type CurrencyCode, type FxRatesSnapshot } from "@/lib/market/displayCurrency";

export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 15 * 60 * 1000;

let cached: { expiresAt: number; payload: FxRatesSnapshot } | null = null;
let inflight: Promise<FxRatesSnapshot> | null = null;

function sanitizeRates(raw: Record<string, unknown> | undefined): Record<CurrencyCode, number> | null {
  if (!raw) return null;
  const eur = Number(raw.EUR);
  const chf = Number(raw.CHF);
  const gbp = Number(raw.GBP);
  const jpy = Number(raw.JPY);
  if (
    !Number.isFinite(eur) || eur <= 0 ||
    !Number.isFinite(chf) || chf <= 0 ||
    !Number.isFinite(gbp) || gbp <= 0 ||
    !Number.isFinite(jpy) || jpy <= 0
  ) {
    return null;
  }
  return { USD: 1, EUR: eur, CHF: chf, GBP: gbp, JPY: jpy };
}

async function fetchLiveFxRates(): Promise<FxRatesSnapshot> {
  // Primary: official ECB reference rates via Frankfurter (free, open-source, no API key)
  try {
    const res = await fetch(
      "https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP,CHF,JPY",
      {
        headers: { accept: "application/json", "user-agent": "AffenTerminal/2.0" },
        signal: AbortSignal.timeout(5_000),
        cache: "no-store",
      },
    );
    if (res.ok) {
      const data = (await res.json()) as { date?: string; rates?: Record<string, unknown> };
      const rates = sanitizeRates(data.rates);
      if (rates) {
        return {
          base: "USD",
          rates,
          updatedAt: data.date ? `${data.date}T16:00:00Z` : new Date().toISOString(),
          source: "EZB (Frankfurter)",
          live: true,
        };
      }
    }
  } catch {
    // Fall through to secondary open FX feed
  }

  // Secondary fallback: open.er-api.com (free public FX reference rates)
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", {
      headers: { accept: "application/json", "user-agent": "AffenTerminal/2.0" },
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { time_last_update_utc?: string; rates?: Record<string, unknown> };
      const rates = sanitizeRates(data.rates);
      if (rates) {
        return {
          base: "USD",
          rates,
          updatedAt: data.time_last_update_utc ? new Date(data.time_last_update_utc).toISOString() : new Date().toISOString(),
          source: "ExchangeRate-API",
          live: true,
        };
      }
    }
  } catch {
    // Fall through to cached/static fallback
  }

  if (cached) return cached.payload;
  return {
    base: "USD",
    rates: { ...FALLBACK_USD_RATES },
    updatedAt: new Date().toISOString(),
    source: "Fallback",
    live: false,
  };
}

export async function GET() {
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(cached.payload, {
      headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=900" },
    });
  }
  if (!inflight) {
    inflight = fetchLiveFxRates().finally(() => {
      inflight = null;
    });
  }
  const payload = await inflight;
  if (payload.live) {
    cached = { expiresAt: now + CACHE_TTL_MS, payload };
  }
  return NextResponse.json(payload, {
    headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=900" },
  });
}
