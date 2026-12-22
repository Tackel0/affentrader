import {
  FX_CURRENCIES,
  FX_CURRENCY_META,
  FX_TIMEFRAMES,
  alignFxUsdSeries,
  computeCurrencyStrengthSnapshots,
  computeFxCrossMatrix,
  resampleTo4h,
  type FxBarPoint,
  type FxCentralBankRow,
  type FxCurrency,
  type FxMacroDriver,
  type FxTerminalPayload,
  type FxTimeframe,
} from "@/lib/market/fxStrength";
import { parseFredCsv, type FredMacroPoint } from "./macroAndSentimentSources";
import { setBoundedCache } from "./cache";
import { yahooChart } from "./yahoo";

interface TimeframeSpec {
  yahooInterval: string;
  lookbackSec: number;
  resample4h?: boolean;
  cacheTtlMs: number;
}

const TIMEFRAME_SPECS: Record<FxTimeframe, TimeframeSpec> = {
  "5m": { yahooInterval: "5m", lookbackSec: 5 * 86_400, cacheTtlMs: 25_000 },
  "15m": { yahooInterval: "15m", lookbackSec: 14 * 86_400, cacheTtlMs: 30_000 },
  "30m": { yahooInterval: "30m", lookbackSec: 24 * 86_400, cacheTtlMs: 45_000 },
  "1h": { yahooInterval: "60m", lookbackSec: 45 * 86_400, cacheTtlMs: 60_000 },
  "4h": { yahooInterval: "60m", lookbackSec: 120 * 86_400, resample4h: true, cacheTtlMs: 90_000 },
  "1d": { yahooInterval: "1d", lookbackSec: 280 * 86_400, cacheTtlMs: 300_000 },
  "1w": { yahooInterval: "1wk", lookbackSec: 1_200 * 86_400, cacheTtlMs: 600_000 },
  "1M": { yahooInterval: "1mo", lookbackSec: 4_500 * 86_400, cacheTtlMs: 900_000 },
};

interface CentralBankFredSpec {
  currency: FxCurrency;
  policyIds: readonly string[];
  bond10yId: string;
}

const CENTRAL_BANK_FRED_SPECS: readonly CentralBankFredSpec[] = [
  { currency: "USD", policyIds: ["DFEDTARU", "DFF"], bond10yId: "DGS10" },
  { currency: "EUR", policyIds: ["ECBDFR", "IRSTCI01EZM156N"], bond10yId: "IRLTLT01DEM156N" },
  { currency: "GBP", policyIds: ["IUDSOIA", "IRSTCI01GBM156N"], bond10yId: "IRLTLT01GBM156N" },
  { currency: "JPY", policyIds: ["IRSTCI01JPM156N"], bond10yId: "IRLTLT01JPM156N" },
  { currency: "CHF", policyIds: ["IRSTCI01CHM156N"], bond10yId: "IRLTLT01CHM156N" },
  { currency: "AUD", policyIds: ["IRSTCI01AUM156N"], bond10yId: "IRLTLT01AUM156N" },
  { currency: "NZD", policyIds: ["IRSTCI01NZM156N"], bond10yId: "IRLTLT01NZM156N" },
  { currency: "CAD", policyIds: ["IRSTCI01CAM156N"], bond10yId: "IRLTLT01CAM156N" },
];

const FX_MACRO_DRIVERS: ReadonlyArray<{ id: string; ticker: string; symbol: string; label: string; unit: string }> = [
  { id: "dxy", ticker: "DX-Y.NYB", symbol: "YF:DX-Y.NYB", label: "US-Dollar-Index (DXY)", unit: "pts" },
  { id: "us10y", ticker: "^TNX", symbol: "YF:^TNX", label: "US 10Y Yield", unit: "%" },
  { id: "us5y", ticker: "^FVX", symbol: "YF:^FVX", label: "US 5Y Yield", unit: "%" },
  { id: "gold", ticker: "GC=F", symbol: "YF:GC=F", label: "Gold Spot", unit: "$" },
  { id: "vix", ticker: "^VIX", symbol: "YF:^VIX", label: "VIX Volatilität", unit: "pts" },
];

interface CachedFundamentals {
  expiresAt: number;
  centralBanks: FxCentralBankRow[];
  macroDrivers: FxMacroDriver[];
  us10y2ySpread: number | null;
}

const fxPayloadCache = new Map<FxTimeframe, { expiresAt: number; payload: FxTerminalPayload }>();
let fundamentalsCache: CachedFundamentals | null = null;

export function clearFxDataCache(): void {
  fxPayloadCache.clear();
  fundamentalsCache = null;
}

export function isFxTimeframe(value: string): value is FxTimeframe {
  return (FX_TIMEFRAMES as readonly string[]).includes(value);
}

