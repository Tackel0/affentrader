import type { RendererLayerArgs } from "@luxalgo/vela";
import type { FootprintBar, FootprintLevel, OHLCV, Timeframe } from "@/types/trading";
import { intervalMs, isTickInterval, parseInterval } from "@/lib/market/intervals";
import { marketService } from "@/lib/market/service";
import { BINANCE_SYMBOL, providerOf } from "@/lib/symbolId";
import { executionPriceGrid } from "./priceGrid";
import { footprintRows } from "./math";

export interface LtfSubBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  buyVolume: number;
  sellVolume: number;
  tradesCount?: number;
  exactTakerVolume: boolean;
}

interface LtfCacheEntry {
  bars: LtfSubBar[];
  listeners: Set<() => void>;
  pending?: AbortController;
  pages: number;
  exhausted: boolean;
  failures: number;
  retryAt: number;
}

const MAX_LTF_PAGES = 4;
const PAGE_LIMIT = 1000;
const RETRY_DELAY_MS = 30_000;

/**
 * Picks an optimal lower timeframe for TradingView-style intrabar Footprint
 * construction on higher-timeframe charts (5m, 15m, 1h, 4h, 1D, 1W, etc.).
 * Returns null for 1m/sub-minute/tick charts where tick-level aggTrades apply.
 */
export function selectFootprintLtf(timeframe: string, symbol: string): Timeframe | null {
  if (isTickInterval(timeframe) || !parseInterval(timeframe)) return null;
  const ms = intervalMs(timeframe);
  if (!Number.isFinite(ms) || ms < 3 * 60_000) return null;
  const yahoo = providerOf(symbol) === "yahoo";
  if (ms <= 60 * 60_000) return yahoo && ms >= 30 * 60_000 ? "5m" : "1m";
  if (ms <= 12 * 60 * 60_000) return yahoo ? "15m" : "5m";
  if (ms <= 24 * 60 * 60_000) return "15m";
  return "1h";
}

function splitOhlcvVolume(bar: OHLCV): { buyVolume: number; sellVolume: number } {
  const vol = Number.isFinite(bar.volume) && bar.volume > 0 ? bar.volume : 0;
  if (!(vol > 0)) return { buyVolume: 0, sellVolume: 0 };
  const range = bar.high - bar.low;
  let buyShare = 0.5;
  if (range > 0 && Number.isFinite(range)) {
    const raw = (bar.close - bar.low) / range;
    buyShare = Math.max(0.15, Math.min(0.85, raw));
  } else if (bar.close > bar.open) {
    buyShare = 0.7;
  } else if (bar.close < bar.open) {
    buyShare = 0.3;
  }
  const buyVolume = vol * buyShare;
  return { buyVolume, sellVolume: Math.max(0, vol - buyVolume) };
}

export function parseBinanceLtfRows(rows: unknown): LtfSubBar[] {
  if (!Array.isArray(rows)) return [];
  const out: LtfSubBar[] = [];
  for (const raw of rows) {
    if (!Array.isArray(raw) || raw.length < 6) continue;
    const time = Number(raw[0]);
    const open = Number(raw[1]);
    const high = Number(raw[2]);
    const low = Number(raw[3]);
    const close = Number(raw[4]);
    const volume = Number(raw[5]);
    if (
      !Number.isFinite(time) ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      !Number.isFinite(volume) ||
      !(high > 0) ||
      !(low > 0)
    ) {
      continue;
    }
    const rawTakerBuy = raw.length >= 10 ? Number(raw[9]) : Number.NaN;
    const rawTrades = raw.length >= 9 ? Number(raw[8]) : Number.NaN;
    const hasExactTaker =
      Number.isFinite(rawTakerBuy) && rawTakerBuy >= 0 && rawTakerBuy <= volume * 1.0001;
    let buyVolume: number;
    let sellVolume: number;
    if (hasExactTaker) {
      buyVolume = Math.min(volume, rawTakerBuy);
      sellVolume = Math.max(0, volume - buyVolume);
    } else {
      const split = splitOhlcvVolume({ time, open, high, low, close, volume });
      buyVolume = split.buyVolume;
      sellVolume = split.sellVolume;
    }
    out.push({
      time,
      open,
      high,
      low,
      close,
      volume,
      buyVolume,
      sellVolume,
      tradesCount: Number.isFinite(rawTrades) && rawTrades > 0 ? Math.round(rawTrades) : undefined,
      exactTakerVolume: hasExactTaker,
    });
  }
  out.sort((a, b) => a.time - b.time);
  return out;
}

function findParentCandleTime(
  chartBars: readonly { time: number }[],
  subTime: number,
  barSpanMs: number,
): number | null {
  if (chartBars.length === 0) return null;
  let lo = 0;
  let hi = chartBars.length - 1;
  if (subTime < chartBars[0]!.time) return null;
  if (subTime >= chartBars[hi]!.time + barSpanMs) return null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (chartBars[mid]!.time <= subTime) lo = mid + 1;
    else hi = mid - 1;
  }
  const idx = hi;
  if (idx < 0) return null;
  const start = chartBars[idx]!.time;
  const end = idx + 1 < chartBars.length ? chartBars[idx + 1]!.time : start + barSpanMs;
  return subTime >= start && subTime < end ? start : null;
}

