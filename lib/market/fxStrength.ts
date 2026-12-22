/**
 * Pure FX Currency Strength, 28-Pair Cross Matrix & Central Bank Carry analytics.
 * Uses only the 7 USD-anchored Yahoo FX series to reconstruct all 28 G8 crosses
 * mathematically arbitrage-free (`log(A/B) = log(A/USD) - log(B/USD)`).
 */

export const FX_CURRENCIES = ["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD"] as const;
export type FxCurrency = (typeof FX_CURRENCIES)[number];

export const FX_TIMEFRAMES = ["5m", "15m", "30m", "1h", "4h", "1d", "1w", "1M"] as const;
export type FxTimeframe = (typeof FX_TIMEFRAMES)[number];

export type FxStrengthMode = "impulse" | "trend";

export interface FxCurrencyMeta {
  code: FxCurrency;
  name: string;
  centralBank: string;
  centralBankFull: string;
  policyRateName: string;
  bond10yName: string;
  /** Yahoo ticker against USD, null for USD itself. */
  usdTicker: string | null;
  /** true when quote is CURR/USD (EURUSD=X), false when USD/CURR (USDJPY=X). */
  directUsdQuote: boolean;
}

export const FX_CURRENCY_META: Record<FxCurrency, FxCurrencyMeta> = {
  USD: {
    code: "USD",
    name: "US-Dollar",
    centralBank: "Fed",
    centralBankFull: "Federal Reserve",
    policyRateName: "Fed Funds",
    bond10yName: "US 10Y Treasury",
    usdTicker: null,
    directUsdQuote: true,
  },
  EUR: {
    code: "EUR",
    name: "Euro",
    centralBank: "EZB",
    centralBankFull: "Europäische Zentralbank",
    policyRateName: "Einlagezins",
    bond10yName: "DE 10Y Bund",
    usdTicker: "EURUSD=X",
    directUsdQuote: true,
  },
  GBP: {
    code: "GBP",
    name: "Britisches Pfund",
    centralBank: "BoE",
    centralBankFull: "Bank of England",
    policyRateName: "Bank Rate / SONIA",
    bond10yName: "UK 10Y Gilt",
    usdTicker: "GBPUSD=X",
    directUsdQuote: true,
  },
  JPY: {
    code: "JPY",
    name: "Japanischer Yen",
    centralBank: "BoJ",
    centralBankFull: "Bank of Japan",
    policyRateName: "BoJ Call Rate",
    bond10yName: "JP 10Y JGB",
    usdTicker: "USDJPY=X",
    directUsdQuote: false,
  },
  CHF: {
    code: "CHF",
    name: "Schweizer Franken",
    centralBank: "SNB",
    centralBankFull: "Schweizerische Nationalbank",
    policyRateName: "SNB Leitzins",
    bond10yName: "CH 10Y Eidg.",
    usdTicker: "USDCHF=X",
    directUsdQuote: false,
  },
  AUD: {
    code: "AUD",
    name: "Australischer Dollar",
    centralBank: "RBA",
    centralBankFull: "Reserve Bank of Australia",
    policyRateName: "RBA Cash Rate",
    bond10yName: "AU 10Y Bond",
    usdTicker: "AUDUSD=X",
    directUsdQuote: true,
  },
  NZD: {
    code: "NZD",
    name: "Neuseeland-Dollar",
    centralBank: "RBNZ",
    centralBankFull: "Reserve Bank of New Zealand",
    policyRateName: "RBNZ OCR",
    bond10yName: "NZ 10Y Bond",
    usdTicker: "NZDUSD=X",
    directUsdQuote: true,
  },
  CAD: {
    code: "CAD",
    name: "Kanadischer Dollar",
    centralBank: "BoC",
    centralBankFull: "Bank of Canada",
    policyRateName: "BoC Overnight",
    bond10yName: "CA 10Y Bond",
    usdTicker: "USDCAD=X",
    directUsdQuote: false,
  },
};

