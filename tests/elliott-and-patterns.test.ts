import { describe, expect, it } from "vitest";
import type { OHLCV } from "@/types/trading";
import {
  allPatternIds,
  DEFAULT_PATTERN_OPTIONS,
  detectElliottWaves,
  detectPatterns,
  elliottWaveOverlays,
  patternOverlays,
} from "@/lib/patterns";
import { detectChartPatterns } from "@/lib/patterns/chart";
import { analyzeChart, buildAiAnalysisOverlays, DEFAULT_AI_ANALYSIS_LAYERS } from "@/lib/analysis/aiChartAnalysis";

/** Generate smooth OHLCV candles interpolating piecewise-linearly across key turning points. */
function synthFromWaypoints(waypoints: ReadonlyArray<{ bar: number; price: number }>, baseTime = 1_700_000_000_000): OHLCV[] {
  const totalBars = waypoints[waypoints.length - 1].bar + 1;
  const bars: OHLCV[] = [];
  let seg = 0;
  for (let i = 0; i < totalBars; i++) {
    while (seg + 1 < waypoints.length - 1 && i >= waypoints[seg + 1].bar) {
      seg++;
    }
    const a = waypoints[seg];
    const b = waypoints[seg + 1];
    const span = Math.max(1, b.bar - a.bar);
    const t = Math.max(0, Math.min(1, (i - a.bar) / span));
    const close = a.price + (b.price - a.price) * t;
    const prevClose = i > 0 ? bars[i - 1].close : close;
    const spread = Math.max(0.25, close * 0.004);
    bars.push({
      time: baseTime + i * 3_600_000,
      open: prevClose,
      high: Math.max(prevClose, close) + spread * 0.5,
      low: Math.min(prevClose, close) - spread * 0.5,
      close,
      volume: 1000 + (i % 5) * 150,
    });
  }
  return bars;
}