/**
 * Aggregates lower-timeframe sub-bars into canonical FootprintBars aligned to the
 * exact parent chart candles (works for both 00:00 UTC crypto and exchange-session stocks).
 */
export function buildLtfFootprintBars(
  subBars: readonly LtfSubBar[],
  chartBars: readonly Pick<OHLCV, "time" | "open" | "high" | "low" | "close">[],
  timeframe: string,
  settings: {
    step: number;
    ratio: number;
    minimumVolume?: number;
    ignoreZeroOpposite?: boolean;
  },
): FootprintBar[] {
  if (!subBars.length || !chartBars.length || !(settings.step > 0) || !Number.isFinite(settings.step)) {
    return [];
  }
  const barSpanMs = Math.max(60_000, intervalMs(timeframe));
  const grid = executionPriceGrid(settings.step);
  const buckets = new Map<number, Map<number, FootprintLevel>>();

  for (const sub of subBars) {
    if (!(sub.volume > 0)) continue;
    const parentTime = findParentCandleTime(chartBars, sub.time, barSpanMs);
    if (parentTime === null) continue;
    let rows = buckets.get(parentTime);
    if (!rows) {
      rows = new Map<number, FootprintLevel>();
      buckets.set(parentTime, rows);
    }

    const lowIdx = grid.index(Math.min(sub.low, sub.high));
    const highIdx = grid.index(Math.max(sub.low, sub.high));
    const span = highIdx - lowIdx + 1;
    const clampedHighIdx = span > 64 ? lowIdx + 63 : highIdx;
    const bodyLow = Math.min(sub.open, sub.close);
    const bodyHigh = Math.max(sub.open, sub.close);
    const closeIdx = grid.index(sub.close);

    // Weight volume slightly more inside the candle body & close row for accurate POC/VA
    let totalWeight = 0;
    const weights: { idx: number; weight: number }[] = [];
    for (let idx = lowIdx; idx <= clampedHighIdx; idx++) {
      const { lower, upper } = grid.row(idx);
      const mid = (lower + upper) / 2;
      const inBody = mid >= bodyLow && mid <= bodyHigh;
      const isClose = idx === closeIdx;
      const w = (inBody ? 1.8 : 0.8) + (isClose ? 0.6 : 0);
      weights.push({ idx, weight: w });
      totalWeight += w;
    }
    if (!(totalWeight > 0)) continue;

    for (const { idx, weight } of weights) {
      const share = weight / totalWeight;
      let level = rows.get(idx);
      if (!level) {
        const { lower, upper } = grid.row(idx);
        level = {
          price: lower,
          upperPrice: upper,
          rowIndex: idx,
          buyVolume: 0,
          sellVolume: 0,
          imbalance: null,
        };
        rows.set(idx, level);
      }
      level.buyVolume += sub.buyVolume * share;
      level.sellVolume += sub.sellVolume * share;
      if (sub.tradesCount !== undefined) {
        const part = Math.max(1, Math.round(sub.tradesCount * share));
        const buyPart = Math.round(part * (sub.buyVolume / sub.volume));
        level.buyCount = (level.buyCount ?? 0) + buyPart;
        level.sellCount = (level.sellCount ?? 0) + Math.max(0, part - buyPart);
      }
    }
  }

  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([time, rows]) =>
      footprintRows(time, rows, settings.ratio, {
        minimumVolume: settings.minimumVolume,
        ignoreZeroOpposite: settings.ignoreZeroOpposite,
      }),
    );
}

/**
 * Merges real tick-derived FootprintBars with LTF kline FootprintBars.
 * Real tick FootprintBars always take priority for candles that have multi-level
 * tick coverage; LTF bars fill historical candles and sparse initial live bars.
 */
export function mergeTickAndLtfFootprints(
  tickBars: readonly FootprintBar[],
  ltfBars: readonly FootprintBar[],
): FootprintBar[] {
  if (!ltfBars.length) return [...tickBars];
  if (!tickBars.length) return [...ltfBars];
  const merged = new Map<number, FootprintBar>();
  for (const bar of ltfBars) merged.set(bar.time, bar);
  for (const bar of tickBars) {
    const fallback = merged.get(bar.time);
    // Keep real ticks whenever they represent real coverage (>= 2 levels or >= 35% of LTF bar volume)
    if (!fallback || bar.levels.length >= 2 || bar.volume >= fallback.volume * 0.35) {
      merged.set(bar.time, bar);
    }
  }
  return [...merged.values()].sort((a, b) => a.time - b.time);
}

class FootprintLtfBackfillManager {
  private entries = new Map<string, LtfCacheEntry>();

