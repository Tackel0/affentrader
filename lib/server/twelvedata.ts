import type { OHLCV } from "@/types/trading";
import type { YahooChart, YahooQuote, YahooSearchHit } from "@/lib/market/yahoo";
import { IEX_TICKER, instrumentType, isYahooTicker } from "@/lib/symbolId";

const TWELVEDATA_BASE = "https://api.twelvedata.com";
const TIMEOUT_MS = 12_000;
const US_MICS = new Set(["XNAS", "XNGS", "XNCM", "XNMS", "XNYS", "ARCX", "BATS", "IEXG", "XASE"]);
const tdChartCache = new Map<string, { value: YahooChart; expiresAt: number }>();
const tdQuoteCache = new Map<string, { value: YahooQuote; expiresAt: number }>();

export function clearTwelveDataCache(): void {
  tdChartCache.clear();
  tdQuoteCache.clear();
}

/** Maps Yahoo-style exchange suffixes to official Twelve Data MIC / exchange codes. */
const SUFFIX_TO_EXCHANGE: Record<string, string> = {
  ".DE": "XETR",
  ".F": "XFRA",
  ".L": "XLON",
  ".PA": "XPAR",
  ".AS": "XAMS",
  ".SW": "XSWX",
  ".MI": "XMIL",
  ".MC": "XMAD",
  ".TO": "XTSE",
  ".T": "XTKS",
  ".HK": "XHKG",
  ".AX": "XASX",
  ".SS": "XSHG",
  ".SZ": "XSHE",
  ".ST": "XSTO",
  ".CO": "XCSE",
  ".OL": "XOSL",
  ".HE": "XHEL",
  ".BR": "XBRU",
  ".VI": "XWBO",
};

const EXCHANGE_TO_SUFFIX: Record<string, string> = Object.fromEntries(
  Object.entries(SUFFIX_TO_EXCHANGE).map(([suffix, mic]) => [mic, suffix]),
);

const INDEX_ALIASES: Record<string, string> = {
  "^GSPC": "SPX",
  "^NDX": "NDX",
  "^IXIC": "IXIC",
  "^DJI": "DJI",
  "^RUT": "RUT",
  "^GDAXI": "GDAXI",
  "^STOXX50E": "STOXX50E",
  "^FTSE": "FTSE",
  "^FCHI": "FCHI",
  "^N225": "N225",
  "^HSI": "HSI",
  "^VIX": "VIX",
  "DX-Y.NYB": "DXY",
};

const INTERVAL_MAP: Record<string, string> = {
  "1m": "1min",
  "2m": "5min",
  "5m": "5min",
  "15m": "15min",
  "30m": "30min",
  "60m": "1h",
  "1h": "1h",
  "90m": "1h",
  "4h": "4h",
  "1d": "1day",
  "1D": "1day",
  "5d": "1day",
  "1wk": "1week",
  "1W": "1week",
  "1mo": "1month",
  "1M": "1month",
  "3mo": "1month",
};

export class TwelveDataError extends Error {
  status: number;
  planRestricted: boolean;
  constructor(message: string, status = 502, planRestricted = false) {
    super(message);
    this.status = status;
    this.planRestricted = planRestricted;
  }
}

export function validTwelveDataKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length >= 8 &&
    value.trim().length <= 128 &&
    /^[A-Za-z0-9._-]+$/.test(value.trim())
  );
}

/**
 * Translates an AffenTerminal / Yahoo-style ticker (e.g. `SAP.DE`, `EURUSD=X`, `^GSPC`, `AAPL`)
 * into an official Twelve Data `{ symbol, exchange }` query pair.
 */
