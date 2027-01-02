"use client";
import { useEffect, useRef } from "react";
import type { Vela } from "@luxalgo/vela";
import { marketService } from "@/lib/market/service";
import { useChartStore } from "@/stores/useChartStore";
import { compareSymbols, runFormula } from "@/lib/chart/compare";
import {
  onOverlayChange,
  setOverlay,
  type OverlayLine,
} from "@/lib/chart/overlays";
import { detectPatterns, patternOverlays } from "@/lib/patterns";
import {liquidationPrices} from "@/lib/trading/quotes";
import { tradingOverlays } from "@/lib/trading/overlays";
import { activeAccount, usePaperStore } from "@/stores/usePaperStore";
import { useChallengeStore } from "@/stores/useChallengeStore";
import { useStrategyStore } from "@/stores/useStrategyStore";
import { strategyOverlays } from "@/lib/strategy/overlay";
import type { CompareSeries, OHLCV } from "@/types/trading";
import { invalidateCanvasLayers } from "@/lib/chart/canvasLayer";
import { useSetupJournal } from "@/stores/useSetupJournal";
import { setupOverlays } from "@/lib/screener/setupJournal";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import {
  computeOptionsPriceScale,
  optionsWallOverlays,
  resolveOptionsTarget,
} from "@/lib/market/optionsAnalytics";
import { fetchOptionsChain } from "@/hooks/useOptionsChain";
import {
  analyzeChart,
  buildAiAnalysisOverlays,
  higherTimeframeFor,
} from "@/lib/analysis/aiChartAnalysis";

/** Cell id the active chart paints under (see `bindCellContext`). */
export const PRIMARY_CELL = "primary";

export function buildCompareLine(
  series: CompareSeries,
  data: Record<string, readonly OHLCV[]>,
  timeline: readonly number[],
): OverlayLine {
  const expression =
    series.kind === "symbol" ? (series.symbol ?? "") : (series.expression ?? "");
  const { points } = runFormula(expression, data, timeline);
  return {
    kind: "line",
    id: series.id,
    label: series.label,
    color: series.color,
    width: series.lineWidth,
    scale: series.scale,
    points,
  };
}

/**
 * Keeps the primary chart's overlay layer current: comparison / formula
 * lines and detected patterns. Both recompute when the market or the live
 * bar stream changes, throttled so a busy feed cannot saturate the main thread.
 */
