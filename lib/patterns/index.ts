import type { OHLCV } from "@/types/trading";
import {
  CANDLE_PATTERNS,
  detectCandlePatterns,
  type Bias,
} from "./candles";
import { CHART_PATTERNS, detectChartPatterns, type PatternLine } from "./chart";
import {
  ELLIOTT_PATTERNS,
  detectElliottWaves,
  type ElliottHit,
  type ElliottProjection,
  type ElliottWavePoint,
} from "./elliott";
import type {
  OverlayBox,
  OverlayMarker,
  OverlayPrimitive,
  OverlaySegment,
} from "@/lib/chart/overlays";

export { CANDLE_PATTERNS, CHART_PATTERNS, ELLIOTT_PATTERNS, detectElliottWaves };
export type { Bias, ElliottHit, ElliottProjection, ElliottWavePoint };

export type PatternKind = "candlestick" | "chart" | "elliott";

export interface PatternHit {
  key: string;
  id: string;
  name: string;
  kind: PatternKind;
  bias: Bias;
  description: string;
  startIndex: number;
  endIndex: number;
  /** Open time of the bar where the formation completed. */
  time: number;
  confidence: number;
  confirmed: boolean;
  lines: PatternLine[];
  targetPrice?: number;
  invalidationPrice?: number;
  wavePoints?: ElliottWavePoint[];
  projection?: ElliottProjection;
  summary?: string;
  fibScore?: number;
}

export interface PatternOptions {
  candlestick: boolean;
  chart: boolean;
  /** Elliott Wave impulse (1-5), active Wave 4->(5) setups, and A-B-C corrections. */
  elliott?: boolean;
  /** Pattern ids to hide; everything else in the enabled families shows. */
  disabled: string[];
  minConfidence: number;
  /** Only detect over the most recent N bars (keeps big histories fast). */
  lookback: number;
}

/** Frequent, low-signal formations stay off until the user opts in. */
export const NOISY_PATTERNS = [
  "doji",
  "spinning-top",
  "inside-bar",
  "outside-bar",
  "bullish-marubozu",
  "bearish-marubozu",
  "rectangle",
  "tweezer-top",
  "tweezer-bottom",
  "bullish-harami",
  "bearish-harami",
];

export const DEFAULT_PATTERN_OPTIONS: PatternOptions = {
  candlestick: true,
  chart: true,
  elliott: true,
  disabled: NOISY_PATTERNS,
  minConfidence: 0.55,
  lookback: 300,
};

const MAX_CANDLE_HITS = 40;
const MAX_CHART_HITS = 10;
const MAX_ELLIOTT_HITS = 2;

export function allPatternIds(): { id: string; name: string; kind: PatternKind; bias: Bias }[] {
  return [
    ...ELLIOTT_PATTERNS.map((p) => ({ id: p.id, name: p.name, kind: "elliott" as const, bias: p.bias })),
    ...CHART_PATTERNS.map((p) => ({ id: p.id, name: p.name, kind: "chart" as const, bias: p.bias })),
    ...CANDLE_PATTERNS.map((p) => ({ id: p.id, name: p.name, kind: "candlestick" as const, bias: p.bias })),
  ];
}

