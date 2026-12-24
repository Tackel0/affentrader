import type { Vela } from "@luxalgo/vela";
import { MAX_HISTORY_BARS } from "@/lib/market/klines";

export type HistoryCompleteReason = "depth" | "genesis" | "aborted";

export interface InfiniteHistoryCheck {
  visibleFrom: number;
  visibleTo: number;
  oldestTime: number;
  barsLoaded: number;
  maxBars?: number;
  reason: HistoryCompleteReason | null;
  inFlight: boolean;
  replayActive: boolean;
  lastAbortedAt: number;
  now: number;
}

const ABORT_COOLDOWN_MS = 3_000;
const PAN_DEBOUNCE_MS = 120;

/**
 * Progressive step size when panning left to load older bars.
 * Starts moderate for snappy initial backfills and accelerates when scrolling deep into the past.
 */
export function computeInfiniteHistoryStep(loadedBars: number, compact: boolean): number {
  if (compact) {
    if (loadedBars < 2_000) return 600;
    if (loadedBars < 6_000) return 1_200;
    return 2_000;
  }
  if (loadedBars < 4_500) return 1_500;
  if (loadedBars < 10_000) return 2_500;
  return 4_000;
}

/**
 * Pure decision function determining whether panning near the left edge of loaded history
 * should trigger an automatic backward history extension.
 */
export function shouldLoadOlderHistory(check: InfiniteHistoryCheck): boolean {
  const maxBars = check.maxBars ?? MAX_HISTORY_BARS;
  if (check.inFlight || check.replayActive) return false;
  if (check.reason === null || check.reason === "genesis") return false;
  if (check.reason === "aborted" && check.now - check.lastAbortedAt < ABORT_COOLDOWN_MS) {
    return false;
  }
  if (!(check.barsLoaded > 0) || check.barsLoaded >= maxBars) return false;
  if (
    !Number.isFinite(check.visibleFrom) ||
    !Number.isFinite(check.visibleTo) ||
    !Number.isFinite(check.oldestTime) ||
    !(check.oldestTime > 0)
  ) {
    return false;
  }
  const visibleSpan = Math.max(0, check.visibleTo - check.visibleFrom);
  // Trigger proactively when panning or zooming within 35% of one viewport width from the oldest loaded candle
  const triggerMargin = Math.max(visibleSpan * 0.35, 1);
  return check.visibleFrom <= check.oldestTime + triggerMargin;
}

export interface InfiniteHistoryOptions {
  compact?: () => boolean;
  enabled?: () => boolean;
  maxBars?: number;
  onLoadingChange?: (loading: boolean) => void;
}

/**
 * Binds automatic infinite left-scroll history loading to a Vela chart instance.
 * Uses Vela's native `setMarket({ symbol, timeframe, bars: nextDepth })` depth-only
 * extension (`extendDepth` -> `backfillHistory`) which prepends older candles in place
 * while preserving the exact viewport and indicator alignment.
 */
export function bindInfiniteHistory(
  chart: Vela,
  options: InfiniteHistoryOptions = {},
): () => void {
  const maxBars = options.maxBars ?? MAX_HISTORY_BARS;
  let marketKey = `${chart.market.symbol ?? ""}:${chart.market.timeframe ?? ""}`;
  let oldestTime = 0;
  let barsLoaded = 0;
  let reason: HistoryCompleteReason | null = null;
  let inFlight = false;
  let lastAbortedAt = 0;
  let lastViewport: { from: number; to: number } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const setInFlight = (next: boolean) => {
    if (inFlight === next) return;
    inFlight = next;
    options.onLoadingChange?.(next);
  };

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const resetForMarket = (nextKey: string) => {
    clearTimer();
    marketKey = nextKey;
    oldestTime = 0;
    barsLoaded = 0;
    reason = null;
    lastAbortedAt = 0;
    setInFlight(false);
  };

  const maybeExtend = () => {
    if (disposed || !lastViewport) return;
    if (options.enabled && !options.enabled()) return;
    const currentKey = `${chart.market.symbol ?? ""}:${chart.market.timeframe ?? ""}`;
    if (currentKey !== marketKey) {
      resetForMarket(currentKey);
      return;
    }
    const ok = shouldLoadOlderHistory({
      visibleFrom: lastViewport.from,
      visibleTo: lastViewport.to,
      oldestTime,
      barsLoaded,
      maxBars,
      reason,
      inFlight,
      replayActive: Boolean(chart.replay?.state?.active),
      lastAbortedAt,
      now: Date.now(),
    });
    if (!ok) return;

    const currentRequested = chart.market.bars ?? barsLoaded;
    const step = computeInfiniteHistoryStep(barsLoaded, Boolean(options.compact?.()));
    const nextDepth = Math.min(maxBars, Math.max(barsLoaded, currentRequested) + step);
    if (nextDepth <= currentRequested && nextDepth <= barsLoaded) return;

    const symbol = chart.market.symbol;
    const timeframe = chart.market.timeframe;
    if (!symbol || !timeframe) return;

    setInFlight(true);
    const activeKey = marketKey;
    void chart
      .setMarket({ symbol, timeframe, bars: nextDepth })
      .catch(() => {
        if (!disposed && marketKey === activeKey) {
          reason = "aborted";
          lastAbortedAt = Date.now();
          setInFlight(false);
        }
      });
  };

  const scheduleCheck = () => {
    if (disposed || inFlight) return;
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      maybeExtend();
    }, PAN_DEBOUNCE_MS);
  };

  const off: Array<() => void> = [];

  off.push(
    chart.on("market:changed", (m) => {
      const nextKey = `${m.symbol ?? ""}:${m.timeframe ?? ""}`;
      if (nextKey !== marketKey) {
        resetForMarket(nextKey);
      }
    }),
  );

  off.push(
    chart.on("history:complete", (report) => {
      if (disposed) return;
      const currentKey = `${chart.market.symbol ?? ""}:${chart.market.timeframe ?? ""}`;
      if (currentKey !== marketKey) marketKey = currentKey;
      oldestTime = report.oldestTime;
      barsLoaded = report.barsLoaded;
      reason = report.reason;
      if (report.reason === "aborted") {
        lastAbortedAt = Date.now();
      }
      setInFlight(false);
      // If the user is still parked near the left edge (or zoomed out wide) and more depth exists, seamlessly continue one chunk
      if (report.reason === "depth") {
        if (!lastViewport && typeof chart.getVisibleRange === "function") {
          const range = chart.getVisibleRange();
          if (range) lastViewport = range;
        }
        if (lastViewport) scheduleCheck();
      }
    }),
  );

  off.push(
    chart.on("viewport:changed", (vp) => {
      if (disposed) return;
      lastViewport = vp;
      scheduleCheck();
    }),
  );

  return () => {
    disposed = true;
    clearTimer();
    setInFlight(false);
    for (const unsub of off) unsub();
  };
}