async function fetchFredSeries(
  id: string,
  fetcher: typeof fetch,
): Promise<FredMacroPoint | null> {
  try {
    const res = await fetcher(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(id)}`, {
      headers: { "User-Agent": "AffenTerminal/1.0" },
      signal: AbortSignal.timeout(5_500),
    });
    if (!res.ok) return null;
    const text = await res.text();
    return parseFredCsv(text, id, id, "%");
  } catch {
    return null;
  }
}

async function fetchFxFundamentals(
  fetcher: typeof fetch,
  now: number,
): Promise<{
  centralBanks: FxCentralBankRow[];
  macroDrivers: FxMacroDriver[];
  us10y2ySpread: number | null;
}> {
  if (fundamentalsCache && fundamentalsCache.expiresAt > now) {
    return {
      centralBanks: fundamentalsCache.centralBanks,
      macroDrivers: fundamentalsCache.macroDrivers,
      us10y2ySpread: fundamentalsCache.us10y2ySpread,
    };
  }

  const uniqueFredIds = new Set<string>(["T10Y2Y", "DGS2"]);
  for (const spec of CENTRAL_BANK_FRED_SPECS) {
    for (const id of spec.policyIds) uniqueFredIds.add(id);
    uniqueFredIds.add(spec.bond10yId);
  }

  const nowSec = Math.floor(now / 1000);
  const fredIds = [...uniqueFredIds];

  const [fredSettled, driverSettled] = await Promise.all([
    Promise.allSettled(fredIds.map((id) => fetchFredSeries(id, fetcher).then((pt) => [id, pt] as const))),
    Promise.allSettled(
      FX_MACRO_DRIVERS.map(async (d) => {
        const res = await yahooChart(
          { ticker: d.ticker, interval: "1d", period1: nowSec - 12 * 86_400, period2: nowSec, extended: false },
          fetcher,
        );
        const last = res.bars.at(-1);
        const prev = res.bars.length >= 2 ? res.bars[res.bars.length - 2] : undefined;
        const price = last?.close ?? res.meta.price ?? 0;
        const ref = prev?.close ?? res.meta.previousClose ?? price;
        if (!(price > 0)) return null;
        const changePct = ref > 0 ? Number((((price - ref) / ref) * 100).toFixed(2)) : null;
        return {
          id: d.id,
          label: d.label,
          symbol: d.symbol,
          price: Number(price.toFixed(2)),
          changePct,
          unit: d.unit,
        } satisfies FxMacroDriver;
      }),
    ),
  ]);

  const fredMap = new Map<string, FredMacroPoint>();
  for (const item of fredSettled) {
    if (item.status === "fulfilled" && item.value[1]) {
      fredMap.set(item.value[0], item.value[1]);
    }
  }

  const macroDrivers = driverSettled
    .filter((r): r is PromiseFulfilledResult<FxMacroDriver | null> => r.status === "fulfilled" && r.value !== null)
    .map((r) => r.value!);

  const liveUs10y = macroDrivers.find((d) => d.id === "us10y")?.price ?? null;
  const us10y2yPoint = fredMap.get("T10Y2Y");
  const us2yPoint = fredMap.get("DGS2");
  const us10y2ySpread =
    us10y2yPoint?.value ??
    (liveUs10y !== null && us2yPoint ? Number((liveUs10y - us2yPoint.value).toFixed(2)) : null);

  // Build G8 Central Bank rows
  const rawRows = CENTRAL_BANK_FRED_SPECS.map((spec) => {
    const meta = FX_CURRENCY_META[spec.currency];
    let policyPt: FredMacroPoint | null = null;
    for (const id of spec.policyIds) {
      const candidate = fredMap.get(id);
      if (candidate) {
        policyPt = candidate;
        break;
      }
    }
    const bondPt = fredMap.get(spec.bond10yId) ?? null;

    const policyRate = policyPt ? Number(policyPt.value.toFixed(2)) : null;
    const policyRatePrev = policyPt?.prevValue !== null && policyPt?.prevValue !== undefined ? Number(policyPt.prevValue.toFixed(2)) : null;
    const policyRateChangeBps =
      policyPt?.change !== null && policyPt?.change !== undefined ? Math.round(policyPt.change * 100) : null;

    const bond10y =
      spec.currency === "USD" && liveUs10y !== null
        ? Number(liveUs10y.toFixed(2))
        : bondPt
          ? Number(bondPt.value.toFixed(2))
          : null;
    const bond10yPrev = bondPt?.prevValue !== null && bondPt?.prevValue !== undefined ? Number(bondPt.prevValue.toFixed(2)) : null;
    const bond10yChangeBps =
      bondPt?.change !== null && bondPt?.change !== undefined ? Math.round(bondPt.change * 100) : null;

    const stance: "hawkish" | "neutral" | "dovish" =
      policyRateChangeBps !== null && policyRateChangeBps >= 5
        ? "hawkish"
        : policyRateChangeBps !== null && policyRateChangeBps <= -5
          ? "dovish"
          : "neutral";

    return {
      currency: spec.currency,
      centralBank: meta.centralBank,
      centralBankFull: meta.centralBankFull,
      policyRate,
      policyRatePrev,
      policyRateChangeBps,
      policyRateDate: policyPt?.date ?? null,
      policyRateSource: policyPt ? `FRED (${policyPt.id})` : "FRED",
      bond10y,
      bond10yPrev,
      bond10yChangeBps,
      bond10yDate: spec.currency === "USD" && liveUs10y !== null ? new Date(now).toISOString().slice(0, 10) : (bondPt?.date ?? null),
      stance,
      carryVsUsdBps: null as number | null,
      bondSpreadVsUsBps: null as number | null,
    };
  });

  const usdRow = rawRows.find((r) => r.currency === "USD");
  const usdRate = usdRow?.policyRate ?? null;
  const usdBond = usdRow?.bond10y ?? null;

  const centralBanks: FxCentralBankRow[] = rawRows.map((row) => ({
    ...row,
    carryVsUsdBps:
      row.policyRate !== null && usdRate !== null ? Math.round((row.policyRate - usdRate) * 100) : null,
    bondSpreadVsUsBps:
      row.bond10y !== null && usdBond !== null ? Math.round((row.bond10y - usdBond) * 100) : null,
  }));

  if (centralBanks.some((c) => c.policyRate !== null || c.bond10y !== null) || macroDrivers.length > 0) {
    fundamentalsCache = {
      expiresAt: now + 1_800_000, // 30 minutes
      centralBanks,
      macroDrivers,
      us10y2ySpread,
    };
  }

  return { centralBanks, macroDrivers, us10y2ySpread };
}

export async function fetchFxTerminalData(
  timeframe: FxTimeframe = "15m",
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<FxTerminalPayload> {
  const cached = fxPayloadCache.get(timeframe);
  if (cached && cached.expiresAt > now) {
    return cached.payload;
  }

  const spec = TIMEFRAME_SPECS[timeframe];
  const nowSec = Math.floor(now / 1000);
  const period1 = nowSec - spec.lookbackSec;
  const nonUsd = FX_CURRENCIES.filter((c): c is Exclude<FxCurrency, "USD"> => c !== "USD");

  const [pairResults, fundamentals] = await Promise.all([
    Promise.allSettled(
      nonUsd.map(async (cur) => {
        const ticker = FX_CURRENCY_META[cur].usdTicker!;
        const chart = await yahooChart(
          { ticker, interval: spec.yahooInterval, period1, period2: nowSec, extended: false },
          fetcher,
        );
        const rawBars: FxBarPoint[] = chart.bars
          .filter((b) => Number.isFinite(b.time) && Number.isFinite(b.close) && b.close > 0)
          .map((b) => ({ time: b.time, close: b.close }));
        const bars = spec.resample4h ? resampleTo4h(rawBars) : rawBars;
        return [cur, bars] as const;
      }),
    ),
    fetchFxFundamentals(fetcher, now),
  ]);

  const seriesByCurrency: Partial<Record<Exclude<FxCurrency, "USD">, FxBarPoint[]>> = {};
  let loadedCount = 0;
  for (const res of pairResults) {
    if (res.status === "fulfilled" && res.value[1].length >= 2) {
      seriesByCurrency[res.value[0]] = res.value[1];
      loadedCount++;
    }
  }

  if (loadedCount < 3) {
    throw new Error("FX-Kursdaten (Yahoo Finance) sind aktuell nicht erreichbar.");
  }

  const { times, usdRates } = alignFxUsdSeries(seriesByCurrency, 180);
  if (times.length < 2) {
    throw new Error("Zu wenige synchronisierte FX-Kerzen für die Währungsstärke.");
  }

  const impulseSnapshots = computeCurrencyStrengthSnapshots(times, usdRates, "impulse", 120);
  const trendSnapshots = computeCurrencyStrengthSnapshots(times, usdRates, "trend", 120);
  const latestStrength = impulseSnapshots[0]?.entries ?? [];
  const crosses = computeFxCrossMatrix({
    usdRates,
    latestStrength,
    centralBanks: fundamentals.centralBanks,
  });

  const payload: FxTerminalPayload = {
    timeframe,
    updatedAt: now,
    source: "Yahoo Finance FX (28 Crosses) · FRED Zentralbanken & Bonds · Kostenlos ohne API-Key",
    impulseSnapshots,
    trendSnapshots,
    crosses,
    centralBanks: fundamentals.centralBanks,
    macroDrivers: fundamentals.macroDrivers,
    us10y2ySpread: fundamentals.us10y2ySpread,
  };

  setBoundedCache(fxPayloadCache, timeframe, { expiresAt: now + spec.cacheTtlMs, payload }, 12);
  return payload;
}