/** Standard interbank base-currency priority order for all 28 G8 crosses. */
const BASE_PRIORITY: Record<FxCurrency, number> = {
  EUR: 1,
  GBP: 2,
  AUD: 3,
  NZD: 4,
  USD: 5,
  CAD: 6,
  CHF: 7,
  JPY: 8,
};

export interface FxBarPoint {
  time: number; // ms epoch
  close: number;
}

export interface FxCurrencyStrengthEntry {
  currency: FxCurrency;
  /** Normalized 0..100 score (100 = strongest, 0 = weakest in this snapshot). */
  score: number;
  /** Raw equal-weighted return vs. the other 7 G8 currencies (%). */
  returnPct: number;
  /** Change in 0..100 score vs. the previous candle snapshot. */
  deltaScore: number;
  /** Spot rate vs USD (e.g. EURUSD = 1.085, USDJPY = 154.2, USD = 1). */
  usdRate: number;
}

export interface FxStrengthSnapshot {
  /** 0 = current/latest candle, 1 = 1 candle ago, etc. */
  candlesAgo: number;
  time: number;
  entries: FxCurrencyStrengthEntry[];
}

export interface FxCentralBankRow {
  currency: FxCurrency;
  centralBank: string;
  centralBankFull: string;
  policyRate: number | null;
  policyRatePrev: number | null;
  policyRateChangeBps: number | null;
  policyRateDate: string | null;
  policyRateSource: string;
  bond10y: number | null;
  bond10yPrev: number | null;
  bond10yChangeBps: number | null;
  bond10yDate: string | null;
  stance: "hawkish" | "neutral" | "dovish";
  carryVsUsdBps: number | null;
  bondSpreadVsUsBps: number | null;
}

export interface FxMacroDriver {
  id: string;
  label: string;
  symbol: string;
  price: number;
  changePct: number | null;
  unit: string;
}

export interface FxCrossPairRow {
  pair: string; // e.g. "EUR/USD"
  yahooSymbol: string; // e.g. "YF:EURUSD=X"
  base: FxCurrency;
  quote: FxCurrency;
  rate: number;
  changePct: number;
  baseScore: number;
  quoteScore: number;
  /** baseScore - quoteScore (-100..+100). Positive = long base / short quote. */
  strengthSpread: number;
  /** (basePolicyRate - quotePolicyRate) * 100 in bps, null if rate unavailable. */
  carryBps: number | null;
  /** (base10Y - quote10Y) * 100 in bps, null if bond yield unavailable. */
  bondSpreadBps: number | null;
  bias: "long" | "short" | "neutral";
  /** Combined confluence score (0..100) for ranking top actionable pairs. */
  confluenceScore: number;
}

export interface FxTerminalPayload {
  timeframe: FxTimeframe;
  updatedAt: number;
  source: string;
  /** Snapshots ordered [current (candlesAgo=0), 1 ago, 2 ago, ...]. */
  impulseSnapshots: FxStrengthSnapshot[];
  trendSnapshots: FxStrengthSnapshot[];
  crosses: FxCrossPairRow[];
  centralBanks: FxCentralBankRow[];
  macroDrivers: FxMacroDriver[];
  us10y2ySpread: number | null;
}

/**
 * Aligns 7 USD-anchor FX bar series onto a common sorted timestamp grid using
 * forward-fill (carry-last-observation) so minor Yahoo timestamp gaps never drop a currency.
 */
