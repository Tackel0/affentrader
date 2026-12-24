import {
  bybitMarket,
  hyperliquidDex,
  isSymbolId,
  providerOf,
  tickerOf,
} from "@/lib/symbolId";
import { binanceJson, ticker24h } from "@/lib/server/exchange";
import { yahooChart, yahooSpark } from "@/lib/server/yahoo";
import { info as hyperliquidInfo } from "@/lib/server/hyperliquid";
import { bybitTickers } from "@/lib/server/bybit";
import type { Prices } from "@/lib/trading/broker";

interface CachedPrice {
  price: number;
  at: number;
}

const priceCache = new Map<string, CachedPrice>();

function readCached(symbol: string, ttlMs: number, now: number): number | null {
  const hit = priceCache.get(symbol);
  if (hit && now - hit.at <= ttlMs && Number.isFinite(hit.price) && hit.price > 0) {
    return hit.price;
  }
  return null;
}

function storeCached(symbol: string, price: number, now: number) {
  if (Number.isFinite(price) && price > 0) {
    priceCache.set(symbol, { price, at: now });
  }
}

async function fetchKrakenPrice(pair: string, fetcher: typeof fetch): Promise<number | null> {
  const query = new URLSearchParams({ pair });
  const res = await fetcher(`https://api.kraken.com/0/public/Ticker?${query}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(6_000),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { result?: Record<string, { c?: [string, string] }> };
  const first = json.result ? Object.values(json.result)[0] : undefined;
  const parsed = Number(first?.c?.[0]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Fetches live server-verified prices for a batch of AffenTerminal symbol IDs.
 * Never trusts client prices. Supports Yahoo (stocks/ETFs/indices/FX), Binance,
 * Hyperliquid (main + builder dexes), Bybit, Kraken, and Alpaca (resolved via Yahoo ticker).
 */
export async function resolveChallengePrices(
  symbols: readonly string[],
  options: { ttlMs?: number; fetcher?: typeof fetch } = {},
): Promise<Prices> {
  const ttlMs = options.ttlMs ?? 12_000;
  const fetcher = options.fetcher ?? fetch;
  const now = Date.now();
  const out: Prices = {};
  const missing: string[] = [];

  for (const raw of symbols) {
    if (!isSymbolId(raw) || raw in out) continue;
    const cached = readCached(raw, ttlMs, now);
    if (cached !== null) {
      out[raw] = cached;
    } else if (!missing.includes(raw)) {
      missing.push(raw);
    }
  }

  if (missing.length === 0) return out;

  const yahooGroup: { symbol: string; ticker: string }[] = [];
  const binanceGroup: string[] = [];
  const hlGroup: { symbol: string; coin: string; dex: string }[] = [];
  const bybitSpot: { symbol: string; pair: string }[] = [];
  const bybitLinear: { symbol: string; pair: string }[] = [];
  const krakenGroup: { symbol: string; pair: string }[] = [];

  for (const sym of missing) {
    const provider = providerOf(sym);
    if (provider === "yahoo" || provider === "alpaca") {
      yahooGroup.push({ symbol: sym, ticker: tickerOf(sym) });
    } else if (provider === "binance") {
      binanceGroup.push(sym);
    } else if (provider === "hyperliquid") {
      const coin = tickerOf(sym);
      hlGroup.push({ symbol: sym, coin, dex: hyperliquidDex(coin) });
    } else if (provider === "bybit") {
      const m = bybitMarket(sym);
      if (m?.category === "spot") bybitSpot.push({ symbol: sym, pair: m.pair });
      else if (m?.category === "linear") bybitLinear.push({ symbol: sym, pair: m.pair });
    } else if (provider === "kraken") {
      krakenGroup.push({ symbol: sym, pair: tickerOf(sym) });
    }
  }

  const jobs: Promise<void>[] = [];

  if (yahooGroup.length > 0) {
    jobs.push(
      (async () => {
        const tickers = [...new Set(yahooGroup.map((g) => g.ticker))];
        try {
          const quotes = await yahooSpark(tickers, fetcher);
          for (const item of yahooGroup) {
            const q = quotes[item.ticker];
            if (q && Number.isFinite(q.price) && q.price > 0) {
              out[item.symbol] = q.price;
              storeCached(item.symbol, q.price, now);
            }
          }
        } catch {
          // fall through to per-symbol chart fallback below
        }
        const unresolved = yahooGroup.filter((g) => !(g.symbol in out));
        await Promise.all(
          unresolved.map(async (item) => {
            try {
              const nowSec = Math.floor(now / 1000);
              const chart = await yahooChart(
                {
                  ticker: item.ticker,
                  interval: "1d",
                  period1: nowSec - 7 * 86_400,
                  period2: nowSec,
                  extended: false,
                },
                fetcher,
              );
              const price = chart.meta.price || chart.bars.at(-1)?.close || 0;
              if (Number.isFinite(price) && price > 0) {
                out[item.symbol] = price;
                storeCached(item.symbol, price, now);
              }
            } catch {
              // ignore individual ticker fetch errors
            }
          }),
        );
      })(),
    );
  }

  if (binanceGroup.length > 0) {
    jobs.push(
      (async () => {
        try {
          if (binanceGroup.length === 1) {
            const sym = binanceGroup[0]!;
            const res = (await binanceJson(
              `/api/v3/ticker/price?symbol=${encodeURIComponent(sym)}`,
              fetcher,
            )) as { price?: string };
            const p = Number(res?.price);
            if (Number.isFinite(p) && p > 0) {
              out[sym] = p;
              storeCached(sym, p, now);
            }
          } else {
            const rows = await ticker24h(binanceGroup, fetcher);
            for (const row of rows) {
              const p = Number(row.lastPrice);
              if (Number.isFinite(p) && p > 0) {
                out[row.symbol] = p;
                storeCached(row.symbol, p, now);
              }
            }
          }
        } catch {
          // fallback per symbol so one unknown Binance pair does not break the batch
          await Promise.all(
            binanceGroup.map(async (sym) => {
              if (sym in out) return;
              try {
                const res = (await binanceJson(
                  `/api/v3/ticker/price?symbol=${encodeURIComponent(sym)}`,
                  fetcher,
                )) as { price?: string };
                const p = Number(res?.price);
                if (Number.isFinite(p) && p > 0) {
                  out[sym] = p;
                  storeCached(sym, p, now);
                }
              } catch {
                // ignore
              }
            }),
          );
        }
      })(),
    );
  }

  if (hlGroup.length > 0) {
    const dexes = [...new Set(hlGroup.map((item) => item.dex))];
    for (const dex of dexes) {
      jobs.push(
        (async () => {
          try {
            const body = dex ? { type: "allMids", dex } : { type: "allMids" };
            const mids = (await hyperliquidInfo(body, fetcher)) as Record<string, string>;
            for (const item of hlGroup) {
              if (item.dex !== dex) continue;
              const raw = mids?.[item.coin] ?? mids?.[item.coin.toUpperCase()];
              const p = Number(raw);
              if (Number.isFinite(p) && p > 0) {
                out[item.symbol] = p;
                storeCached(item.symbol, p, now);
              }
            }
          } catch {
            // ignore
          }
        })(),
      );
    }
  }

  if (bybitSpot.length > 0) {
    jobs.push(
      (async () => {
        try {
          const rows = await bybitTickers("spot", fetcher);
          const map = new Map(rows.map((r) => [r.pair, r.price]));
          for (const item of bybitSpot) {
            const p = map.get(item.pair);
            if (p && Number.isFinite(p) && p > 0) {
              out[item.symbol] = p;
              storeCached(item.symbol, p, now);
            }
          }
        } catch {
          // ignore
        }
      })(),
    );
  }

  if (bybitLinear.length > 0) {
    jobs.push(
      (async () => {
        try {
          const rows = await bybitTickers("linear", fetcher);
          const map = new Map(rows.map((r) => [r.pair, r.price]));
          for (const item of bybitLinear) {
            const p = map.get(item.pair);
            if (p && Number.isFinite(p) && p > 0) {
              out[item.symbol] = p;
              storeCached(item.symbol, p, now);
            }
          }
        } catch {
          // ignore
        }
      })(),
    );
  }

  if (krakenGroup.length > 0) {
    for (const item of krakenGroup) {
      jobs.push(
        (async () => {
          try {
            const p = await fetchKrakenPrice(item.pair, fetcher);
            if (p !== null) {
              out[item.symbol] = p;
              storeCached(item.symbol, p, now);
            }
          } catch {
            // ignore
          }
        })(),
      );
    }
  }

  await Promise.all(jobs);
  return out;
}

export function clearChallengePriceCache() {
  priceCache.clear();
}
