import type { OHLCV } from "@/types/trading";
import { atr, lastValue, rsi } from "@/lib/ta";
import type { Bias } from "./candles";
import type { PatternLine } from "./chart";

export interface ElliottWavePoint {
  index: number;
  time: number;
  price: number;
  label: string;
  kind: "high" | "low";
}

export interface ElliottProjection {
  fromIndex: number;
  fromPrice: number;
  targetLow: number;
  targetMid: number;
  targetHigh: number;
  barsAhead: number;
  label: string;
}

export interface ElliottHit {
  id: string;
  name: string;
  bias: Bias;
  description: string;
  degree: "Minor" | "Intermediate";
  phase: "impulse-complete" | "wave-5-setup" | "abc-complete";
  startIndex: number;
  endIndex: number;
  confidence: number;
  confirmed: boolean;
  fibScore: number; // 0..1
  invalidationPrice: number;
  targetPrice: number;
  points: ElliottWavePoint[];
  projection?: ElliottProjection;
  lines: PatternLine[];
  summary: string;
}

export interface ElliottPatternInfo {
  id: string;
  name: string;
  bias: Bias;
  description: string;
}

export const ELLIOTT_PATTERNS: ElliottPatternInfo[] = [
  {
    id: "elliott-impulse-bull",
    name: "Elliott Impulse (1-5) Bull",
    bias: "bullish",
    description: "5-Wellen-Aufwärtsimpuls nach klassischen Elliott-Regeln (W2 > 0, W3 nie kürzeste, W4 überlappt W1 nicht).",
  },
  {
    id: "elliott-impulse-bear",
    name: "Elliott Impulse (1-5) Bear",
    bias: "bearish",
    description: "5-Wellen-Abwärtsimpuls nach klassischen Elliott-Regeln (W2 < 0, W3 nie kürzeste, W4 überlappt W1 nicht).",
  },
  {
    id: "elliott-wave5-bull",
    name: "Elliott Welle 4 → (5) Long",
    bias: "bullish",
    description: "Aktiver Aufwärtsimpuls nach Welle-4-Korrektur mit Fibonacci-Projektion für Welle (5) und W1-Invalidierung.",
  },
  {
    id: "elliott-wave5-bear",
    name: "Elliott Welle 4 → (5) Short",
    bias: "bearish",
    description: "Aktiver Abwärtsimpuls nach Welle-4-Gegenbewegung mit Fibonacci-Projektion für Welle (5) und W1-Invalidierung.",
  },
  {
    id: "elliott-abc-bull",
    name: "Elliott A-B-C Korrektur (Bull)",
    bias: "bullish",
    description: "Abgeschlossene abwärtsgerichtete A-B-C ZigZag-Korrektur mit Fibonacci-Symmetrie (potenzielle Impuls-Wiederaufnahme).",
  },
  {
    id: "elliott-abc-bear",
    name: "Elliott A-B-C Korrektur (Bear)",
    bias: "bearish",
    description: "Abgeschlossene aufwärtsgerichtete A-B-C Gegenbewegung mit Fibonacci-Symmetrie (potenzielle Fortsetzung abwärts).",
  },
];

interface ZigZagPivot {
  index: number;
  time: number;
  price: number;
  kind: "high" | "low";
}

function fmtCompactPrice(price: number): string {
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (abs >= 10) return price.toFixed(2);
  if (abs >= 1) return price.toFixed(3);
  return price.toFixed(5);
}

/**
 * Extracts strictly alternating swing highs and lows using an ATR-adaptive ZigZag.
 * This removes micro-bar noise while preserving genuine structural wave turning points.
 */
