import type { OHLCV } from "@/types/trading";
import { atr, pivots, lastValue, type Pivot } from "@/lib/ta";
import type { Bias } from "./candles";

export interface PatternLine {
  from: { index: number; price: number };
  to: { index: number; price: number };
  label?: string;
}

export interface ChartHit {
  id: string;
  name: string;
  bias: Bias;
  description: string;
  startIndex: number;
  endIndex: number;
  confidence: number;
  /** True once price has closed through the pattern's trigger level. */
  confirmed: boolean;
  /** Classical measured-move price target when defined by pattern height. */
  targetPrice?: number;
  /** Structural invalidation level for the formation. */
  invalidationPrice?: number;
  lines: PatternLine[];
}

export interface ChartPatternInfo {
  id: string;
  name: string;
  bias: Bias;
  description: string;
}

export const CHART_PATTERNS: ChartPatternInfo[] = [
  { id: "double-top", name: "Double top", bias: "bearish", description: "Two similar highs separated by a trough; the neckline break confirms." },
  { id: "double-bottom", name: "Double bottom", bias: "bullish", description: "Two similar lows separated by a peak; the neckline break confirms." },
  { id: "triple-top", name: "Triple top", bias: "bearish", description: "Three similar highs stopped at one resistance." },
  { id: "triple-bottom", name: "Triple bottom", bias: "bullish", description: "Three similar lows held at one support." },
  { id: "head-shoulders", name: "Head and shoulders", bias: "bearish", description: "A higher peak between two lower peaks; a neckline break confirms." },
  { id: "inverse-head-shoulders", name: "Inverse head and shoulders", bias: "bullish", description: "A deeper trough between two shallower troughs." },
  { id: "ascending-triangle", name: "Ascending triangle", bias: "bullish", description: "Flat resistance with rising support." },
  { id: "descending-triangle", name: "Descending triangle", bias: "bearish", description: "Flat support with falling resistance." },
  { id: "symmetrical-triangle", name: "Symmetrical triangle", bias: "neutral", description: "Converging lower highs and higher lows." },
  { id: "rising-wedge", name: "Rising wedge", bias: "bearish", description: "Both boundaries rise and converge." },
  { id: "falling-wedge", name: "Falling wedge", bias: "bullish", description: "Both boundaries fall and converge." },
  { id: "ascending-channel", name: "Ascending channel", bias: "bullish", description: "Parallel rising boundaries." },
  { id: "descending-channel", name: "Descending channel", bias: "bearish", description: "Parallel falling boundaries." },
  { id: "rectangle", name: "Rectangle range", bias: "neutral", description: "Horizontal support and resistance." },
  { id: "bull-flag", name: "Bull flag", bias: "bullish", description: "A sharp rise followed by a shallow, drifting consolidation." },
  { id: "bear-flag", name: "Bear flag", bias: "bearish", description: "A sharp drop followed by a shallow, drifting consolidation." },
  { id: "bull-pennant", name: "Bull pennant", bias: "bullish", description: "A sharp impulsive rally followed by a tight converging pennant consolidation." },
  { id: "bear-pennant", name: "Bear pennant", bias: "bearish", description: "A sharp impulsive selloff followed by a tight converging pennant consolidation." },
  { id: "cup-and-handle", name: "Cup and handle", bias: "bullish", description: "A rounded U-shaped accumulation base followed by a shallow upper handle pullback." },
  { id: "broadening-wedge", name: "Broadening wedge", bias: "neutral", description: "Expanding volatility with diverging higher highs and lower lows (megaphone)." },
];

interface Line {
  slope: number;
  intercept: number;
  r2: number;
  maxResidual: number;
}