export function detectPatterns(
  bars: readonly OHLCV[],
  options: PatternOptions = DEFAULT_PATTERN_OPTIONS,
): PatternHit[] {
  const offset = Math.max(0, bars.length - options.lookback);
  const window = bars.slice(offset);
  const hits: PatternHit[] = [];
  const enabled = (id: string) => !options.disabled.includes(id);

  const candleHits: PatternHit[] = [];
  if (options.candlestick)
    for (const hit of detectCandlePatterns(window, {
      ids: CANDLE_PATTERNS.map((p) => p.id).filter(enabled),
    })) {
      if (hit.confidence < options.minConfidence) continue;
      const index = hit.index + offset;
      candleHits.push({
        key: `${hit.id}:${index}`,
        id: hit.id,
        name: hit.name,
        kind: "candlestick",
        bias: hit.bias,
        description: hit.description,
        startIndex: index - hit.length + 1,
        endIndex: index,
        time: bars[index].time,
        confidence: hit.confidence,
        confirmed: true,
        lines: [],
      });
    }
  // One formation per candle (the most reliable), newest first, capped.
  const bestPerCandle = new Map<number, PatternHit>();
  for (const hit of candleHits) {
    const current = bestPerCandle.get(hit.endIndex);
    if (!current || hit.confidence > current.confidence)
      bestPerCandle.set(hit.endIndex, hit);
  }
  hits.push(
    ...[...bestPerCandle.values()]
      .sort((a, b) => b.endIndex - a.endIndex)
      .slice(0, MAX_CANDLE_HITS),
  );

  const shiftLine = (line: PatternLine): PatternLine => ({
    ...line,
    from: { ...line.from, index: line.from.index + offset },
    to: { ...line.to, index: line.to.index + offset },
  });

  const chartHits: PatternHit[] = [];
  if (options.chart)
    for (const hit of detectChartPatterns(window, {
      ids: CHART_PATTERNS.map((p) => p.id).filter(enabled),
    })) {
      if (hit.confidence < options.minConfidence) continue;
      const endIndex = hit.endIndex + offset;
      chartHits.push({
        key: `${hit.id}:${endIndex}`,
        id: hit.id,
        name: hit.name,
        kind: "chart",
        bias: hit.bias,
        description: hit.description,
        startIndex: hit.startIndex + offset,
        endIndex,
        time: bars[endIndex].time,
        confidence: hit.confidence,
        confirmed: hit.confirmed,
        targetPrice: hit.targetPrice,
        invalidationPrice: hit.invalidationPrice,
        lines: hit.lines.map(shiftLine),
      });
    }
  hits.push(
    ...chartHits
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, MAX_CHART_HITS),
  );

  if (options.elliott ?? true) {
    const elliottHits = detectElliottWaves(window, {
      ids: ELLIOTT_PATTERNS.map((p) => p.id).filter(enabled),
      maxHits: MAX_ELLIOTT_HITS,
    });
    for (const ew of elliottHits) {
      if (ew.confidence < options.minConfidence) continue;
      const endIndex = ew.endIndex + offset;
      hits.push({
        key: `${ew.id}:${ew.degree}:${endIndex}`,
        id: ew.id,
        name: ew.name,
        kind: "elliott",
        bias: ew.bias,
        description: ew.summary,
        summary: ew.summary,
        startIndex: ew.startIndex + offset,
        endIndex,
        time: bars[endIndex].time,
        confidence: ew.confidence,
        confirmed: ew.confirmed,
        fibScore: ew.fibScore,
        targetPrice: ew.targetPrice,
        invalidationPrice: ew.invalidationPrice,
        wavePoints: ew.points.map((pt) => ({ ...pt, index: pt.index + offset })),
        projection: ew.projection
          ? { ...ew.projection, fromIndex: ew.projection.fromIndex + offset }
          : undefined,
        lines: ew.lines.map(shiftLine),
      });
    }
  }

  return hits.sort((a, b) => a.endIndex - b.endIndex);
}

const COLORS: Record<Bias, string> = {
  bullish: "#089981",
  bearish: "#f23645",
  neutral: "#787b86",
};

const ELLIOTT_COLORS: Record<Bias, { wave: string; projection: string; zoneFill: string }> = {
  bullish: {
    wave: "#38bdf8",
    projection: "#22c55e",
    zoneFill: "rgba(34, 197, 94, 0.13)",
  },
  bearish: {
    wave: "#c084fc",
    projection: "#f43f5e",
    zoneFill: "rgba(244, 63, 94, 0.13)",
  },
  neutral: {
    wave: "#a78bfa",
    projection: "#94a3b8",
    zoneFill: "rgba(148, 163, 184, 0.12)",
  },
};

function fmtOverlayPrice(price: number): string {
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (abs >= 10) return price.toFixed(2);
  if (abs >= 1) return price.toFixed(3);
  return price.toFixed(5);
}