export function toTwelveDataSymbol(rawTicker: string): { symbol: string; exchange?: string } {
  const ticker = rawTicker.trim().toUpperCase();
  if (INDEX_ALIASES[ticker]) {
    return { symbol: INDEX_ALIASES[ticker] };
  }
  const fx = /^([A-Z]{3})([A-Z]{3})=X$/.exec(ticker);
  if (fx) {
    return { symbol: `${fx[1]}/${fx[2]}` };
  }
  if (/^[A-Z]{3}\/[A-Z]{3}$/.test(ticker)) {
    return { symbol: ticker };
  }
  for (const [suffix, mic] of Object.entries(SUFFIX_TO_EXCHANGE)) {
    if (ticker.endsWith(suffix) && ticker.length > suffix.length) {
      return { symbol: ticker.slice(0, -suffix.length), exchange: mic };
    }
  }
  return { symbol: ticker };
}

function parseTimestampMs(raw: string): number {
  if (!raw) return Number.NaN;
  const normalized = raw.includes("T") ? raw : raw.includes(" ") ? raw.replace(" ", "T") : `${raw}T00:00:00`;
  const withZone = /Z$|[+-]\d{2}:\d{2}$/.test(normalized) ? normalized : `${normalized}Z`;
  return Date.parse(withZone);
}

function toNum(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : Number.NaN;
}