export function alignFxUsdSeries(
  seriesByCurrency: Partial<Record<Exclude<FxCurrency, "USD">, readonly FxBarPoint[]>>,
  maxPoints = 64,
): { times: number[]; usdRates: Record<FxCurrency, number[]> } {
  const nonUsd = FX_CURRENCIES.filter((c): c is Exclude<FxCurrency, "USD"> => c !== "USD");

  // Collect all valid timestamps from available series
  const timeSet = new Set<number>();
  const sortedByCur = new Map<Exclude<FxCurrency, "USD">, FxBarPoint[]>();

  for (const cur of nonUsd) {
    const pts = (seriesByCurrency[cur] ?? [])
      .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.close) && p.close > 0)
      .sort((a, b) => a.time - b.time);
    if (pts.length >= 2) {
      sortedByCur.set(cur, pts);
      for (const p of pts) timeSet.add(p.time);
    }
  }

  const allTimes = [...timeSet].sort((a, b) => a - b);
  if (allTimes.length < 2 || sortedByCur.size < 3) {
    return {
      times: [],
      usdRates: { USD: [], EUR: [], GBP: [], JPY: [], CHF: [], AUD: [], NZD: [], CAD: [] },
    };
  }

  // Forward-fill each currency across the union grid, starting once all active series have at least 1 observation
  const firstAvailableTime = Math.max(...[...sortedByCur.values()].map((pts) => pts[0].time));
  const commonTimes = allTimes.filter((t) => t >= firstAvailableTime).slice(-maxPoints);
  if (commonTimes.length < 2) {
    return {
      times: [],
      usdRates: { USD: [], EUR: [], GBP: [], JPY: [], CHF: [], AUD: [], NZD: [], CAD: [] },
    };
  }

  const usdRates: Record<FxCurrency, number[]> = {
    USD: commonTimes.map(() => 1),
    EUR: [],
    GBP: [],
    JPY: [],
    CHF: [],
    AUD: [],
    NZD: [],
    CAD: [],
  };

  for (const cur of nonUsd) {
    const pts = sortedByCur.get(cur);
    if (!pts) {
      usdRates[cur] = commonTimes.map(() => 1);
      continue;
    }
    let idx = 0;
    let last = pts[0].close;
    const aligned: number[] = [];
    for (const t of commonTimes) {
      while (idx < pts.length && pts[idx].time <= t) {
        last = pts[idx].close;
        idx++;
      }
      aligned.push(last);
    }
    usdRates[cur] = aligned;
  }

  return { times: commonTimes, usdRates };
}

/**
 * Resamples hourly bars into 4-hour UTC buckets (taking each bucket's last close).
 */
export function resampleTo4h(bars: readonly FxBarPoint[]): FxBarPoint[] {
  const bucketMs = 4 * 3_600_000;
  const byBucket = new Map<number, FxBarPoint>();
  for (const b of bars) {
    if (!Number.isFinite(b.time) || !Number.isFinite(b.close) || b.close <= 0) continue;
    const key = Math.floor(b.time / bucketMs) * bucketMs;
    const existing = byBucket.get(key);
    if (!existing || b.time >= existing.time) {
      byBucket.set(key, { time: key, close: b.close });
    }
  }
  return [...byBucket.values()].sort((a, b) => a.time - b.time);
}

/**
 * Converts a currency's USD spot rate to log-value of 1 unit of `currency` in USD.
 * - Direct quote (EURUSD = 1.08): log(1.08)
 * - Indirect quote (USDJPY = 155): -log(155)
 * - USD: 0
 */
function logValueInUsd(currency: FxCurrency, usdRate: number): number {
  if (currency === "USD" || !(usdRate > 0)) return 0;
  const meta = FX_CURRENCY_META[currency];
  return meta.directUsdQuote ? Math.log(usdRate) : -Math.log(usdRate);
}

/**
 * Computes normalized 0..100 Currency Strength snapshots across the G8 currencies
 * for playback (`candlesAgo = 0 .. maxSnapshots - 1`).
 *
 * - `impulse` mode: single-candle return + light 3-candle stabilizer (matches live candle-by-candle meters).
 * - `trend` mode: multi-candle momentum blend (4-bar + 10-bar ROC) for directional swing bias.
 */
