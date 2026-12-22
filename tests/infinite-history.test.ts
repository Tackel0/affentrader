import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import type { Vela } from "@luxalgo/vela";
import {
  bindInfiniteHistory,
  computeInfiniteHistoryStep,
  shouldLoadOlderHistory,
} from "@/lib/chart/infiniteHistory";

function createFakeVela(initial: { symbol: string; timeframe: string; bars: number }) {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const market = { ...initial };
  const replay = { state: { active: false } };
  const setMarket = vi.fn(async (next: { symbol?: string; timeframe?: string; bars?: number }) => {
    Object.assign(market, next);
  });

  const chart = {
    market,
    replay,
    setMarket,
    on: (event: string, cb: (payload: unknown) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(cb);
      return () => listeners.get(event)?.delete(cb);
    },
  };

  const emit = (event: string, payload: unknown) => {
    for (const cb of listeners.get(event) ?? []) cb(payload);
  };

  return { chart: chart as unknown as Vela, emit, setMarket, market, replay };
}

describe("Infinite Left-Scroll Chart History", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("steps depth progressively faster on desktop vs compact mobile viewports", () => {
    expect(computeInfiniteHistoryStep(1_500, false)).toBe(1_500);
    expect(computeInfiniteHistoryStep(5_000, false)).toBe(2_500);
    expect(computeInfiniteHistoryStep(12_000, false)).toBe(4_000);
    expect(computeInfiniteHistoryStep(500, true)).toBe(600);
    expect(computeInfiniteHistoryStep(3_000, true)).toBe(1_200);
  });

  it("triggers older-history loading near the left edge and stops cleanly at genesis or replay", () => {
    const base = {
      visibleFrom: 1_000_000,
      visibleTo: 2_000_000,
      oldestTime: 900_000, // within 25% of visibleSpan (250_000) -> 900k + 250k = 1.15M >= 1.0M
      barsLoaded: 1_500,
      maxBars: 20_000,
      reason: "depth" as const,
      inFlight: false,
      replayActive: false,
      lastAbortedAt: 0,
      now: 10_000,
    };
    expect(shouldLoadOlderHistory(base)).toBe(true);
    expect(shouldLoadOlderHistory({ ...base, visibleFrom: 1_500_000 })).toBe(false);
    expect(shouldLoadOlderHistory({ ...base, reason: "genesis" })).toBe(false);
    expect(shouldLoadOlderHistory({ ...base, replayActive: true })).toBe(false);
    expect(shouldLoadOlderHistory({ ...base, inFlight: true })).toBe(false);
    expect(shouldLoadOlderHistory({ ...base, barsLoaded: 20_000 })).toBe(false);
    expect(shouldLoadOlderHistory({ ...base, reason: "aborted", lastAbortedAt: 9_000, now: 10_000 })).toBe(false);
    expect(shouldLoadOlderHistory({ ...base, reason: "aborted", lastAbortedAt: 5_000, now: 10_000 })).toBe(true);
  });

  it("auto-extends chart depth via setMarket when panning left and stops on genesis", async () => {
    const { chart, emit, setMarket } = createFakeVela({
      symbol: "BTCUSDT",
      timeframe: "15m",
      bars: 1_500,
    });
    const loadingStates: boolean[] = [];
    const unbind = bindInfiniteHistory(chart, {
      compact: () => false,
      onLoadingChange: (v) => loadingStates.push(v),
    });

    // Initial load finishes at depth 1,500
    emit("history:complete", { reason: "depth", oldestTime: 10_000_000, barsLoaded: 1_500 });

    // Pan near the right edge -> should NOT load older bars
    emit("viewport:changed", { from: 15_000_000, to: 16_000_000 });
    await vi.advanceTimersByTimeAsync(200);
    expect(setMarket).not.toHaveBeenCalled();

    // Pan left near oldestTime (10_000_000) -> should extend to 3,000 bars
    emit("viewport:changed", { from: 10_100_000, to: 11_100_000 });
    await vi.advanceTimersByTimeAsync(200);
    expect(setMarket).toHaveBeenCalledTimes(1);
    expect(setMarket).toHaveBeenCalledWith({ symbol: "BTCUSDT", timeframe: "15m", bars: 3_000 });
    expect(loadingStates).toContain(true);

    // Backfill completes with genesis -> loading clears and further left pans do NOT trigger requests
    emit("history:complete", { reason: "genesis", oldestTime: 6_000_000, barsLoaded: 2_800 });
    expect(loadingStates.at(-1)).toBe(false);

    emit("viewport:changed", { from: 6_000_000, to: 7_000_000 });
    await vi.advanceTimersByTimeAsync(300);
    expect(setMarket).toHaveBeenCalledTimes(1);

    // Switching symbol resets genesis lock cleanly
    emit("market:changed", { symbol: "YF:SPY", timeframe: "1D" });
    chart.market.symbol = "YF:SPY";
    chart.market.timeframe = "1D";
    chart.market.bars = 1_500;
    emit("history:complete", { reason: "depth", oldestTime: 20_000_000, barsLoaded: 1_500 });
    emit("viewport:changed", { from: 20_050_000, to: 21_050_000 });
    await vi.advanceTimersByTimeAsync(200);
    expect(setMarket).toHaveBeenCalledTimes(2);
    expect(setMarket).toHaveBeenLastCalledWith({ symbol: "YF:SPY", timeframe: "1D", bars: 3_000 });

    unbind();
  });
});