/** Estimate bar duration in ms from the recent candle series for forward projections. */
function estimateBarStepMs(bars: readonly OHLCV[]): number {
  if (bars.length < 2) return 60_000;
  const diffs: number[] = [];
  for (let i = Math.max(1, bars.length - 12); i < bars.length; i++) {
    const d = bars[i].time - bars[i - 1].time;
    if (d > 0) diffs.push(d);
  }
  if (!diffs.length) return 60_000;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

/** Convert Elliott Wave hits into rich numbered chart overlays (legs, wave labels, projections & invalidation). */
export function elliottWaveOverlays(
  hits: readonly PatternHit[],
  bars: readonly OHLCV[],
): OverlayPrimitive[] {
  if (!bars.length) return [];
  const out: OverlayPrimitive[] = [];
  const barStep = estimateBarStepMs(bars);
  const timeAt = (index: number) => {
    if (index < 0) return bars[0].time;
    if (index < bars.length) return bars[index].time;
    return bars[bars.length - 1].time + (index - (bars.length - 1)) * barStep;
  };

  for (const hit of hits) {
    if (hit.kind !== "elliott") continue;
    const palette = ELLIOTT_COLORS[hit.bias];

    // 1. Connected Elliott wave legs
    for (const line of hit.lines) {
      const seg: OverlaySegment = {
        kind: "segment",
        from: { time: timeAt(line.from.index), price: line.from.price },
        to: { time: timeAt(line.to.index), price: line.to.price },
        color: palette.wave,
        width: 2.25,
      };
      out.push(seg);
    }

    // 2. Numbered pivot labels: (0), (1), (2), (3), (4), (5) or (A), (B), (C)
    if (hit.wavePoints?.length) {
      for (const pt of hit.wavePoints) {
        const marker: OverlayMarker = {
          kind: "marker",
          time: pt.time,
          price: pt.price,
          shape: "circle",
          color: palette.wave,
          label: pt.label,
          position: pt.kind === "high" ? "above" : "below",
        };
        out.push(marker);
      }
    }

    // 3. Active Wave (5) Fibonacci projection line + target zone box + Wave 1 invalidation
    if (hit.projection) {
      const proj = hit.projection;
      const fromTime = timeAt(proj.fromIndex);
      const toTime = timeAt(Math.max(bars.length - 1, proj.fromIndex) + proj.barsAhead);
      const projSeg: OverlaySegment = {
        kind: "segment",
        from: { time: fromTime, price: proj.fromPrice },
        to: { time: toTime, price: proj.targetMid },
        color: palette.projection,
        width: 2,
        dash: [6, 4],
        label: proj.label,
      };
      out.push(projSeg);

      const zoneStart = timeAt(Math.max(proj.fromIndex, bars.length - 1));
      const zoneBox: OverlayBox = {
        kind: "box",
        time1: zoneStart,
        time2: toTime,
        price1: proj.targetHigh,
        price2: proj.targetLow,
        fill: palette.zoneFill,
        stroke: palette.projection,
        label: `EW (5) Ziel ${fmtOverlayPrice(proj.targetLow)}–${fmtOverlayPrice(proj.targetHigh)}`,
      };
      out.push(zoneBox);

      if (hit.invalidationPrice !== undefined) {
        const invSeg: OverlaySegment = {
          kind: "segment",
          from: { time: timeAt(hit.startIndex), price: hit.invalidationPrice },
          to: { time: toTime, price: hit.invalidationPrice },
          color: "#f59e0b",
          width: 1.25,
          dash: [3, 3],
          label: `EW Inv. ${fmtOverlayPrice(hit.invalidationPrice)}`,
        };
        out.push(invSeg);
      }
    } else if (hit.targetPrice !== undefined) {
      // Completed 1-5 impulse or A-B-C: show subtle projected next target marker
      const endBar = bars[hit.endIndex];
      if (endBar) {
        const toTime = timeAt(Math.max(hit.endIndex + 8, bars.length + 6));
        out.push({
          kind: "segment",
          from: { time: endBar.time, price: hit.targetPrice },
          to: { time: toTime, price: hit.targetPrice },
          color: palette.projection,
          width: 1.25,
          dash: [4, 4],
          label: `EW Ziel ${fmtOverlayPrice(hit.targetPrice)}`,
        });
      }
    }
  }

  return out;
}

/** Convert pattern hits into overlay primitives (markers, trend lines, targets & Elliott Waves). */
export function patternOverlays(
  hits: readonly PatternHit[],
  bars: readonly OHLCV[],
): OverlayPrimitive[] {
  if (!bars.length) return [];
  const out: OverlayPrimitive[] = [];
  const barStep = estimateBarStepMs(bars);
  const timeAt = (index: number) => {
    if (index < 0) return bars[0].time;
    if (index < bars.length) return bars[index].time;
    return bars[bars.length - 1].time + (index - (bars.length - 1)) * barStep;
  };

  for (const hit of hits) {
    if (hit.kind === "elliott") continue;
    const bar = bars[hit.endIndex];
    if (!bar) continue;
    if (hit.kind === "candlestick") {
      const bearish = hit.bias === "bearish";
      const marker: OverlayMarker = {
        kind: "marker",
        time: bar.time,
        price: bearish ? bar.high : bar.low,
        shape: hit.bias === "neutral" ? "diamond" : bearish ? "triangleDown" : "triangleUp",
        color: COLORS[hit.bias],
        label: hit.name,
        position: bearish ? "above" : "below",
      };
      out.push(marker);
    } else {
      for (const line of hit.lines) {
        const segment: OverlaySegment = {
          kind: "segment",
          from: { time: timeAt(line.from.index), price: line.from.price },
          to: { time: timeAt(line.to.index), price: line.to.price },
          color: COLORS[hit.bias],
          width: line.label === "Neckline" ? 2 : 1.5,
          dash: line.label === "Neckline" ? [6, 4] : undefined,
          label: line.label === "Neckline" || line.label === "Pole" || line.label === "Handle" ? line.label : undefined,
        };
        out.push(segment);
      }
      // Show measured-move target projection on recent / confirmed chart formations
      if (hit.targetPrice !== undefined && (hit.confirmed || bars.length - 1 - hit.endIndex <= 35)) {
        const targetEnd = timeAt(Math.max(hit.endIndex + 10, bars.length + 6));
        out.push({
          kind: "segment",
          from: { time: bar.time, price: hit.targetPrice },
          to: { time: targetEnd, price: hit.targetPrice },
          color: COLORS[hit.bias],
          width: 1.25,
          dash: [4, 4],
          label: `Ziel ${fmtOverlayPrice(hit.targetPrice)}`,
        });
      }
      out.push({
        kind: "marker",
        time: bar.time,
        price: hit.bias === "bearish" ? bar.high : bar.low,
        shape: "flag",
        color: COLORS[hit.bias],
        label: `${hit.name}${hit.confirmed ? " ✓" : ""}`,
        position: hit.bias === "bearish" ? "above" : "below",
      });
    }
  }

  // Append Elliott Wave overlays on top so numbered wave counts stay razor-sharp
  out.push(...elliottWaveOverlays(hits, bars));

  return out;
}