describe("Elliott Wave & Upgraded Pattern Recognition", () => {
  it("detects a textbook bullish 5-wave Elliott Impulse (0-1-2-3-4-5) with valid Fib score and overlays", () => {
    // 0: 100 -> 1: 120 (+20) -> 2: 110 (-50%) -> 3: 145 (+35 = 1.75x W1) -> 4: 132 (-37% of W3, > W1=120) -> 5: 155 (+23)
    const bars = synthFromWaypoints([
      { bar: 0, price: 108 },
      { bar: 10, price: 100 }, // (0)
      { bar: 24, price: 120 }, // (1)
      { bar: 34, price: 110 }, // (2)
      { bar: 54, price: 145 }, // (3)
      { bar: 66, price: 132 }, // (4)
      { bar: 82, price: 155 }, // (5)
      { bar: 86, price: 151 },
    ]);

    const hits = detectElliottWaves(bars);
    const impulse = hits.find((h) => h.id === "elliott-impulse-bull");
    expect(impulse).toBeDefined();
    expect(impulse!.points.map((p) => p.label)).toEqual(["(0)", "(1)", "(2)", "(3)", "(4)", "(5)"]);
    expect(impulse!.fibScore).toBeGreaterThan(0.5);
    expect(impulse!.confidence).toBeGreaterThan(0.6);

    const patternHits = detectPatterns(bars, {
      ...DEFAULT_PATTERN_OPTIONS,
      candlestick: false,
      chart: false,
      elliott: true,
    });
    expect(patternHits.some((h) => h.kind === "elliott" && h.id === "elliott-impulse-bull")).toBe(true);

    const overlays = elliottWaveOverlays(patternHits, bars);
    expect(overlays.filter((o) => o.kind === "segment").length).toBeGreaterThanOrEqual(5);
    expect(overlays.filter((o) => o.kind === "marker").map((m) => m.label)).toContain("(3)");
  });

  it("strictly rejects invalid Elliott impulses when Wave 4 overlaps Wave 1 territory", () => {
    // Wave 1 peaks at 120, Wave 4 drops to 114 (< 120) -> MUST NOT be counted as a valid 5-wave impulse!
    const bars = synthFromWaypoints([
      { bar: 0, price: 108 },
      { bar: 10, price: 100 }, // 0
      { bar: 22, price: 120 }, // 1
      { bar: 32, price: 110 }, // 2
      { bar: 50, price: 142 }, // 3
      { bar: 62, price: 114 }, // 4 overlaps W1 (120)!
      { bar: 76, price: 150 }, // 5
      { bar: 80, price: 148 },
    ]);

    const hits = detectElliottWaves(bars);
    expect(hits.some((h) => h.id === "elliott-impulse-bull")).toBe(false);
    expect(hits.some((h) => h.id === "elliott-wave5-bull")).toBe(false);
  });

  it("detects an active Wave 4 -> (5) Long setup with Fibonacci projection box and Wave 1 invalidation", () => {
    const bars = synthFromWaypoints([
      { bar: 0, price: 106 },
      { bar: 10, price: 100 }, // (0)
      { bar: 24, price: 120 }, // (1)
      { bar: 34, price: 110 }, // (2)
      { bar: 54, price: 144 }, // (3) -> +34 = 1.7x W1
      { bar: 66, price: 131 }, // (4) -> 38.2% retrace, well above W1=120
      { bar: 71, price: 136 }, // turning up into Wave (5)
    ]);

    const hits = detectElliottWaves(bars);
    const setup = hits.find((h) => h.id === "elliott-wave5-bull");
    expect(setup).toBeDefined();
    expect(setup!.projection).toBeDefined();
    expect(setup!.projection!.targetMid).toBeGreaterThan(145);
    expect(setup!.invalidationPrice).toBeCloseTo(120, 0);

    const patternHits = detectPatterns(bars, {
      ...DEFAULT_PATTERN_OPTIONS,
      candlestick: false,
      chart: false,
      elliott: true,
    });
    const overlays = patternOverlays(patternHits, bars);
    expect(overlays.some((o) => o.kind === "box" && o.label?.includes("EW (5)"))).toBe(true);
    expect(overlays.some((o) => o.kind === "segment" && o.label?.includes("EW Inv."))).toBe(true);
  });

  it("detects a downward A-B-C ZigZag correction with bullish reversal bias", () => {
    const bars = synthFromWaypoints([
      { bar: 0, price: 120 },
      { bar: 14, price: 150 }, // (0) high
      { bar: 28, price: 130 }, // (A) -20
      { bar: 40, price: 141 }, // (B) +11 (55% retrace of A)
      { bar: 56, price: 121 }, // (C) -20 (100% of A)
      { bar: 62, price: 126 }, // turning back up
    ]);

    const hits = detectElliottWaves(bars);
    const abc = hits.find((h) => h.id === "elliott-abc-bull");
    expect(abc).toBeDefined();
    expect(abc!.bias).toBe("bullish");
    expect(abc!.points.map((p) => p.label)).toEqual(["(0)", "(A)", "(B)", "(C)"]);
  });

  it("detects Cup and Handle with measured-move target and includes Elliott Wave inside AI Chart Analysis", () => {
    const bars = synthFromWaypoints([
      { bar: 0, price: 85 },
      { bar: 12, price: 100 }, // left rim
      { bar: 22, price: 89 },
      { bar: 32, price: 82 }, // rounded bottom
      { bar: 42, price: 89 },
      { bar: 52, price: 100.2 }, // right rim
      { bar: 59, price: 95.5 }, // shallow handle
      { bar: 67, price: 103.5 }, // breakout
    ]);

    const chartHits = detectChartPatterns(bars, { ids: ["cup-and-handle"] });
    expect(chartHits.length).toBeGreaterThanOrEqual(1);
    expect(chartHits[0].confirmed).toBe(true);
    expect(chartHits[0].targetPrice).toBeGreaterThan(112);

    // Verify catalog exposes Elliott + new Chart patterns
    const catalogIds = allPatternIds().map((p) => p.id);
    expect(catalogIds).toContain("elliott-impulse-bull");
    expect(catalogIds).toContain("elliott-wave5-bull");
    expect(catalogIds).toContain("cup-and-handle");
    expect(catalogIds).toContain("bull-pennant");

    // Verify AI Chart Analysis integrates Elliott Wave cleanly and honors the elliott layer toggle
    const impulseBars = synthFromWaypoints([
      { bar: 0, price: 108 },
      { bar: 12, price: 100 },
      { bar: 26, price: 120 },
      { bar: 36, price: 110 },
      { bar: 56, price: 145 },
      { bar: 68, price: 132 },
      { bar: 74, price: 137 },
    ]);
    const report = analyzeChart({ symbol: "BTCUSDT", timeframe: "1h", bars: impulseBars });
    expect(report.elliottWave).toBeTruthy();
    expect(report.bullets.some((b) => b.includes("Elliott Wave KI:"))).toBe(true);

    const withEw = buildAiAnalysisOverlays(report, { ...DEFAULT_AI_ANALYSIS_LAYERS, elliott: true });
    const withoutEw = buildAiAnalysisOverlays(report, { ...DEFAULT_AI_ANALYSIS_LAYERS, elliott: false });
    expect(withEw.length).toBeGreaterThan(withoutEw.length);
  });
});