export function extractZigZagPivots(
  bars: readonly OHLCV[],
  atrMultiplier: number,
  minPctMove = 0.008,
): ZigZagPivot[] {
  if (bars.length < 15) return [];
  const atrSeries = atr(bars, 14);
  const fallbackAtr = lastValue(atrSeries) || bars[bars.length - 1].close * 0.015;
  const thresholdAt = (i: number) => {
    const a = atrSeries[i];
    const validAtr = Number.isFinite(a) && a > 0 ? a : fallbackAtr;
    return Math.max(validAtr * atrMultiplier, bars[i].close * minPctMove);
  };

  let direction: 0 | 1 | -1 = 0;
  let extremeHigh = { index: 0, price: bars[0].high };
  let extremeLow = { index: 0, price: bars[0].low };
  const pivots: ZigZagPivot[] = [];

  for (let i = 1; i < bars.length; i++) {
    const bar = bars[i];
    const thr = thresholdAt(i);

    if (direction === 0) {
      if (bar.high > extremeHigh.price) extremeHigh = { index: i, price: bar.high };
      if (bar.low < extremeLow.price) extremeLow = { index: i, price: bar.low };

      if (extremeHigh.price - bar.low >= thr && extremeHigh.index < i) {
        pivots.push({
          index: extremeHigh.index,
          time: bars[extremeHigh.index].time,
          price: extremeHigh.price,
          kind: "high",
        });
        direction = -1;
        extremeLow = { index: i, price: bar.low };
      } else if (bar.high - extremeLow.price >= thr && extremeLow.index < i) {
        pivots.push({
          index: extremeLow.index,
          time: bars[extremeLow.index].time,
          price: extremeLow.price,
          kind: "low",
        });
        direction = 1;
        extremeHigh = { index: i, price: bar.high };
      }
      continue;
    }

    if (direction === 1) {
      if (bar.high >= extremeHigh.price) {
        extremeHigh = { index: i, price: bar.high };
      } else if (extremeHigh.price - bar.low >= thr) {
        pivots.push({
          index: extremeHigh.index,
          time: bars[extremeHigh.index].time,
          price: extremeHigh.price,
          kind: "high",
        });
        direction = -1;
        extremeLow = { index: i, price: bar.low };
      }
    } else {
      if (bar.low <= extremeLow.price) {
        extremeLow = { index: i, price: bar.low };
      } else if (bar.high - extremeLow.price >= thr) {
        pivots.push({
          index: extremeLow.index,
          time: bars[extremeLow.index].time,
          price: extremeLow.price,
          kind: "low",
        });
        direction = 1;
        extremeHigh = { index: i, price: bar.high };
      }
    }
  }

  // Append the live unfinished extreme so developing Wave 4 -> (5) or latest Wave 5 is captured.
  const tail = direction === 1
    ? { index: extremeHigh.index, time: bars[extremeHigh.index].time, price: extremeHigh.price, kind: "high" as const }
    : direction === -1
      ? { index: extremeLow.index, time: bars[extremeLow.index].time, price: extremeLow.price, kind: "low" as const }
      : null;

  if (tail && (!pivots.length || pivots[pivots.length - 1].kind !== tail.kind)) {
    if (tail.index > (pivots[pivots.length - 1]?.index ?? -1)) {
      pivots.push(tail);
    }
  }

  return pivots;
}

/** Closeness score [0..1] to the nearest ideal Fibonacci ratio. */
function fibCloseness(ratio: number, targets: readonly number[], tolerance: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0) return 0;
  let bestDist = Infinity;
  for (const t of targets) {
    bestDist = Math.min(bestDist, Math.abs(ratio - t));
  }
  return Math.max(0, 1 - bestDist / tolerance);
}

function buildWaveLines(points: readonly ElliottWavePoint[]): PatternLine[] {
  const lines: PatternLine[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    lines.push({
      from: { index: points[i].index, price: points[i].price },
      to: { index: points[i + 1].index, price: points[i + 1].price },
      label: `W${points[i + 1].label.replace(/[()]/g, "")}`,
    });
  }
  return lines;
}