async function tdFetchJson(
  path: string,
  params: URLSearchParams,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  if (!validTwelveDataKey(apiKey)) {
    throw new TwelveDataError("Bitte einen gültigen Twelve-Data-API-Key eingeben.", 401);
  }
  const res = await fetcher(`${TWELVEDATA_BASE}${path}?${params.toString()}`, {
    headers: {
      Authorization: `apikey ${apiKey.trim()}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const code = typeof body.code === "number" ? body.code : res.status;
  if (!res.ok || body.status === "error") {
    const msg =
      typeof body.message === "string" && body.message.trim()
        ? body.message.trim()
        : `Twelve Data HTTP ${code}`;
    if (code === 401 || /apikey|invalid api key/i.test(msg)) {
      throw new TwelveDataError("Twelve Data API-Key ungültig oder abgelaufen.", 401);
    }
    if (
      code === 429 ||
      /run out of api credits|api credits|rate limit|too many requests|per minute|daily limit/i.test(msg)
    ) {
      throw new TwelveDataError("Twelve Data Tages-/Minutenlimit erreicht (Free Plan: 8 Abrufe/Min, 800/Tag).", 429);
    }
    const isPlanGate =
      code === 403 ||
      /available starting with|grow plan|pro plan|ultra plan|enterprise plan|exclusively|subscription|not available for your/i.test(
        msg,
      );
    if (isPlanGate) {
      throw new TwelveDataError(
        "Diese europäische/internationale Börse ist im kostenlosen Twelve-Data-Basic-Plan nicht enthalten (erst ab Grow/Pro; Free deckt US-Aktien & Forex ab).",
        403,
        true,
      );
    }
    throw new TwelveDataError(msg, code >= 400 && code < 600 ? code : 502);
  }
  return body;
}

export async function twelveDataValidateKey(
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<{ ok: true; currentUsage: number; planLimit: number; planCategory: string }> {
  const json = await tdFetchJson("/api_usage", new URLSearchParams(), apiKey, fetcher);
  return {
    ok: true,
    currentUsage: Number(json.current_usage ?? 0) || 0,
    planLimit: Number(json.plan_limit ?? 800) || 800,
    planCategory: String(json.plan_category ?? "Basic"),
  };
}

function isPlainUsEquity(rawTicker: string, mapped: { symbol: string; exchange?: string }): boolean {
  if (mapped.exchange) return false;
  const upper = rawTicker.trim().toUpperCase();
  if (upper.startsWith("^") || upper.endsWith("=X") || mapped.symbol.includes("/")) return false;
  if (INDEX_ALIASES[upper]) return false;
  return IEX_TICKER.test(mapped.symbol);
}

export async function twelveDataChart(
  request: {
    ticker: string;
    interval: string;
    period1: number;
    period2: number;
  },
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<YahooChart> {
  if (!isYahooTicker(request.ticker)) {
    throw new TwelveDataError("Ungültiges Symbol.", 400);
  }
  const tdInterval = INTERVAL_MAP[request.interval];
  if (!tdInterval) {
    throw new TwelveDataError(`Intervall ${request.interval} wird von Twelve Data nicht unterstützt.`, 400);
  }
  const mapped = toTwelveDataSymbol(request.ticker);
  const { symbol, exchange } = mapped;
  const startDate = new Date(Math.max(0, request.period1) * 1000).toISOString().slice(0, 19).replace("T", " ");
  const endDate = new Date(Math.max(0, request.period2) * 1000).toISOString().slice(0, 19).replace("T", " ");

  const cacheKey = `${apiKey.trim().slice(-6)}:${symbol}:${exchange ?? (isPlainUsEquity(request.ticker, mapped) ? "US" : "")}:${tdInterval}:${startDate.slice(0, 13)}:${endDate.slice(0, 13)}`;
  const cached = tdChartCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const params = new URLSearchParams({
    symbol,
    interval: tdInterval,
    start_date: startDate,
    end_date: endDate,
    outputsize: "5000",
    order: "ASC",
    timezone: "UTC",
  });
  if (exchange) {
    params.set("exchange", exchange);
  } else if (isPlainUsEquity(request.ticker, mapped)) {
    params.set("country", "United States");
  }

  const json = await tdFetchJson("/time_series", params, apiKey, fetcher);
  const metaRaw = (json.meta ?? {}) as Record<string, unknown>;
  const values = Array.isArray(json.values) ? (json.values as Array<Record<string, unknown>>) : [];

  const bars: OHLCV[] = [];
  for (const row of values) {
    const time = parseTimestampMs(String(row.datetime ?? ""));
    const open = toNum(row.open);
    const high = toNum(row.high);
    const low = toNum(row.low);
    const close = toNum(row.close);
    const volume = toNum(row.volume);
    if (!Number.isFinite(time) || !Number.isFinite(open) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close)) {
      continue;
    }
    bars.push({
      time,
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
    });
  }
  bars.sort((a, b) => a.time - b.time);

  const last = bars.at(-1);
  const prev = bars.length >= 2 ? bars[bars.length - 2] : last;
  const chart: YahooChart = {
    meta: {
      symbol: request.ticker.toUpperCase(),
      name: String(metaRaw.symbol ?? request.ticker.toUpperCase()),
      exchange: String(metaRaw.exchange ?? exchange ?? "Twelve Data"),
      currency: String(metaRaw.currency ?? "USD"),
      type: instrumentType(String(metaRaw.type ?? "EQUITY")),
      timezone: String(metaRaw.exchange_timezone ?? "UTC"),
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
  if (bars.length > 0) {
    const ttlMs = tdInterval === "1day" || tdInterval === "1week" || tdInterval === "1month" ? 180_000 : 25_000;
    if (tdChartCache.size >= 120) {
      const oldest = tdChartCache.keys().next().value;
      if (oldest) tdChartCache.delete(oldest);
    }
    tdChartCache.set(cacheKey, { value: chart, expiresAt: Date.now() + ttlMs });
  }
  return chart;
}

export async function twelveDataQuotes(
  tickers: string[],
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<Record<string, YahooQuote>> {
  const valid = [...new Set(tickers.map((t) => t.trim().toUpperCase()))].filter(isYahooTicker);
  if (!valid.length) return {};

  const keySuffix = apiKey.trim().slice(-6);
  const now = Date.now();
  const out: Record<string, YahooQuote> = {};
  const missing: string[] = [];
  for (const ticker of valid) {
    const hit = tdQuoteCache.get(`${keySuffix}:${ticker}`);
    if (hit && hit.expiresAt > now) out[ticker] = hit.value;
    else missing.push(ticker);
  }
  if (!missing.length) return out;

  const parseEntry = (ticker: string, raw: Record<string, unknown> | undefined) => {
    if (!raw || raw.status === "error") return;
    const price = toNum(raw.close);
    const previousClose = toNum(raw.previous_close);
    if (!Number.isFinite(price)) return;
    const ts = toNum(raw.timestamp);
    const quote: YahooQuote = {
      price,
      previousClose: Number.isFinite(previousClose) ? previousClose : price,
      high: Number.isFinite(toNum(raw.high)) ? toNum(raw.high) : price,
      low: Number.isFinite(toNum(raw.low)) ? toNum(raw.low) : price,
      time: Number.isFinite(ts) ? ts * 1000 : Date.now(),
    };
    out[ticker] = quote;
    if (tdQuoteCache.size >= 400) {
      const oldest = tdQuoteCache.keys().next().value;
      if (oldest) tdQuoteCache.delete(oldest);
    }
    tdQuoteCache.set(`${keySuffix}:${ticker}`, { value: quote, expiresAt: Date.now() + 45_000 });
  };

  for (let i = 0; i < missing.length; i += 20) {
    const batch = missing.slice(i, i + 20);
    const mapped = batch.map((ticker) => {
      const td = toTwelveDataSymbol(ticker);
      const wire = td.exchange ? `${td.symbol}:${td.exchange}` : td.symbol;
      return { ticker, td, wire };
    });
    const allUs = mapped.every((m) => isPlainUsEquity(m.ticker, m.td));
    const params = new URLSearchParams({ symbol: mapped.map((m) => m.wire).join(",") });
    if (allUs) params.set("country", "United States");
    const json = await tdFetchJson("/quote", params, apiKey, fetcher);
    if (mapped.length === 1) {
      parseEntry(mapped[0].ticker, json);
    } else {
      for (const item of mapped) {
        const entry = (json[item.wire] ?? json[item.ticker]) as Record<string, unknown> | undefined;
        parseEntry(item.ticker, entry);
      }
    }
  }
  return out;
}

export async function twelveDataSearch(
  query: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<YahooSearchHit[]> {
  const clean = query.trim();
  if (!clean) return [];
  const params = new URLSearchParams({ symbol: clean, outputsize: "20" });
  const json = await tdFetchJson("/symbol_search", params, apiKey, fetcher);
  const rawData = Array.isArray(json.data) ? (json.data as Array<Record<string, unknown>>) : [];
  // Prioritize official US exchanges (NASDAQ/NYSE/Arca) before non-US exchanges so bare tickers like AAPL/SAP never get shadowed by BMV/BCBA
  const isUsRow = (row: Record<string, unknown>) => {
    const mic = String(row.mic_code ?? "").trim().toUpperCase();
    const country = String(row.country ?? "").trim().toLowerCase();
    const ex = String(row.exchange ?? "").trim().toUpperCase();
    return US_MICS.has(mic) || country === "united states" || ex === "NASDAQ" || ex === "NYSE" || ex === "NYSE ARCA";
  };
  const data = [...rawData].sort((a, b) => Number(isUsRow(b)) - Number(isUsRow(a)));
  const hits: YahooSearchHit[] = [];
  const seen = new Set<string>();
  for (const row of data) {
    const base = String(row.symbol ?? "").trim().toUpperCase();
    const mic = String(row.mic_code ?? "").trim().toUpperCase();
    if (!base) continue;
    const suffix = EXCHANGE_TO_SUFFIX[mic] ?? "";
    // Skip unmapped non-US foreign exchanges (e.g. BCBA/BMV/XBOG) when they would collide with a bare US ticker
    if (!suffix && !isUsRow(row) && String(row.country ?? "").trim() !== "") continue;
    const ticker = `${base}${suffix}`;
    if (!isYahooTicker(ticker) || seen.has(ticker)) continue;
    seen.add(ticker);
    hits.push({
      symbol: ticker,
      name: String(row.instrument_name ?? base),
      exchange: String(row.exchange ?? mic ?? "Twelve Data"),
      type: instrumentType(String(row.instrument_type ?? "EQUITY")),
    });
  }
  return hits;
}