export function useOverlays(chart: Vela | null) {
  useEffect(() => {
    if (!chart) return;
    const off = onOverlayChange((cellId) => {
      if (cellId === PRIMARY_CELL) invalidateCanvasLayers(cellId);
    });
    return () => {
      off();
    };
  }, [chart]);

  const compares = useChartStore((s) => s.compares);
  const symbol = useChartStore((s) => s.symbol);
  const timeframe = useChartStore((s) => s.timeframe);
  const epoch = useChartStore((s) => s.feedEpoch);
  const setup = useSetupJournal(state => state.records.find(row => row.id === state.chartId));
  const replay = useWorkspaceStore(state => state.replay.active);
  useEffect(() => {
    if (chart && setup?.symbol === symbol && !replay) setOverlay(PRIMARY_CELL, "setup", setupOverlays(setup));
    return () => setOverlay(PRIMARY_CELL, "setup", []);
  }, [chart, setup, symbol, replay]);
  useEffect(() => {
    if (!chart) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const active = compares.filter((c) => c.visible);
    if (!active.length) {
      setOverlay(PRIMARY_CELL, "compare", []);
      return;
    }
    const run = async () => {
      const timeline = useChartStore.getState().candles.map((b) => b.time);
      if (!timeline.length) return;
      const lines: OverlayLine[] = [];
      for (const series of active) {
        try {
          const needed = compareSymbols(series);
          if (!needed.length) throw new Error("Enter a symbol or formula.");
          const data: Record<string, readonly OHLCV[]> = {};
          const depth = Math.min(20000, Math.max(600, timeline.length));
          for (const name of needed)
            data[name] =
              name === symbol
                ? useChartStore.getState().candles
                : await marketService.history(name, timeframe, depth);
          if (disposed) return;
          lines.push(buildCompareLine(series, data, timeline));
          if (series.error)
            useChartStore.setState((s) => ({
              compares: s.compares.map((c) =>
                c.id === series.id ? { ...c, error: undefined } : c,
              ),
            }));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (series.error !== message)
            useChartStore.setState((s) => ({
              compares: s.compares.map((c) =>
                c.id === series.id ? { ...c, error: message } : c,
              ),
            }));
        }
      }
      if (!disposed) setOverlay(PRIMARY_CELL, "compare", lines);
    };
    const schedule = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        void run();
      }, 400);
    };
    schedule();
    const offs = [
      marketService.subscribe(symbol, timeframe, schedule),
      ...active.flatMap((series) =>
        compareSymbols(series)
          .filter((name) => name !== symbol)
          .map((name) => marketService.subscribe(name, timeframe, schedule)),
      ),
    ];
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      offs.forEach((off) => off());
    };
    // The error field is rewritten by this effect; it must not retrigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    chart,
    symbol,
    timeframe,
    epoch,
    JSON.stringify(
      compares.map((c) => [c.id, c.kind, c.symbol, c.expression, c.color, c.lineWidth, c.scale, c.visible, c.label]),
    ),
  ]);

  const patternsOn = useChartStore((s) => s.patternsOn);
  const options = useChartStore((s) => s.patternOptions);
  const replayCursor = useWorkspaceStore((s) => (s.replay.active ? s.replay.cursorTime : null));
  useEffect(() => {
    if (!chart) return;
    if (!patternsOn) {
      setOverlay(PRIMARY_CELL, "patterns", []);
      useChartStore.getState().set({ patternHits: [] });
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      timer = null;
      const allBars = useChartStore.getState().candles;
      const bars = replay && replayCursor !== null ? allBars.filter((b) => b.time <= replayCursor) : allBars;
      if (bars.length < 20) {
        setOverlay(PRIMARY_CELL, "patterns", []);
        useChartStore.getState().set({ patternHits: [] });
        return;
      }
      const hits = detectPatterns(bars, options);
      useChartStore.getState().set({ patternHits: hits });
      setOverlay(PRIMARY_CELL, "patterns", patternOverlays(hits, bars));
    };
    const schedule = () => {
      if (!timer) timer = setTimeout(run, replay ? 120 : 600);
    };
    const onLiveTick = () => {
      if (replay) return;
      if (typeof document !== "undefined" && document.hidden) return;
      schedule();
    };
    schedule();
    const off = marketService.subscribe(symbol, timeframe, onLiveTick);
    return () => {
      if (timer) clearTimeout(timer);
      off();
    };
  }, [chart, symbol, timeframe, epoch, patternsOn, options, replay, replayCursor]);

  // Positions, working orders and fills of the active trading account (Paper, Replay, or WSB 100k Challenge).
  useEffect(() => {
    if (!chart) return;
    const activeTradingState = () => {
      const paper = usePaperStore.getState();
      const challenge = useChallengeStore.getState();
      const challengeActive =
        paper.mode !== "replay" && challenge.tradingMode === "challenge" && Boolean(challenge.me);
      return {
        paper,
        challengeActive,
        account: challengeActive && challenge.me ? challenge.me.account : activeAccount(paper),
        challengeMarks: challengeActive && challenge.me ? challenge.me.marks : undefined,
      };
    };
    const refresh = () => {
      const { paper, challengeActive, account, challengeMarks } = activeTradingState();
      const symbolNow = useChartStore.getState().symbol;
      const paperPrice =
        paper.mode === "live"
          ? liquidationPrices(paper.live, paper.prices, paper.liveBooks, paper.liveSources)[symbolNow]
          : paper.prices[symbolNow];
      const mark = paperPrice ?? (challengeActive ? challengeMarks?.[symbolNow] : undefined);
      setOverlay(PRIMARY_CELL, "trading", tradingOverlays(account, symbolNow, mark));
    };
    refresh();
    let last = 0;
    const expiry = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (activeTradingState().account.positions.some((p) => p.symbol === symbol)) refresh();
    }, 1000);
    const offPaper = usePaperStore.subscribe((state, previous) => {
      // Price ticks only matter for the P&L label, so they are throttled.
      const accountChanged =
        state.live !== previous.live || state.replay !== previous.replay || state.mode !== previous.mode;
      const now = Date.now();
      if (accountChanged || now - last > 1000) {
        last = now;
        refresh();
      }
    });
    const offChallenge = useChallengeStore.subscribe((state, previous) => {
      if (state.me !== previous.me || state.tradingMode !== previous.tradingMode) {
        last = Date.now();
        refresh();
      }
    });
    return () => {
      offPaper();
      offChallenge();
      clearInterval(expiry);
      setOverlay(PRIMARY_CELL, "trading", []);
    };
  }, [chart, symbol]);

  // Dividends and splits of stocks and ETFs.
  const marketEvents = useChartStore((s) => s.marketEvents[s.symbol]);
  const loaded = useChartStore((s) => s.candles.length > 0);
  useEffect(() => {
    if (!chart) return;
    const bars = useChartStore.getState().candles;
    if (!marketEvents || !bars.length) {
      setOverlay(PRIMARY_CELL, "events", []);
      return;
    }
    const first = bars[0].time;
    const at = (time: number) => {
      let lo = 0;
      let hi = bars.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (bars[mid].time < time) lo = mid + 1;
        else hi = mid;
      }
      return bars[lo];
    };
    setOverlay(PRIMARY_CELL, "events", [
      ...marketEvents.dividends
        .filter((d) => d.time >= first)
        .map((d) => ({
          kind: "marker" as const,
          time: at(d.time).time,
          price: at(d.time).low,
          shape: "circle" as const,
          color: "#ff9800",
          label: `D ${d.amount}`,
          position: "below" as const,
        })),
      ...marketEvents.splits
        .filter((s) => s.time >= first)
        .map((s) => ({
          kind: "marker" as const,
          time: at(s.time).time,
          price: at(s.time).high,
          shape: "diamond" as const,
          color: "#9c27b0",
          label: `Split ${s.numerator}:${s.denominator}`,
          position: "above" as const,
        })),
    ]);
    return () => setOverlay(PRIMARY_CELL, "events", []);
  }, [chart, marketEvents, loaded, timeframe, symbol]);

  // Trades of the latest backtest, when it matches this chart.
  const strategyReport = useStrategyStore((s) => s.report);
  const showTrades = useStrategyStore((s) => s.showOnChart);
  const focusTrade = useStrategyStore((s) => s.focusTrade);
  useEffect(() => {
    if (
      !chart ||
      !strategyReport ||
      !showTrades ||
      strategyReport.market.symbol !== symbol ||
      strategyReport.market.timeframe !== timeframe
    ) {
      setOverlay(PRIMARY_CELL, "strategy", []);
      return;
    }
    setOverlay(PRIMARY_CELL, "strategy", strategyOverlays(strategyReport, focusTrade));
    return () => setOverlay(PRIMARY_CELL, "strategy", []);
  }, [chart, strategyReport, showTrades, focusTrade, symbol, timeframe]);

  // Zero-API-key Options Walls (Call Wall, Put Wall, Gamma Flip, Max Pain, Expected Move ±1σ),
  // including automatic mapping for tokenized stocks/indices/commodities on Hyperliquid, Bybit, Binance & Kraken.
  const optionsWallsOn = useChartStore((s) => s.optionsWallsOn);
  const optionsWallsConfig = useChartStore((s) => s.optionsWallsConfig);
  const optionsHasBars = useChartStore((s) => s.candles.length > 0);
  const optionsAnalyticsRef = useRef<{
    symbol: string;
    expiry: "near" | "nearest";
    data: import("@/lib/market/optionsAnalytics").OptionsAnalytics;
  } | null>(null);
  const optionsConfigRef = useRef(optionsWallsConfig);
  optionsConfigRef.current = optionsWallsConfig;

  const optionsExpiry: "near" | "nearest" = optionsWallsConfig.expiryMode === "nearest" ? "nearest" : "near";

  useEffect(() => {
    const target = resolveOptionsTarget(symbol);
    if (!chart || !optionsWallsOn || replay || !target) {
      setOverlay(PRIMARY_CELL, "options", []);
      return;
    }
    let cancelled = false;
    const resolveChartPrice = (): number | undefined => {
      const state = useChartStore.getState();
      const q = state.quotes[symbol]?.price;
      if (q && q > 0) return q;
      const last = state.candles[state.candles.length - 1]?.close;
      return last && last > 0 ? last : undefined;
    };
    const sourceTag = target.mappedFrom
      ? target.scaleToChartPrice
        ? `${target.display}→Chart`
        : target.display
      : undefined;
    const load = () => {
      fetchOptionsChain(symbol, optionsExpiry)
        .then((analytics) => {
          if (!cancelled) {
            optionsAnalyticsRef.current = { symbol, expiry: optionsExpiry, data: analytics };
            setOverlay(
              PRIMARY_CELL,
              "options",
              optionsWallOverlays(analytics, optionsConfigRef.current, {
                chartPrice: resolveChartPrice(),
                scaleToChartPrice: target.scaleToChartPrice,
                sourceTag,
              }),
            );
          }
        })
        .catch(() => {
          if (!cancelled) setOverlay(PRIMARY_CELL, "options", []);
        });
    };
    load();
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      load();
    }, 120_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      setOverlay(PRIMARY_CELL, "options", []);
    };
  }, [chart, optionsWallsOn, optionsExpiry, symbol, replay, optionsHasBars]);

  // Repaint Options Walls synchronously when visibility toggles change (no refetch, no flicker)
  useEffect(() => {
    const target = resolveOptionsTarget(symbol);
    const cached = optionsAnalyticsRef.current;
    if (!chart || !optionsWallsOn || replay || !target || !cached) return;
    if (cached.symbol !== symbol || cached.expiry !== optionsExpiry) return;
    const state = useChartStore.getState();
    const q = state.quotes[symbol]?.price;
    const last = state.candles[state.candles.length - 1]?.close;
    const chartPrice = q && q > 0 ? q : last && last > 0 ? last : undefined;
    const sourceTag = target.mappedFrom
      ? target.scaleToChartPrice
        ? `${target.display}→Chart`
        : target.display
      : undefined;
    setOverlay(
      PRIMARY_CELL,
      "options",
      optionsWallOverlays(cached.data, optionsWallsConfig, {
        chartPrice,
        scaleToChartPrice: target.scaleToChartPrice,
        sourceTag,
      }),
    );
  }, [chart, optionsWallsOn, optionsWallsConfig, optionsExpiry, symbol, replay]);

  // Zero-API-key Institutional AI Chart Analysis (Structure, Trendlines, Supply/Demand, FVGs, Fib, S/R, POC & Trade Setup).
  const aiAnalysisOn = useChartStore((s) => s.aiAnalysisOn);
  const aiAnalysisLayers = useChartStore((s) => s.aiAnalysisLayers);
  const aiLayersRef = useRef(aiAnalysisLayers);
  aiLayersRef.current = aiAnalysisLayers;

  useEffect(() => {
    if (!chart || !aiAnalysisOn) {
      setOverlay(PRIMARY_CELL, "ai-analysis", []);
      if (!aiAnalysisOn && useChartStore.getState().aiAnalysisReport !== null) {
        useChartStore.getState().set({ aiAnalysisReport: null });
      }
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cachedOpt: import("@/lib/market/optionsAnalytics").OptionsAnalytics | null = null;
    let cachedHtf: { timeframe: string; bars: OHLCV[] } | null = null;

    const runAnalysis = () => {
      timer = null;
      if (cancelled) return;
      const state = useChartStore.getState();
      const bars =
        replay && replayCursor !== null
          ? state.candles.filter((b) => b.time <= replayCursor)
          : state.candles;
      if (bars.length < 20) {
        setOverlay(PRIMARY_CELL, "ai-analysis", []);
        return;
      }
      const target = replay ? null : resolveOptionsTarget(symbol);
      const lastClose = bars[bars.length - 1]?.close;
      const optScale =
        !replay && cachedOpt && target?.scaleToChartPrice
          ? computeOptionsPriceScale(cachedOpt.spot, lastClose, true)
          : 1;
      const report = analyzeChart({
        symbol,
        timeframe,
        bars,
        options: replay ? null : cachedOpt,
        optionsScale: optScale,
        htf: replay ? null : cachedHtf,
      });
      state.set({ aiAnalysisReport: report });
      setOverlay(PRIMARY_CELL, "ai-analysis", buildAiAnalysisOverlays(report, aiLayersRef.current));
    };

    const schedule = () => {
      if (replay) return;
      if (typeof document !== "undefined" && document.hidden) return;
      if (!timer) timer = setTimeout(runAnalysis, 250);
    };

    // Run immediately on loaded (or replayed) candles for instant visual feedback
    runAnalysis();

    // Enrich asynchronously with Higher-Timeframe (HTF) trend confluence (live mode only to avoid look-ahead in Replay)
    const htfTf = !replay ? higherTimeframeFor(timeframe) : null;
    if (htfTf) {
      marketService
        .history(symbol, htfTf, 120)
        .then((htfBars) => {
          if (!cancelled && htfBars.length >= 30) {
            cachedHtf = { timeframe: htfTf, bars: htfBars };
            runAnalysis();
          }
        })
        .catch(() => {
          // Chart analysis works standalone without HTF data
        });
    }

    // Optionally enrich with live Options Walls confluence when symbol supports options (live mode only)
    const optTarget = !replay ? resolveOptionsTarget(symbol) : null;
    if (optTarget) {
      fetchOptionsChain(symbol, "near")
        .then((opt) => {
          if (!cancelled) {
            cachedOpt = opt;
            runAnalysis();
          }
        })
        .catch(() => {
          // Chart analysis works standalone without options data
        });
    }

    const off = marketService.subscribe(symbol, timeframe, schedule);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      off();
      setOverlay(PRIMARY_CELL, "ai-analysis", []);
    };
  }, [chart, aiAnalysisOn, symbol, timeframe, epoch, replay, replayCursor, optionsHasBars]);

  // Repaint AI Chart Analysis overlays synchronously when layer toggles change (no re-analysis / options refetch)
  useEffect(() => {
    if (!chart || !aiAnalysisOn) return;
    const report = useChartStore.getState().aiAnalysisReport;
    if (!report || report.symbol !== symbol || report.timeframe !== timeframe) return;
    setOverlay(PRIMARY_CELL, "ai-analysis", buildAiAnalysisOverlays(report, aiAnalysisLayers));
  }, [chart, aiAnalysisOn, aiAnalysisLayers, symbol, timeframe, replay, replayCursor]);
}
