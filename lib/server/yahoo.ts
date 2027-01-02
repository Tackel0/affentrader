import type { OHLCV } from "@/types/trading";
import type {
  YahooChart,
  YahooQuote,
  YahooSearchHit,
} from "@/lib/market/yahoo";
import { POPULAR, POPULAR_BY_EXCHANGE } from "@/lib/markets";
import { expandSearchAliases } from "@/lib/market/symbolAliases";
import { resolveUsFallbackTicker } from "@/lib/market/euToUsFallback";
import { IEX_TICKER, instrumentType, isYahooTicker, type InstrumentType } from "@/lib/symbolId";
import {
  clearTwelveDataCache,
  TwelveDataError,
  twelveDataChart,
  twelveDataQuotes,
  twelveDataSearch,
  validTwelveDataKey,
} from "./twelvedata";

export const YAHOO_INTERVALS = [
  "1m",
  "2m",
  "5m",
  "15m",
  "30m",
  "60m",
  "90m",
  "1h",
  "1d",
  "5d",
  "1wk",
  "1mo",
  "3mo",
];
const MAX_SPAN_SECONDS = 60 * 365 * 86_400;

export interface EquityByokContext {
  twelveDataKey?: string;
  alpacaKey?: string;
  alpacaSecret?: string;
}

export class YahooValidationError extends Error {}

export class ByokRequiredError extends Error {
  readonly byokRequired = true;
  constructor(
    message = "Für klassische Börsen-Aktien & Indizes bitte kostenlosen Twelve-Data- oder Alpaca-Key verbinden (Menü → Market data connections) oder eine tokenisierte Aktie ohne Key öffnen.",
  ) {
    super(message);
  }
}

export function clearYahooCache() {
  clearTwelveDataCache();
}

export interface ChartRequest {
  ticker: string;
  interval: string;
  period1: number;
  period2: number;
  extended: boolean;
}

export function validateChartRequest(r: ChartRequest, now = Date.now() / 1000): void {
  if (!isYahooTicker(r.ticker)) throw new YahooValidationError("Invalid symbol.");
  if (!YAHOO_INTERVALS.includes(r.interval)) throw new YahooValidationError("Unsupported interval.");
  if (!Number.isFinite(r.period1) || !Number.isFinite(r.period2) || r.period1 < 0 || r.period2 <= r.period1)
    throw new YahooValidationError("Invalid time window.");
  if (r.period2 - r.period1 > MAX_SPAN_SECONDS) throw new YahooValidationError("Time window is too long.");
  if (r.period2 > now + 2 * 86_400) throw new YahooValidationError("Time window is in the future.");
}

function alpacaInterval(interval: string): string {
  switch (interval) {
    case "1m":
      return "1Min";
    case "2m":
    case "5m":
      return "5Min";
    case "15m":
      return "15Min";
    case "30m":
      return "30Min";
    case "60m":
    case "90m":
    case "1h":
      return "1Hour";
    case "1wk":
      return "1Week";
    case "1mo":
    case "3mo":
      return "1Month";
    default:
      return "1Day";
  }
}