function fit(points: { x: number; y: number }[]): Line | null {
  const n = points.length;
  if (n < 2) return null;
  const mx = points.reduce((s, p) => s + p.x, 0) / n;
  const my = points.reduce((s, p) => s + p.y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of points) {
    sxx += (p.x - mx) ** 2;
    sxy += (p.x - mx) * (p.y - my);
    syy += (p.y - my) ** 2;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let maxResidual = 0;
  for (const p of points) {
    maxResidual = Math.max(maxResidual, Math.abs(p.y - (slope * p.x + intercept)));
  }
  return {
    slope,
    intercept,
    r2: syy === 0 ? 1 : (sxy * sxy) / (sxx * syy),
    maxResidual,
  };
}
const at = (line: Line, x: number) => line.slope * x + line.intercept;

export interface ChartPatternOptions {
  /** Bars on each side that confirm a swing point. */
  strength?: number;
  ids?: string[];
}

export function detectChartPatterns(
  bars: readonly OHLCV[],
  options: ChartPatternOptions = {},
): ChartHit[] {
  const strengths = options.strength !== undefined
    ? [Math.max(2, options.strength)]
    : [3, 5, 8];
  const minStrength = strengths[0];
  if (bars.length < minStrength * 4 + 10) return [];
  const range = atr(bars, 14);
  const wanted = (id: string) => !options.ids || options.ids.includes(id);
  const hits: ChartHit[] = [];

  // Trailing 20-bar average volume for breakout/formation volume confirmation
  const avgVol: number[] = [];
  let volSum = 0;
  for (let i = 0; i < bars.length; i++) {
    const v = Number.isFinite(bars[i].volume) && bars[i].volume > 0 ? bars[i].volume : 0;
    volSum += v;
    if (i >= 20) {
      const old = Number.isFinite(bars[i - 20].volume) && bars[i - 20].volume > 0 ? bars[i - 20].volume : 0;
      volSum -= old;
    }
    avgVol.push(volSum / Math.min(i + 1, 20));
  }
  const volumeBonusAt = (index: number): number => {
    const mean = avgVol[Math.min(index, avgVol.length - 1)] || 0;
    if (mean <= 0) return 0;
    const end = Math.min(bars.length - 1, index + 3);
    let peak = 0;
    for (let i = Math.max(0, index - 1); i <= end; i++) {
      if (bars[i].volume > peak) peak = bars[i].volume;
    }
    const rel = peak / mean;
    if (rel >= 1.45) return 0.06;
    if (rel >= 1.2) return 0.03;
    if (rel < 0.6) return -0.03;
    return 0;
  };

  const atrAt = (index: number) => {
    const v = range[Math.min(index, range.length - 1)];
    return Number.isFinite(v) && v > 0 ? v : lastValue(range) || bars[index].close * 0.01;
  };
  const confirmedBelow = (from: number, level: number, within = 25) => {
    for (let i = from + 1; i < Math.min(bars.length, from + within); i++)
      if (bars[i].close < level) return i;
    return -1;
  };
  const confirmedAbove = (from: number, level: number, within = 25) => {
    for (let i = from + 1; i < Math.min(bars.length, from + within); i++)
      if (bars[i].close > level) return i;
    return -1;
  };
  const info = (id: string) => CHART_PATTERNS.find((p) => p.id === id)!;
  const push = (
    id: string,
    startIndex: number,
    endIndex: number,
    confidence: number,
    confirmed: boolean,
    lines: PatternLine[],
    targetPrice?: number,
    invalidationPrice?: number,
  ) => {
    if (!wanted(id)) return;
    const meta = info(id);
    const volAdj = confirmed ? volumeBonusAt(endIndex) : 0;
    hits.push({
      id,
      name: meta.name,
      bias: meta.bias,
      description: meta.description,
      startIndex,
      endIndex,
      confidence: Math.max(0.2, Math.min(0.96, confidence + volAdj)),
      confirmed,
      ...(targetPrice !== undefined && Number.isFinite(targetPrice) && targetPrice > 0 ? { targetPrice } : {}),
      ...(invalidationPrice !== undefined && Number.isFinite(invalidationPrice) && invalidationPrice > 0 ? { invalidationPrice } : {}),
      lines,
    });
  };

  // Alternating windows of swings.
  const alternating = (window: Pivot[]) =>
    window.every((p, i) => i === 0 || p.kind !== window[i - 1].kind);

  for (const strength of strengths) {
    if (bars.length < strength * 4 + 10) continue;
    const swings = pivots(bars, strength, strength);

    for (let s = 0; s + 2 < swings.length; s++) {
      const three = swings.slice(s, s + 3);
      if (alternating(three)) {
        const [a, b, c] = three;
        const unit = atrAt(c.index);
        const similar = Math.abs(a.price - c.price) <= Math.max(unit * 0.9, a.price * 0.012);
        if (a.kind === "high" && similar && a.price - b.price >= unit * 2) {
          const height = Math.max(a.price, c.price) - b.price;
          const breakIdx = confirmedBelow(c.index, b.price);
          push(
            "double-top",
            a.index,
            c.index,
            0.55 + Math.min(0.3, (a.price - b.price) / (unit * 12)),
            breakIdx >= 0,
            [
              { from: { index: a.index, price: a.price }, to: { index: c.index, price: c.price }, label: "Top" },
              { from: { index: a.index, price: b.price }, to: { index: Math.min(bars.length - 1, c.index + 12), price: b.price }, label: "Neckline" },
            ],
            Math.max(0.0001, b.price - height),
            Math.max(a.price, c.price),
          );
        }
        if (a.kind === "low" && similar && b.price - a.price >= unit * 2) {
          const height = b.price - Math.min(a.price, c.price);
          const breakIdx = confirmedAbove(c.index, b.price);
          push(
            "double-bottom",
            a.index,
            c.index,
            0.55 + Math.min(0.3, (b.price - a.price) / (unit * 12)),
            breakIdx >= 0,
            [
              { from: { index: a.index, price: a.price }, to: { index: c.index, price: c.price }, label: "Bottom" },
              { from: { index: a.index, price: b.price }, to: { index: Math.min(bars.length - 1, c.index + 12), price: b.price }, label: "Neckline" },
            ],
            b.price + height,
            Math.min(a.price, c.price),
          );
        }
      }
    }

    for (let s = 0; s + 4 < swings.length; s++) {
      const five = swings.slice(s, s + 5);
      if (!alternating(five)) continue;
      const [p0, p1, p2, p3, p4] = five;
      const unit = atrAt(p4.index);
      const tolerance = Math.max(unit, p0.price * 0.015);
      if (p0.kind === "high") {
        const flatTops = Math.max(p0.price, p2.price, p4.price) - Math.min(p0.price, p2.price, p4.price) <= tolerance;
        if (flatTops) {
          const support = Math.min(p1.price, p3.price);
          const topPrice = Math.max(p0.price, p2.price, p4.price);
          push("triple-top", p0.index, p4.index, 0.6, confirmedBelow(p4.index, support) >= 0, [
            { from: { index: p0.index, price: p0.price }, to: { index: p4.index, price: p4.price }, label: "Resistance" },
            { from: { index: p1.index, price: support }, to: { index: Math.min(bars.length - 1, p4.index + 10), price: support }, label: "Neckline" },
          ], Math.max(0.0001, support - (topPrice - support)), topPrice);
        }
        const head = p2.price - Math.max(p0.price, p4.price);
        const shoulderGap = Math.abs(p0.price - p4.price);
        if (head >= unit && shoulderGap <= head * 0.6 + tolerance * 0.5 && Math.abs(p1.price - p3.price) <= head * 1.2) {
          const neckline = (p1.price + p3.price) / 2;
          const height = p2.price - neckline;
          push("head-shoulders", p0.index, p4.index, 0.6 + Math.min(0.25, head / (unit * 10)), confirmedBelow(p4.index, neckline) >= 0, [
            { from: { index: p1.index, price: p1.price }, to: { index: Math.min(bars.length - 1, p4.index + 10), price: p3.price }, label: "Neckline" },
            { from: { index: p0.index, price: p0.price }, to: { index: p2.index, price: p2.price } },
            { from: { index: p2.index, price: p2.price }, to: { index: p4.index, price: p4.price } },
          ], Math.max(0.0001, neckline - height), p4.price);
        }
      } else {
        const flatBottoms = Math.max(p0.price, p2.price, p4.price) - Math.min(p0.price, p2.price, p4.price) <= tolerance;
        if (flatBottoms) {
          const resistance = Math.max(p1.price, p3.price);
          const bottomPrice = Math.min(p0.price, p2.price, p4.price);
          push("triple-bottom", p0.index, p4.index, 0.6, confirmedAbove(p4.index, resistance) >= 0, [
            { from: { index: p0.index, price: p0.price }, to: { index: p4.index, price: p4.price }, label: "Support" },
            { from: { index: p1.index, price: resistance }, to: { index: Math.min(bars.length - 1, p4.index + 10), price: resistance }, label: "Neckline" },
          ], resistance + (resistance - bottomPrice), bottomPrice);
        }
        const head = Math.min(p0.price, p4.price) - p2.price;
        const shoulderGap = Math.abs(p0.price - p4.price);
        if (head >= unit && shoulderGap <= head * 0.6 + tolerance * 0.5 && Math.abs(p1.price - p3.price) <= head * 1.2) {
          const neckline = (p1.price + p3.price) / 2;
          const height = neckline - p2.price;
          push("inverse-head-shoulders", p0.index, p4.index, 0.6 + Math.min(0.25, head / (unit * 10)), confirmedAbove(p4.index, neckline) >= 0, [
            { from: { index: p1.index, price: p1.price }, to: { index: Math.min(bars.length - 1, p4.index + 10), price: p3.price }, label: "Neckline" },
            { from: { index: p0.index, price: p0.price }, to: { index: p2.index, price: p2.price } },
            { from: { index: p2.index, price: p2.price }, to: { index: p4.index, price: p4.price } },
          ], neckline + height, p4.price);
        }
      }
    }

    // Trend-line formations from the last swings on each side (including Broadening Wedge).
    for (let end = 0; end < swings.length; end++) {
      const upToHere = swings.slice(0, end + 1);
      const highs = upToHere.filter((p) => p.kind === "high").slice(-4);
      const lows = upToHere.filter((p) => p.kind === "low").slice(-4);
      if (highs.length < 3 || lows.length < 3) continue;
      const start = Math.min(highs[0].index, lows[0].index);
      const last = swings[end].index;
      if (last - start < strength * 3 || last - start > 400) continue;
      const upperLine = fit(highs.map((p) => ({ x: p.index, y: p.price })));
      const lowerLine = fit(lows.map((p) => ({ x: p.index, y: p.price })));
      if (!upperLine || !lowerLine) continue;
      const unit = atrAt(last);
      const upperSlope = (upperLine.slope * (last - start)) / unit;
      const lowerSlope = (lowerLine.slope * (last - start)) / unit;
      const flat = (v: number) => Math.abs(v) < 0.9;
      const flatResidualLimit = Math.max(unit * 0.65, bars[last].close * 0.006);
      const lineFits = (line: Line, slopeInAtr: number) =>
        flat(slopeInAtr) ? line.maxResidual <= flatResidualLimit : line.r2 >= 0.6;
      if (!lineFits(upperLine, upperSlope) || !lineFits(lowerLine, lowerSlope)) continue;
      const widthStart = at(upperLine, start) - at(lowerLine, start);
      const widthEnd = at(upperLine, last) - at(lowerLine, last);
      if (widthStart <= 0 || widthEnd <= 0) continue;
      const converging = widthEnd < widthStart * 0.75;
      const diverging = widthEnd > widthStart * 1.3;
      const parallel = widthEnd > widthStart * 0.8 && widthEnd < widthStart * 1.25;
      const rising = (v: number) => v >= 0.9;
      const falling = (v: number) => v <= -0.9;
      let id: string | null = null;
      if (converging) {
        if (flat(upperSlope) && rising(lowerSlope)) id = "ascending-triangle";
        else if (flat(lowerSlope) && falling(upperSlope)) id = "descending-triangle";
        else if (falling(upperSlope) && rising(lowerSlope)) id = "symmetrical-triangle";
        else if (rising(upperSlope) && rising(lowerSlope)) id = "rising-wedge";
        else if (falling(upperSlope) && falling(lowerSlope)) id = "falling-wedge";
      } else if (diverging && rising(upperSlope) && falling(lowerSlope)) {
        id = "broadening-wedge";
      } else if (parallel) {
        if (rising(upperSlope) && rising(lowerSlope)) id = "ascending-channel";
        else if (falling(upperSlope) && falling(lowerSlope)) id = "descending-channel";
        else if (flat(upperSlope) && flat(lowerSlope)) id = "rectangle";
      }
      if (!id) continue;
      const lineQuality = (line: Line, slopeInAtr: number) =>
        flat(slopeInAtr)
          ? Math.max(0.6, 1 - line.maxResidual / Math.max(flatResidualLimit, 1e-9))
          : line.r2;
      const fitQuality = (lineQuality(upperLine, upperSlope) + lineQuality(lowerLine, lowerSlope)) / 2;
      let confirmed = false;
      let breakoutDir: 1 | -1 | 0 = 0;
      const maxConfirmIndex = Math.min(bars.length - 1, last + 25);
      for (let i = last + 1; i <= maxConfirmIndex; i++) {
        const upperVal = at(upperLine, i);
        const lowerVal = at(lowerLine, i);
        // Stop once converging lines cross their apex to prevent inverted breakouts.
        if (upperVal <= lowerVal) break;
        if (bars[i].close > upperVal) {
          confirmed = true;
          breakoutDir = 1;
          break;
        }
        if (bars[i].close < lowerVal) {
          confirmed = true;
          breakoutDir = -1;
          break;
        }
      }
      const meta = info(id);
      const upperEnd = at(upperLine, last);
      const lowerEnd = at(lowerLine, last);
      const measuredDir = breakoutDir !== 0 ? breakoutDir : meta.bias === "bullish" ? 1 : meta.bias === "bearish" ? -1 : 0;
      const targetPrice =
        measuredDir === 1
          ? upperEnd + widthStart * 0.85
          : measuredDir === -1
            ? Math.max(0.0001, lowerEnd - widthStart * 0.85)
            : undefined;
      const invPrice = measuredDir === 1 ? lowerEnd : measuredDir === -1 ? upperEnd : undefined;
      push(id, start, last, 0.4 + fitQuality * 0.4, confirmed, [
        { from: { index: start, price: at(upperLine, start) }, to: { index: last, price: upperEnd }, label: "Resistance" },
        { from: { index: start, price: at(lowerLine, start) }, to: { index: last, price: lowerEnd }, label: "Support" },
      ], targetPrice, invPrice);
    }

    // Cup and handle: two similar rim highs separated by a rounded U-base + shallow upper handle pullback.
    if (wanted("cup-and-handle")) {
      const highSwings = swings.filter((p) => p.kind === "high");
      for (let a = 0; a + 1 < highSwings.length; a++) {
        const leftRim = highSwings[a];
        const rightRim = highSwings[a + 1];
        const cupSpan = rightRim.index - leftRim.index;
        if (cupSpan < 18 || cupSpan > 180) continue;
        const unit = atrAt(rightRim.index);
        if (Math.abs(leftRim.price - rightRim.price) > Math.max(unit * 1.1, leftRim.price * 0.025)) continue;

        let cupBottomPrice = Infinity;
        let cupBottomIdx = -1;
        for (let i = leftRim.index + 2; i < rightRim.index - 2; i++) {
          if (bars[i].low < cupBottomPrice) {
            cupBottomPrice = bars[i].low;
            cupBottomIdx = i;
          }
        }
        const rimLevel = (leftRim.price + rightRim.price) / 2;
        const depth = rimLevel - cupBottomPrice;
        if (depth < unit * 3 || depth > rimLevel * 0.48) continue;
        // Rounded bottom sits roughly in the middle 55% of the cup span
        const bottomPos = (cupBottomIdx - leftRim.index) / cupSpan;
        if (bottomPos < 0.22 || bottomPos > 0.78) continue;

        const handleEnd = Math.min(bars.length - 1, rightRim.index + Math.max(6, Math.round(cupSpan * 0.35)));
        if (handleEnd - rightRim.index < 4) continue;
        let handleLow = Infinity;
        let handleLowIdx = rightRim.index + 1;
        for (let i = rightRim.index + 1; i <= handleEnd; i++) {
          if (bars[i].low < handleLow) {
            handleLow = bars[i].low;
            handleLowIdx = i;
          }
        }
        const handleDrop = rightRim.price - handleLow;
        // Handle stays in the upper half of the cup depth
        if (handleDrop < unit * 0.5 || handleDrop > depth * 0.5) continue;

        const breakoutIdx = confirmedAbove(handleLowIdx, rimLevel, 18);
        const rimSync = 1 - Math.abs(leftRim.price - rightRim.price) / Math.max(unit * 1.5, rimLevel * 0.03);
        const conf = 0.56 + Math.max(0, rimSync) * 0.22 + (breakoutIdx >= 0 ? 0.08 : 0);
        push(
          "cup-and-handle",
          leftRim.index,
          handleLowIdx,
          conf,
          breakoutIdx >= 0,
          [
            { from: { index: leftRim.index, price: rimLevel }, to: { index: Math.min(bars.length - 1, handleLowIdx + 10), price: rimLevel }, label: "Neckline" },
            { from: { index: leftRim.index, price: leftRim.price }, to: { index: cupBottomIdx, price: cupBottomPrice } },
            { from: { index: cupBottomIdx, price: cupBottomPrice }, to: { index: rightRim.index, price: rightRim.price } },
            { from: { index: rightRim.index, price: rightRim.price }, to: { index: handleLowIdx, price: handleLow }, label: "Handle" },
          ],
          rimLevel + depth,
          handleLow,
        );
      }
    }
  }

  // Flags & Pennants: a strong pole followed by a shallow counter-trend drift or tight converging pennant.
  if (wanted("bull-flag") || wanted("bear-flag") || wanted("bull-pennant") || wanted("bear-pennant")) {
    for (let end = 20; end < bars.length; end += 2) {
      for (const flagLength of [6, 10, 14]) {
        const flagStart = end - flagLength;
        const poleStart = flagStart - 12;
        if (poleStart < 0) continue;
        const unit = atrAt(end);
        const poleMove = bars[flagStart].close - bars[poleStart].close;
        if (Math.abs(poleMove) < unit * 5) continue;
        const flagBars = bars.slice(flagStart, end + 1);
        const high = Math.max(...flagBars.map((b) => b.high));
        const low = Math.min(...flagBars.map((b) => b.low));
        if (high - low > Math.abs(poleMove) * 0.5) continue;
        const drift = bars[end].close - bars[flagStart].close;
        const up = poleMove > 0;
        if ((up && (drift > unit * 0.5 || drift < -Math.abs(poleMove) * 0.5)) ||
            (!up && (drift < -unit * 0.5 || drift > Math.abs(poleMove) * 0.5)))
          continue;
        const upperFit = fit(flagBars.map((b, i) => ({ x: flagStart + i, y: b.high })));
        const lowerFit = fit(flagBars.map((b, i) => ({ x: flagStart + i, y: b.low })));
        if (!upperFit || !lowerFit) continue;

        const wStart = at(upperFit, flagStart) - at(lowerFit, flagStart);
        const wEnd = at(upperFit, end) - at(lowerFit, end);
        const isPennant = wStart > 0 && wEnd > 0 && wEnd < wStart * 0.65 && upperFit.slope < 0 && lowerFit.slope > 0;
        const id = isPennant
          ? (up ? "bull-pennant" : "bear-pennant")
          : (up ? "bull-flag" : "bear-flag");

        let flagConfirmed = false;
        const flagConfirmEnd = Math.min(bars.length - 1, end + 15);
        for (let i = end + 1; i <= flagConfirmEnd; i++) {
          if (up) {
            if (bars[i].close > Math.max(low, at(upperFit, i))) {
              flagConfirmed = true;
              break;
            }
          } else {
            if (bars[i].close < Math.min(high, at(lowerFit, i))) {
              flagConfirmed = true;
              break;
            }
          }
        }
        const targetPrice = up
          ? bars[end].close + Math.abs(poleMove)
          : Math.max(0.0001, bars[end].close - Math.abs(poleMove));
        push(
          id,
          poleStart,
          end,
          0.55 + Math.min(0.3, Math.abs(poleMove) / (unit * 25)),
          flagConfirmed,
          [
            { from: { index: poleStart, price: bars[poleStart].close }, to: { index: flagStart, price: bars[flagStart].close }, label: "Pole" },
            { from: { index: flagStart, price: at(upperFit, flagStart) }, to: { index: end, price: at(upperFit, end) } },
            { from: { index: flagStart, price: at(lowerFit, flagStart) }, to: { index: end, price: at(lowerFit, end) } },
          ],
          targetPrice,
          up ? low : high,
        );
      }
    }
  }

  // Keep the strongest hit per pattern within overlapping windows.
  hits.sort((a, b) => b.confidence - a.confidence);
  const kept: ChartHit[] = [];
  for (const hit of hits) {
    const duplicate = kept.some(
      (k) =>
        k.id === hit.id &&
        Math.abs(k.endIndex - hit.endIndex) < 15 &&
        Math.abs(k.startIndex - hit.startIndex) < 30,
    );
    if (!duplicate) kept.push(hit);
  }
  return kept.sort((a, b) => a.endIndex - b.endIndex);
}