  attach(symbol: string, ltf: Timeframe, changed: () => void) {
    const key = `${symbol}:${ltf}`;
    let entry = this.entries.get(key);
    if (!entry) {
      entry = {
        bars: [],
        listeners: new Set(),
        pages: 0,
        exhausted: false,
        failures: 0,
        retryAt: 0,
      };
      this.entries.set(key, entry);
    }
    entry.listeners.add(changed);
    let closed = false;

    return {
      read: (throughTime?: number): { bars: readonly LtfSubBar[]; loading: boolean } => {
        if (closed) return { bars: [], loading: false };
        this.maybeLoad(symbol, ltf, entry, throughTime);
        return { bars: entry.bars, loading: Boolean(entry.pending) };
      },
      close: () => {
        if (closed) return;
        closed = true;
        entry.listeners.delete(changed);
        if (!entry.listeners.size) {
          entry.pending?.abort();
          this.entries.delete(key);
        }
      },
    };
  }

  private maybeLoad(
    symbol: string,
    ltf: Timeframe,
    entry: LtfCacheEntry,
    throughTime?: number,
  ) {
    if (
      entry.pending ||
      entry.exhausted ||
      entry.pages >= MAX_LTF_PAGES ||
      entry.failures >= 2 ||
      Date.now() < entry.retryAt ||
      (typeof document !== "undefined" && document.hidden)
    ) {
      return;
    }
    const oldest = entry.bars[0]?.time;
    if (oldest !== undefined && throughTime !== undefined && oldest <= throughTime) {
      return;
    }
    const controller = new AbortController();
    entry.pending = controller;
    void this.fetchPage(symbol, ltf, entry, oldest, controller);
  }

  private async fetchPage(
    symbol: string,
    ltf: Timeframe,
    entry: LtfCacheEntry,
    oldestTime: number | undefined,
    controller: AbortController,
  ) {
    try {
      let fetched: LtfSubBar[] = [];
      if (providerOf(symbol) === "binance" && BINANCE_SYMBOL.test(symbol)) {
        const params = new URLSearchParams({
          resource: "klines",
          symbol,
          interval: ltf,
          limit: String(PAGE_LIMIT),
        });
        if (oldestTime !== undefined) {
          params.set("endTime", String(Math.floor(oldestTime - 1)));
        }
        const timeout = AbortSignal.timeout(14_000);
        const signal = AbortSignal.any([controller.signal, timeout]);
        const response = await fetch(`/api/market?${params}`, { signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const rows = (await response.json()) as unknown;
        fetched = parseBinanceLtfRows(rows);
      } else {
        // Non-Binance markets (Yahoo stocks, Hyperliquid, Bybit, Kraken): load once via marketService
        if (entry.pages > 0) {
          entry.exhausted = true;
          return;
        }
        const ohlcv = await marketService.history(symbol, ltf, 1000);
        if (controller.signal.aborted) return;
        fetched = ohlcv.map((bar) => {
          const { buyVolume, sellVolume } = splitOhlcvVolume(bar);
          return {
            ...bar,
            buyVolume,
            sellVolume,
            exactTakerVolume: false,
          };
        });
        entry.exhausted = true;
      }

      if (controller.signal.aborted) return;
      if (!fetched.length) {
        entry.exhausted = true;
      } else {
        const byTime = new Map<number, LtfSubBar>();
        for (const bar of fetched) byTime.set(bar.time, bar);
        for (const bar of entry.bars) byTime.set(bar.time, bar);
        const next = [...byTime.values()].sort((a, b) => a.time - b.time);
        if (next.length === entry.bars.length) {
          entry.exhausted = true;
        } else {
          entry.bars = next;
          entry.pages += 1;
        }
      }
      entry.failures = 0;
      entry.retryAt = 0;
    } catch {
      if (controller.signal.aborted) return;
      entry.failures += 1;
      entry.retryAt = Date.now() + RETRY_DELAY_MS;
    } finally {
      entry.pending = undefined;
      if (!controller.signal.aborted) {
        for (const listener of entry.listeners) listener();
      }
    }
  }
}

const sharedLtfManager = new FootprintLtfBackfillManager();

export function createFootprintLtfBackfill(changed: () => void) {
  let active: {
    key: string;
    ltf: Timeframe;
    session: ReturnType<FootprintLtfBackfillManager["attach"]>;
  } | null = null;

  const clear = () => {
    active?.session.close();
    active = null;
  };

  return {
    read(
      symbol: string,
      timeframe: string,
      enabled: boolean,
      args: Pick<RendererLayerArgs, "bars" | "coords">,
    ): { bars: readonly LtfSubBar[]; ltf: Timeframe | null; loading: boolean } {
      if (!enabled || !symbol) {
        clear();
        return { bars: [], ltf: null, loading: false };
      }
      const ltf = selectFootprintLtf(timeframe, symbol);
      if (!ltf) {
        clear();
        return { bars: [], ltf: null, loading: false };
      }
      const key = `${symbol}:${ltf}`;
      if (active?.key !== key) {
        clear();
        active = { key, ltf, session: sharedLtfManager.attach(symbol, ltf, changed) };
      }
      const range = args.coords.visibleLogicalRange();
      const left = Math.max(0, Math.floor(range.from));
      const throughTime = args.bars[left]?.time;
      const result = active.session.read(throughTime);
      return { ...result, ltf };
    },
    clear,
  };
}