export function computeCurrencyStrengthSnapshots(
  times: readonly number[],
  usdRates: Record<FxCurrency, readonly number[]>,
  mode: FxStrengthMode,
  maxSnapshots = 16,
): FxStrengthSnapshot[] {
  const n = times.length;
  if (n < 2) return [];

  const computeRawAt = (idx: number): Record<FxCurrency, number> => {
    const out = {} as Record<FxCurrency, number>;
    const evalDelta = (lookback: number): Record<FxCurrency, number> => {
      const prevIdx = Math.max(0, idx - lookback);
      const deltas: Record<FxCurrency, number> = {
        USD: 0, EUR: 0, GBP: 0, JPY: 0, CHF: 0, AUD: 0, NZD: 0, CAD: 0,
      };
      let mean = 0;
      for (const cur of FX_CURRENCIES) {
        const curVal = logValueInUsd(cur, usdRates[cur][idx]);
        const prevVal = logValueInUsd(cur, usdRates[cur][prevIdx]);
        const d = curVal - prevVal;
        deltas[cur] = d;
        mean += d;
      }
      mean /= FX_CURRENCIES.length;
      const avgCross: Record<FxCurrency, number> = {
        USD: 0, EUR: 0, GBP: 0, JPY: 0, CHF: 0, AUD: 0, NZD: 0, CAD: 0,
      };
      // Equal-weighted return vs. the other 7 currencies: (8/7) * (d_c - mean)
      const factor = FX_CURRENCIES.length / (FX_CURRENCIES.length - 1);
      for (const cur of FX_CURRENCIES) {
        avgCross[cur] = (deltas[cur] - mean) * factor;
      }
      return avgCross;
    };

    if (mode === "impulse") {
      const d1 = evalDelta(1);
      const d3 = evalDelta(Math.min(3, idx));
      for (const cur of FX_CURRENCIES) {
        out[cur] = d1[cur] * 0.72 + d3[cur] * 0.28;
      }
    } else {
      const d4 = evalDelta(Math.min(4, idx));
      const d10 = evalDelta(Math.min(10, idx));
      const d20 = evalDelta(Math.min(20, idx));
      for (const cur of FX_CURRENCIES) {
        out[cur] = d4[cur] * 0.45 + d10[cur] * 0.35 + d20[cur] * 0.2;
      }
    }
    return out;
  };

  const scoreAt = (idx: number): Map<FxCurrency, { score: number; returnPct: number }> => {
    const raw = computeRawAt(idx);
    const vals = FX_CURRENCIES.map((c) => raw[c]);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = maxV - minV;
    const map = new Map<FxCurrency, { score: number; returnPct: number }>();
    for (const cur of FX_CURRENCIES) {
      const score = span > 1e-9 ? Math.round(((raw[cur] - minV) / span) * 100) : 50;
      map.set(cur, {
        score: Math.max(0, Math.min(100, score)),
        returnPct: Number((raw[cur] * 100).toFixed(3)),
      });
    }
    return map;
  };

  const count = Math.min(maxSnapshots, n - 1);
  const snapshots: FxStrengthSnapshot[] = [];

  for (let ago = 0; ago < count; ago++) {
    const idx = n - 1 - ago;
    const curScores = scoreAt(idx);
    const prevScores = idx > 1 ? scoreAt(idx - 1) : curScores;

    const entries: FxCurrencyStrengthEntry[] = FX_CURRENCIES.map((cur) => {
      const curItem = curScores.get(cur)!;
      const prevItem = prevScores.get(cur)!;
      return {
        currency: cur,
        score: curItem.score,
        returnPct: curItem.returnPct,
        deltaScore: curItem.score - prevItem.score,
        usdRate: usdRates[cur][idx],
      };
    }).sort((a, b) => b.score - a.score || b.returnPct - a.returnPct);

    snapshots.push({
      candlesAgo: ago,
      time: times[idx],
      entries,
    });
  }

  return snapshots;
}

/**
 * Computes exact live cross rates, timeframe % change, strength spread, carry differential,
 * and actionable confluence scores for all 28 G8 FX pairs.
 */