async function fetchAlpacaByokChart(
  r: ChartRequest,
  alpacaKey: string,
  alpacaSecret: string,
  fetcher: typeof fetch,
): Promise<YahooChart> {
  const ticker = r.ticker.trim().toUpperCase();
  const params = new URLSearchParams({
    timeframe: alpacaInterval(r.interval),
    start: new Date(Math.max(0, r.period1) * 1000).toISOString(),
    end: new Date(Math.max(0, r.period2) * 1000).toISOString(),
    limit: "10000",
    feed: "iex",
    adjustment: "raw",
  });
  const res = await fetcher(
    `https://data.alpaca.markets/v2/stocks/${encodeURIComponent(ticker)}/bars?${params.toString()}`,
    {
      headers: {
        "APCA-API-KEY-ID": alpacaKey.trim(),
        "APCA-API-SECRET-KEY": alpacaSecret.trim(),
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    },
  );
  if (!res.ok) {
    throw new Error(`Alpaca Market Data HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    bars?: Array<{ t: string; o: number; h: number; l: number; c: number; v: number }>;
  };
  const bars: OHLCV[] = [];
  for (const b of json.bars ?? []) {
    const time = Date.parse(b.t);
    if (!Number.isFinite(time) || !Number.isFinite(b.c)) continue;
    bars.push({
      time,
      open: b.o,
      high: b.h,
      low: b.l,
      close: b.c,
      volume: Number.isFinite(b.v) ? b.v : 0,
    });
  }
  bars.sort((a, b) => a.time - b.time);
  const last = bars.at(-1);
  const prev = bars.length >= 2 ? bars[bars.length - 2] : last;
  return {
    meta: {
      symbol: ticker,
      name: ticker,
      exchange: "Alpaca IEX",
      currency: "USD",
      type: instrumentType("EQUITY"),
      timezone: "America/New_York",
      price: last?.close ?? Number.NaN,
      previousClose: prev?.close ?? Number.NaN,
      dayHigh: last?.high ?? Number.NaN,
      dayLow: last?.low ?? Number.NaN,
      volume: last?.volume ?? 0,
      time: last?.time ?? Date.now(),
      gmtOffset: 0,
    },
    bars,
    adjClose: bars.map(() => null),
    events: { dividends: [], splits: [] },
  };
}

function resolveByok(byok?: EquityByokContext): EquityByokContext {
  const envTd = process.env.AFFENTRADER_TWELVEDATA_API_KEY?.trim() || undefined;
  return {
    twelveDataKey: byok?.twelveDataKey?.trim() || envTd,
    alpacaKey: byok?.alpacaKey?.trim() || undefined,
    alpacaSecret: byok?.alpacaSecret?.trim() || undefined,
  };
}

/**
 * Loads non-tokenized equity / index / FX bars strictly via legal user BYOK keys
 * (Twelve Data for global/EU/US or Alpaca IEX for US stocks). Unlicensed Yahoo Finance
 * scraping has been completely removed.
 */
const chartInflight = new Map<string, Promise<YahooChart>>();

export async function yahooChart(
  r: ChartRequest,
  fetcher: typeof fetch = fetch,
  byok?: EquityByokContext,
): Promise<YahooChart> {
  validateChartRequest(r);
  const creds = resolveByok(byok);
  const hasTd = validTwelveDataKey(creds.twelveDataKey);
  const hasAlpaca = Boolean(creds.alpacaKey && creds.alpacaSecret);
  const keyTag = `${hasTd ? `td:${creds.twelveDataKey!.slice(-6)}` : ""}${hasAlpaca ? `ap:${creds.alpacaKey!.slice(-6)}` : ""}`;
  if (!keyTag) throw new ByokRequiredError();

  const dedupKey = `${keyTag}:${r.ticker.trim().toUpperCase()}:${r.interval}:${r.period1}:${r.period2}:${r.extended ? 1 : 0}`;
  const existing = chartInflight.get(dedupKey);
  if (existing) return existing;

  const run = async (): Promise<YahooChart> => {
    const rawUpper = r.ticker.trim().toUpperCase();
    const fallback = resolveUsFallbackTicker(rawUpper);
    const isUsTicker = IEX_TICKER.test(rawUpper);

    // When Alpaca IEX is connected and the requested symbol is a US equity/ETF, prefer Alpaca IEX
    // first (real-time, 200 req/min) so Twelve Data's 8/min Free Basic quota is never wasted on US stocks.
    if (hasAlpaca && isUsTicker) {
      try {
        const apChart = await fetchAlpacaByokChart(r, creds.alpacaKey!, creds.alpacaSecret!, fetcher);
        if (apChart.bars.length > 0 || !hasTd) return apChart;
      } catch (apErr) {
        if (!hasTd) throw apErr;
      }
    }

    if (hasTd) {
      try {
        return await twelveDataChart(
          { ticker: r.ticker, interval: r.interval, period1: r.period1, period2: r.period2 },
          creds.twelveDataKey!,
          fetcher,
        );
      } catch (err) {
        const isTdRecoverable = err instanceof TwelveDataError && (err.planRestricted || err.status === 429);
        if (isTdRecoverable && fallback) {
          // Automatically fall back to official US NYSE/NASDAQ listing or liquid US ETF proxy
          const fallbackChart =
            hasAlpaca && IEX_TICKER.test(fallback.usTicker)
              ? await fetchAlpacaByokChart(
                  { ...r, ticker: fallback.usTicker },
                  creds.alpacaKey!,
                  creds.alpacaSecret!,
                  fetcher,
                )
              : err.planRestricted
                ? await twelveDataChart(
                    { ticker: fallback.usTicker, interval: r.interval, period1: r.period1, period2: r.period2 },
                    creds.twelveDataKey!,
                    fetcher,
                  )
                : null;
          if (fallbackChart) {
            return {
              ...fallbackChart,
              meta: {
                ...fallbackChart.meta,
                exchange: `${fallback.usVenue} · US-Fallback (${fallback.originalTicker})`,
              },
            };
          }
        }
        if (hasAlpaca && isUsTicker) {
          return fetchAlpacaByokChart(r, creds.alpacaKey!, creds.alpacaSecret!, fetcher);
        }
        throw err;
      }
    }

    if (hasAlpaca) {
      if (isUsTicker) {
        return fetchAlpacaByokChart(r, creds.alpacaKey!, creds.alpacaSecret!, fetcher);
      }
      if (fallback && IEX_TICKER.test(fallback.usTicker)) {
        const fallbackChart = await fetchAlpacaByokChart(
          { ...r, ticker: fallback.usTicker },
          creds.alpacaKey!,
          creds.alpacaSecret!,
          fetcher,
        );
        return {
          ...fallbackChart,
          meta: {
            ...fallbackChart.meta,
            exchange: `${fallback.usVenue} · US-Fallback (${fallback.originalTicker})`,
          },
        };
      }
    }
    throw new ByokRequiredError();
  };

  const promise = run().finally(() => {
    if (chartInflight.get(dedupKey) === promise) chartInflight.delete(dedupKey);
  });
  chartInflight.set(dedupKey, promise);
  return promise;
}

async function fetchAlpacaByokQuotes(
  tickers: string[],
  alpacaKey: string,
  alpacaSecret: string,
  fetcher: typeof fetch,
): Promise<Record<string, YahooQuote>> {
  const usTickers = tickers.filter((t) => IEX_TICKER.test(t));
  if (!usTickers.length) return {};
  const out: Record<string, YahooQuote> = {};
  for (let i = 0; i < usTickers.length; i += 30) {
    const batch = usTickers.slice(i, i + 30);
    const params = new URLSearchParams({ symbols: batch.join(","), feed: "iex" });
    try {
      const res = await fetcher(`https://data.alpaca.markets/v2/stocks/snapshots?${params}`, {
        headers: {
          "APCA-API-KEY-ID": alpacaKey,
          "APCA-API-SECRET-KEY": alpacaSecret,
          Accept: "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) continue;
      const body = (await res.json()) as Record<
        string,
        {
          latestTrade?: { p?: number; t?: string };
          latestQuote?: { bp?: number; ap?: number; t?: string };
          dailyBar?: { c?: number; h?: number; l?: number; t?: string };
          prevDailyBar?: { c?: number };
        }
      >;
      for (const ticker of batch) {
        const snap = body?.[ticker];
        if (!snap) continue;
        const bid = Number(snap.latestQuote?.bp ?? 0);
        const ask = Number(snap.latestQuote?.ap ?? 0);
        const mid = bid > 0 && ask >= bid ? (bid + ask) / 2 : 0;
        const price = Number(snap.latestTrade?.p ?? 0) || mid || Number(snap.dailyBar?.c ?? 0);
        if (!(price > 0)) continue;
        const prev = Number(snap.prevDailyBar?.c ?? 0) || price;
        const high = Number(snap.dailyBar?.h ?? 0) || price;
        const low = Number(snap.dailyBar?.l ?? 0) || price;
        const tsStr = snap.latestTrade?.t ?? snap.latestQuote?.t ?? snap.dailyBar?.t;
        const parsedTime = tsStr ? Date.parse(tsStr) : NaN;
        out[ticker] = {
          price,
          previousClose: prev,
          high: Math.max(high, price),
          low: Math.min(low, price),
          time: Number.isFinite(parsedTime) ? parsedTime : Date.now(),
        };
      }
    } catch {
      // Skip failed batch gracefully
    }
  }
  return out;
}

export async function yahooSpark(
  tickers: string[],
  fetcher: typeof fetch = fetch,
  byok?: EquityByokContext,
): Promise<Record<string, YahooQuote>> {
  const valid = [...new Set(tickers.map((t) => t.trim().toUpperCase()))].filter(isYahooTicker);
  if (!valid.length) return {};
  const creds = resolveByok(byok);
  const out: Record<string, YahooQuote> = {};
  const hasAlpaca = Boolean(creds.alpacaKey && creds.alpacaSecret);

  if (hasAlpaca) {
    Object.assign(out, await fetchAlpacaByokQuotes(valid, creds.alpacaKey!, creds.alpacaSecret!, fetcher));
  }
  const remaining = valid.filter((t) => !out[t]);
  if (remaining.length && validTwelveDataKey(creds.twelveDataKey)) {
    try {
      Object.assign(out, await twelveDataQuotes(remaining, creds.twelveDataKey, fetcher));
    } catch (error) {
      // A quota error on missing symbols must not discard successful snapshots.
      if (!Object.keys(out).length) throw error;
    }
  }

  // Fallback for EU/non-US tickers that could not be fetched directly (e.g. Alpaca-only or Twelve Data Basic)
  const stillMissing = valid.filter((t) => !out[t]);
  if (stillMissing.length) {
    const aliasToUs = new Map<string, string>();
    const usNeeded = new Set<string>();
    for (const orig of stillMissing) {
      const fb = resolveUsFallbackTicker(orig);
      if (fb) {
        aliasToUs.set(orig, fb.usTicker);
        if (!out[fb.usTicker]) usNeeded.add(fb.usTicker);
      }
    }
    if (usNeeded.size > 0) {
      const usQuotes: Record<string, YahooQuote> = {};
      if (hasAlpaca) {
        Object.assign(
          usQuotes,
          await fetchAlpacaByokQuotes([...usNeeded], creds.alpacaKey!, creds.alpacaSecret!, fetcher),
        );
      }
      const usRest = [...usNeeded].filter((u) => !usQuotes[u]);
      if (usRest.length && validTwelveDataKey(creds.twelveDataKey)) {
        Object.assign(usQuotes, await twelveDataQuotes(usRest, creds.twelveDataKey, fetcher));
      }
      for (const [orig, usTicker] of aliasToUs.entries()) {
        const q = usQuotes[usTicker] ?? out[usTicker];
        if (q) out[orig] = q;
      }
    } else {
      for (const [orig, usTicker] of aliasToUs.entries()) {
        if (out[usTicker]) out[orig] = out[usTicker];
      }
    }
  }
  return out;
}

export async function yahooSearch(
  query: string,
  fetcher: typeof fetch = fetch,
  byok?: EquityByokContext,
): Promise<YahooSearchHit[]> {
  const q = query.trim().slice(0, 40);
  if (!q) return [];
  const creds = resolveByok(byok);
  if (validTwelveDataKey(creds.twelveDataKey)) {
    try {
      return await twelveDataSearch(q, creds.twelveDataKey, fetcher);
    } catch {
      // Fall back to curated local alias catalog below
    }
  }
  const needle = q.toLowerCase();
  const { canonicalTickers, aliasTerms } = expandSearchAliases(q);
  const expandedSet = new Set([...canonicalTickers, ...aliasTerms].map((t) => t.toLowerCase()));
  const hits: YahooSearchHit[] = [];
  const seen = new Set<string>();
  const candidates: Array<{ ticker: string; name: string; exchange: string; type: InstrumentType }> = [
    ...(Object.entries(POPULAR) as Array<[InstrumentType, typeof POPULAR.stock]>).flatMap(([type, list]) =>
      list.map((entry) => ({ ticker: entry.ticker, name: entry.name, exchange: entry.exchange, type })),
    ),
    ...Object.values(POPULAR_BY_EXCHANGE)
      .flat()
      .map((entry) => ({ ticker: entry.ticker, name: entry.name, exchange: entry.exchange, type: "stock" as InstrumentType })),
  ];
  for (const entry of candidates) {
    const ticker = entry.ticker.replace(/^YF:/i, "");
    const tLow = ticker.toLowerCase();
    const baseLow = ticker.replace(/\.[a-z]+$/i, "").toLowerCase();
    const match =
      tLow.includes(needle) ||
      entry.name.toLowerCase().includes(needle) ||
      expandedSet.has(baseLow) ||
      expandedSet.has(tLow);
    if (!match || seen.has(ticker)) continue;
    seen.add(ticker);
    hits.push({
      symbol: ticker,
      name: entry.name,
      exchange: entry.exchange || (ticker.includes(".") ? "Global (BYOK)" : "US (BYOK)"),
      type: entry.type,
    });
    if (hits.length >= 15) break;
  }
  return hits;
}