function avgVolumeBetween(bars: readonly OHLCV[], from: number, to: number): number {
  const lo = Math.max(0, Math.min(from, to));
  const hi = Math.min(bars.length - 1, Math.max(from, to));
  let sum = 0;
  let count = 0;
  for (let i = lo; i <= hi; i++) {
    if (Number.isFinite(bars[i].volume) && bars[i].volume > 0) {
      sum += bars[i].volume;
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

export interface ElliottDetectOptions {
  ids?: string[];
  maxHits?: number;
}

/**
 * Multi-scale Elliott Wave Pattern Recognition engine:
 * - Enforces all classical Elliott Wave cardinal rules (no W2 > 100%, W3 never shortest, no W4/W1 overlap).
 * - Scores counts using Fibonacci retracement/extension harmony, wave-3 volume expansion, and RSI momentum.
 * - Detects completed 1-5 impulses, active Wave 4 -> projected Wave (5) setups, and A-B-C ZigZag corrections.
 */
export function detectElliottWaves(
  bars: readonly OHLCV[],
  options: ElliottDetectOptions = {},
): ElliottHit[] {
  if (bars.length < 35) return [];
  const wanted = (id: string) => !options.ids || options.ids.includes(id);
  const rsi14 = rsi(bars.map((b) => b.close), 14);
  const lastIdx = bars.length - 1;
  const candidates: ElliottHit[] = [];

  const scales: ReadonlyArray<{ degree: "Minor" | "Intermediate"; atrMult: number; minPct: number }> = [
    { degree: "Intermediate", atrMult: 3.4, minPct: 0.015 },
    { degree: "Minor", atrMult: 2.0, minPct: 0.007 },
  ];

  for (const scale of scales) {
    const pivots = extractZigZagPivots(bars, scale.atrMult, scale.minPct);
    if (pivots.length < 4) continue;

    // 1. Completed 5-Wave Impulses (0 -> 1 -> 2 -> 3 -> 4 -> 5)
    for (let i = Math.max(0, pivots.length - 10); i + 5 < pivots.length; i++) {
      const slice = pivots.slice(i, i + 6);
      const [p0, p1, p2, p3, p4, p5] = slice;
      const bull = p0.kind === "low" && p1.kind === "high" && p2.kind === "low" &&
        p3.kind === "high" && p4.kind === "low" && p5.kind === "high";
      const bear = p0.kind === "high" && p1.kind === "low" && p2.kind === "high" &&
        p3.kind === "low" && p4.kind === "high" && p5.kind === "low";
      if (!bull && !bear) continue;

      const id = bull ? "elliott-impulse-bull" : "elliott-impulse-bear";
      if (!wanted(id)) continue;

      const dir = bull ? 1 : -1;
      const w1 = (p1.price - p0.price) * dir;
      const w2 = (p1.price - p2.price) * dir;
      const w3 = (p3.price - p2.price) * dir;
      const w4 = (p3.price - p4.price) * dir;
      const w5 = (p5.price - p4.price) * dir;
      const totalMove = (p5.price - p0.price) * dir;

      if (w1 <= 0 || w2 <= 0 || w3 <= 0 || w4 <= 0 || w5 <= 0 || totalMove <= 0) continue;

      // Cardinal Rule 1: Wave 2 never retraces 100% of Wave 1
      const w2Retrace = w2 / w1;
      if (w2Retrace >= 0.99 || w2Retrace < 0.18) continue;

      // Cardinal Rule 2: Wave 3 breaks past Wave 1 & is never the shortest impulse wave
      if ((p3.price - p1.price) * dir <= 0) continue;
      if (w3 < w1 && w3 < w5) continue;

      // Cardinal Rule 3: Wave 4 does not enter Wave 1 price territory
      if ((p4.price - p1.price) * dir <= 0) continue;

      // Clean Wave 5 exceeds Wave 3
      if ((p5.price - p3.price) * dir <= 0) continue;

      const w3Ext = w3 / w1;
      const w4Retrace = w4 / w3;
      const w5ToW1 = w5 / w1;
      const w5To03 = w5 / Math.max(1e-9, (p3.price - p0.price) * dir);

      if (w4Retrace > 0.72 || w4Retrace < 0.14) continue;

      // Fibonacci Harmony Score
      const sW2 = fibCloseness(w2Retrace, [0.382, 0.5, 0.618, 0.786], 0.25);
      const sW3 = fibCloseness(w3Ext, [1.272, 1.618, 2.0, 2.618], 0.55);
      const sW4 = fibCloseness(w4Retrace, [0.236, 0.382, 0.5], 0.22);
      const sW5 = Math.max(
        fibCloseness(w5ToW1, [0.618, 1.0, 1.272, 1.618], 0.35),
        fibCloseness(w5To03, [0.382, 0.618], 0.2),
      );
      const fibScore = sW2 * 0.24 + sW3 * 0.34 + sW4 * 0.22 + sW5 * 0.20;

      // Volume & Momentum (W3 expansion / W5 RSI divergence) bonus
      const volW1 = avgVolumeBetween(bars, p0.index, p1.index);
      const volW3 = avgVolumeBetween(bars, p2.index, p3.index);
      const volBonus = volW1 > 0 && volW3 >= volW1 * 1.08 ? 0.05 : 0;
      const rsi3 = rsi14[p3.index];
      const rsi5 = rsi14[p5.index];
      const momBonus =
        Number.isFinite(rsi3) && Number.isFinite(rsi5) &&
        ((bull && rsi5 < rsi3) || (bear && rsi5 > rsi3))
          ? 0.05
          : 0;

      // Recency preference (recent impulses are far more actionable)
      const barsSinceEnd = lastIdx - p5.index;
      if (barsSinceEnd > 140) continue;
      const recencyBonus = barsSinceEnd <= 25 ? 0.06 : barsSinceEnd <= 60 ? 0.03 : 0;

      const confidence = Math.max(0.42, Math.min(0.95, 0.48 + fibScore * 0.38 + volBonus + momBonus + recencyBonus));
      const points: ElliottWavePoint[] = [
        { ...p0, label: "(0)" },
        { ...p1, label: "(1)" },
        { ...p2, label: "(2)" },
        { ...p3, label: "(3)" },
        { ...p4, label: "(4)" },
        { ...p5, label: "(5)" },
      ];

      // Expected A-B-C correction zone (38.2% - 50% retracement of total 0->5 impulse)
      const corrTarget = p5.price - dir * totalMove * 0.382;
      const confirmed = barsSinceEnd >= 2 && (bars[lastIdx].close - p4.price) * dir > 0;
      const meta = ELLIOTT_PATTERNS.find((p) => p.id === id)!;

      candidates.push({
        id,
        name: `${meta.name} [${scale.degree}]`,
        bias: bull ? "bullish" : "bearish",
        description: meta.description,
        degree: scale.degree,
        phase: "impulse-complete",
        startIndex: p0.index,
        endIndex: p5.index,
        confidence,
        confirmed,
        fibScore,
        invalidationPrice: p4.price,
        targetPrice: corrTarget,
        points,
        lines: buildWaveLines(points),
        summary: `${bull ? "Bullischer" : "Bärischer"} 5-Wellen-Impuls (${scale.degree}): W2 ${(w2Retrace * 100).toFixed(0)}% · W3 ${(w3Ext * 100).toFixed(0)}% · W4 ${(w4Retrace * 100).toFixed(0)}% · Fib-Score ${Math.round(fibScore * 100)}% · A-B-C Zielzone ~${fmtCompactPrice(corrTarget)}.`,
      });
    }

    // 2. Active Wave 4 -> Projected Wave (5) Setup (last 5 pivots: 0 -> 1 -> 2 -> 3 -> 4)
    if (pivots.length >= 5) {
      for (const offsetFromEnd of [0, 1]) {
        const startPivot = pivots.length - 5 - offsetFromEnd;
        if (startPivot < 0) continue;
        const [p0, p1, p2, p3, p4] = pivots.slice(startPivot, startPivot + 5);
        const bull = p0.kind === "low" && p1.kind === "high" && p2.kind === "low" && p3.kind === "high" && p4.kind === "low";
        const bear = p0.kind === "high" && p1.kind === "low" && p2.kind === "high" && p3.kind === "low" && p4.kind === "high";
        if (!bull && !bear) continue;

        const id = bull ? "elliott-wave5-bull" : "elliott-wave5-bear";
        if (!wanted(id)) continue;

        // Only active if P4 is recent and Wave 5 has NOT already completed past Wave 3
        if (lastIdx - p4.index > 36) continue;
        const dir = bull ? 1 : -1;
        const nextPivot = pivots[startPivot + 5];
        if (nextPivot && (nextPivot.price - p3.price) * dir > 0) continue;
        const lastClose = bars[lastIdx].close;
        if ((lastClose - p1.price) * dir <= 0) continue; // Wave 1 already broken -> invalid

        let postP4Extreme = bull ? -Infinity : Infinity;
        for (let k = p4.index + 1; k <= lastIdx; k++) {
          if (bull) postP4Extreme = Math.max(postP4Extreme, bars[k].high);
          else postP4Extreme = Math.min(postP4Extreme, bars[k].low);
        }
        if (Number.isFinite(postP4Extreme) && (postP4Extreme - p3.price) * dir > 0) continue;

        const w1 = (p1.price - p0.price) * dir;
        const w2 = (p1.price - p2.price) * dir;
        const w3 = (p3.price - p2.price) * dir;
        const w4 = (p3.price - p4.price) * dir;
        if (w1 <= 0 || w2 <= 0 || w3 <= 0 || w4 <= 0) continue;

        const w2Retrace = w2 / w1;
        const w3Ext = w3 / w1;
        const w4Retrace = w4 / w3;

        if (w2Retrace >= 0.98 || w2Retrace < 0.2) continue;
        if ((p3.price - p1.price) * dir <= 0 || w3Ext < 1.05) continue;
        if ((p4.price - p1.price) * dir <= 0) continue;
        if (w4Retrace < 0.18 || w4Retrace > 0.62) continue;

        // Don't emit as a pending W4->W5 setup if price already blew past 1.15x W1 above P4
        const targetLow = p4.price + dir * Math.max(w1 * 0.618, (p3.price - p4.price) * dir * 1.05);
        const targetMid = p4.price + dir * w1;
        const targetHigh = p4.price + dir * Math.max(w1 * 1.272, (p3.price - p0.price) * dir * 0.618);
        if ((lastClose - targetMid) * dir > 0) continue;

        const sW2 = fibCloseness(w2Retrace, [0.382, 0.5, 0.618], 0.24);
        const sW3 = fibCloseness(w3Ext, [1.272, 1.618, 2.0, 2.618], 0.55);
        const sW4 = fibCloseness(w4Retrace, [0.236, 0.382, 0.5], 0.2);
        const fibScore = sW2 * 0.28 + sW3 * 0.38 + sW4 * 0.34;

        const turningConfirmed = (lastClose - p4.price) * dir >= w4 * 0.22;
        const confidence = Math.max(
          0.46,
          Math.min(0.94, 0.52 + fibScore * 0.34 + (turningConfirmed ? 0.06 : 0)),
        );

        const points: ElliottWavePoint[] = [
          { ...p0, label: "(0)" },
          { ...p1, label: "(1)" },
          { ...p2, label: "(2)" },
          { ...p3, label: "(3)" },
          { ...p4, label: "(4)" },
        ];
        const avgWaveSpan = Math.max(4, Math.round((p4.index - p0.index) / 4));
        const meta = ELLIOTT_PATTERNS.find((p) => p.id === id)!;

        candidates.push({
          id,
          name: `${meta.name} [${scale.degree}]`,
          bias: bull ? "bullish" : "bearish",
          description: meta.description,
          degree: scale.degree,
          phase: "wave-5-setup",
          startIndex: p0.index,
          endIndex: p4.index,
          confidence,
          confirmed: turningConfirmed,
          fibScore,
          invalidationPrice: p1.price,
          targetPrice: targetMid,
          points,
          projection: {
            fromIndex: p4.index,
            fromPrice: p4.price,
            targetLow: Math.min(targetLow, targetHigh),
            targetMid,
            targetHigh: Math.max(targetLow, targetHigh),
            barsAhead: Math.min(35, avgWaveSpan),
            label: `Ziel (5) ${fmtCompactPrice(targetMid)}`,
          },
          lines: buildWaveLines(points),
          summary: `Aktives Welle-4 → (5) ${bull ? "Long" : "Short"}-Setup (${scale.degree}): W3 ${(w3Ext * 100).toFixed(0)}% · W4 Retrace ${(w4Retrace * 100).toFixed(0)}% · Ziel (5): ${fmtCompactPrice(targetLow)}–${fmtCompactPrice(targetHigh)} · Invalidierung (W1): ${fmtCompactPrice(p1.price)}.`,
        });
      }
    }

    // 3. A-B-C ZigZag Correction (0 -> A -> B -> C)
    for (let i = Math.max(0, pivots.length - 8); i + 3 < pivots.length; i++) {
      const [p0, pA, pB, pC] = pivots.slice(i, i + 4);
      const downAbc = p0.kind === "high" && pA.kind === "low" && pB.kind === "high" && pC.kind === "low";
      const upAbc = p0.kind === "low" && pA.kind === "high" && pB.kind === "low" && pC.kind === "high";
      if (!downAbc && !upAbc) continue;

      // Downward A-B-C correction signals bullish resumption; upward A-B-C signals bearish resumption
      const bias: Bias = downAbc ? "bullish" : "bearish";
      const id = downAbc ? "elliott-abc-bull" : "elliott-abc-bear";
      if (!wanted(id)) continue;

      const barsSinceEnd = lastIdx - pC.index;
      if (barsSinceEnd > 45) continue;

      const corrDir = downAbc ? -1 : 1; // direction of wave A & C
      const wA = (pA.price - p0.price) * corrDir;
      const wB = (pA.price - pB.price) * corrDir;
      const wC = (pC.price - pB.price) * corrDir;
      if (wA <= 0 || wB <= 0 || wC <= 0) continue;

      const bRetrace = wB / wA;
      const cToA = wC / wA;
      // Classic ZigZag: Wave B retraces 30%-82% of A; Wave C moves past A and equals 61.8%-161.8% of A
      if (bRetrace < 0.28 || bRetrace > 0.85) continue;
      if ((pC.price - pA.price) * corrDir <= 0) continue;
      if (cToA < 0.58 || cToA > 1.78) continue;

      const sB = fibCloseness(bRetrace, [0.382, 0.5, 0.618, 0.786], 0.24);
      const sC = fibCloseness(cToA, [0.618, 1.0, 1.272, 1.618], 0.35);
      const fibScore = sB * 0.45 + sC * 0.55;
      const confirmed = (bars[lastIdx].close - pC.price) * -corrDir >= wC * 0.2;
      const confidence = Math.max(0.44, Math.min(0.89, 0.48 + fibScore * 0.34 + (confirmed ? 0.05 : 0)));

      const points: ElliottWavePoint[] = [
        { ...p0, label: "(0)" },
        { ...pA, label: "(A)" },
        { ...pB, label: "(B)" },
        { ...pC, label: "(C)" },
      ];
      const meta = ELLIOTT_PATTERNS.find((p) => p.id === id)!;
      const targetPrice = p0.price;

      candidates.push({
        id,
        name: `${meta.name} [${scale.degree}]`,
        bias,
        description: meta.description,
        degree: scale.degree,
        phase: "abc-complete",
        startIndex: p0.index,
        endIndex: pC.index,
        confidence,
        confirmed,
        fibScore,
        invalidationPrice: pC.price,
        targetPrice,
        points,
        lines: buildWaveLines(points),
        summary: `${downAbc ? "Abwärts" : "Aufwärts"}-Korrektur A-B-C (${scale.degree}): B ${(bRetrace * 100).toFixed(0)}% · C/A ${(cToA * 100).toFixed(0)}% · Fib-Score ${Math.round(fibScore * 100)}% · Reversal-Ziel ~${fmtCompactPrice(targetPrice)}.`,
      });
    }
  }

  // Deduplicate overlapping counts: prefer active Wave 4->(5) setups and highest confidence / recency.
  candidates.sort((a, b) => {
    const scoreA = a.confidence + (a.phase === "wave-5-setup" ? 0.08 : a.phase === "impulse-complete" ? 0.04 : 0);
    const scoreB = b.confidence + (b.phase === "wave-5-setup" ? 0.08 : b.phase === "impulse-complete" ? 0.04 : 0);
    return scoreB - scoreA;
  });

  const kept: ElliottHit[] = [];
  const limit = options.maxHits ?? 2;
  for (const hit of candidates) {
    if (kept.length >= limit) break;
    const overlaps = kept.some((k) => {
      const overlapStart = Math.max(k.startIndex, hit.startIndex);
      const overlapEnd = Math.min(k.endIndex, hit.endIndex);
      const minSpan = Math.max(1, Math.min(k.endIndex - k.startIndex, hit.endIndex - hit.startIndex));
      return overlapEnd > overlapStart && (overlapEnd - overlapStart) / minSpan > 0.45;
    });
    if (!overlaps) kept.push(hit);
  }

  return kept.sort((a, b) => a.endIndex - b.endIndex);
}