export function computeFxCrossMatrix(params: {
  usdRates: Record<FxCurrency, readonly number[]>;
  latestStrength: readonly FxCurrencyStrengthEntry[];
  centralBanks: readonly FxCentralBankRow[];
}): FxCrossPairRow[] {
  const { usdRates, latestStrength, centralBanks } = params;
  const n = usdRates.USD.length;
  if (n < 2) return [];

  const scoreByCur = new Map(latestStrength.map((e) => [e.currency, e.score] as const));
  const bankByCur = new Map(centralBanks.map((b) => [b.currency, b] as const));

  const crossRateAt = (base: FxCurrency, quote: FxCurrency, idx: number): number => {
    const lvBase = logValueInUsd(base, usdRates[base][idx]);
    const lvQuote = logValueInUsd(quote, usdRates[quote][idx]);
    return Math.exp(lvBase - lvQuote);
  };

  const pairs: FxCrossPairRow[] = [];
  for (let i = 0; i < FX_CURRENCIES.length; i++) {
    for (let j = i + 1; j < FX_CURRENCIES.length; j++) {
      const c1 = FX_CURRENCIES[i];
      const c2 = FX_CURRENCIES[j];
      const base = BASE_PRIORITY[c1] < BASE_PRIORITY[c2] ? c1 : c2;
      const quote = base === c1 ? c2 : c1;

      const rate = crossRateAt(base, quote, n - 1);
      const prevRate = crossRateAt(base, quote, Math.max(0, n - 2));
      const changePct = prevRate > 0 ? Number((((rate - prevRate) / prevRate) * 100).toFixed(3)) : 0;

      const baseScore = scoreByCur.get(base) ?? 50;
      const quoteScore = scoreByCur.get(quote) ?? 50;
      const strengthSpread = baseScore - quoteScore;

      const baseBank = bankByCur.get(base);
      const quoteBank = bankByCur.get(quote);
      const carryBps =
        baseBank?.policyRate !== null &&
        baseBank?.policyRate !== undefined &&
        quoteBank?.policyRate !== null &&
        quoteBank?.policyRate !== undefined
          ? Math.round((baseBank.policyRate - quoteBank.policyRate) * 100)
          : null;
      const bondSpreadBps =
        baseBank?.bond10y !== null &&
        baseBank?.bond10y !== undefined &&
        quoteBank?.bond10y !== null &&
        quoteBank?.bond10y !== undefined
          ? Math.round((baseBank.bond10y - quoteBank.bond10y) * 100)
          : null;

      const bias: "long" | "short" | "neutral" =
        strengthSpread >= 25 ? "long" : strengthSpread <= -25 ? "short" : "neutral";

      // Confluence score (0..100): strength divergence + bonus when carry agrees with strength direction
      const absStrength = Math.abs(strengthSpread);
      const carryBonus =
        carryBps !== null && Math.sign(carryBps) === Math.sign(strengthSpread)
          ? Math.min(20, Math.abs(carryBps) / 18)
          : 0;
      const confluenceScore = Math.min(100, Math.round(absStrength * 0.8 + carryBonus));

      const decimals = quote === "JPY" ? 3 : 5;
      pairs.push({
        pair: `${base}/${quote}`,
        yahooSymbol: `YF:${base}${quote}=X`,
        base,
        quote,
        rate: Number(rate.toFixed(decimals)),
        changePct,
        baseScore,
        quoteScore,
        strengthSpread,
        carryBps,
        bondSpreadBps,
        bias,
        confluenceScore,
      });
    }
  }

  return pairs.sort((a, b) => b.confluenceScore - a.confluenceScore || Math.abs(b.strengthSpread) - Math.abs(a.strengthSpread));
}

export function formatFxRate(pair: string, rate: number): string {
  if (!Number.isFinite(rate) || !(rate > 0)) return "—";
  return pair.endsWith("/JPY") || pair.includes("JPY") ? rate.toFixed(3) : rate.toFixed(4);
}
