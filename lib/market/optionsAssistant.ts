import {
  blackScholesGreeks,
  blackScholesPrice,
  normalCdf,
  yearsToExpiry,
  type OptionsAnalytics,
  type StrikeLadderRow,
} from "./optionsAnalytics";

export type AssistantBias = "bullish" | "bearish" | "neutral";
export type AssistantRegime = "pinning" | "breakout" | "trend-up" | "trend-down";
export type VolEdgeVerdict = "expensive" | "fair" | "cheap" | "unknown";

export type OptionStrategyKind =
  | "iron-condor"
  | "bull-put-credit"
  | "bear-call-credit"
  | "bull-call-debit"
  | "bear-put-debit"
  | "long-strangle";

export interface OptionStrategyLeg {
  action: "BUY" | "SELL";
  optionType: "call" | "put";
  strike: number;
  price: number;
  delta: number;
  theta: number;
  vega: number;
  openInterest: number;
}

export interface PayoffPoint {
  spot: number;
  pnlUsd: number;
}

export interface OptionStrategyIdea {
  id: OptionStrategyKind;
  name: string;
  outlook: AssistantBias;
  style: "credit" | "debit";
  expiration: string;
  dteDays: number;
  legs: OptionStrategyLeg[];
  /** Net credit (+) or net debit (-) per share. */
  netPricePerShare: number;
  /** Net credit (+) or net debit (-) per contract (× multiplier). */
  netCashflowUsd: number;
  maxProfitUsd: number | null; // null = theoretically unlimited (e.g. long strangle)
  maxLossUsd: number;
  rewardRisk: number | null;
  breakevens: number[];
  popPct: number;
  netDelta: number;
  netThetaPerDay: number;
  netVega: number;
  score: number;
  rationale: string;
  riskNote: string;
  payoffCurve: PayoffPoint[];
}

export interface OptionsAssistantReport {
  ticker: string;
  display: string;
  spot: number;
  bias: AssistantBias;
  regime: AssistantRegime;
  confidence: number;
  atmIvPct: number | null;
  realizedVol20Pct: number | null;
  ivRvRatio: number | null;
  volVerdict: VolEdgeVerdict;
  summary: string;
  signals: string[];
  strategies: OptionStrategyIdea[];
}

export interface BacktestStrategyStats {
  id: OptionStrategyKind | "adaptive";
  name: string;
  trades: number;
  wins: number;
  winRatePct: number;
  profitFactor: number;
  avgReturnOnRiskPct: number;
  totalReturnPct: number;
  maxDrawdownPct: number;
  sharpe: number;
}

export interface OptionsBacktestResult {
  barsUsed: number;
  horizonDays: number;
  slippagePct: number;
  avgIvPct: number;
  avgRvPct: number;
  adaptive: BacktestStrategyStats;
  strategies: BacktestStrategyStats[];
}

/** Annualized close-to-close realized volatility (decimal, e.g. 0.22 = 22%). */
export function computeRealizedVolatility(closes: readonly number[], lookback = 20): number | null {
  const valid = closes.filter((c) => Number.isFinite(c) && c > 0);
  if (valid.length < Math.max(6, Math.min(lookback + 1, 10))) return null;
  const slice = valid.slice(-(lookback + 1));
  const rets: number[] = [];
  for (let i = 1; i < slice.length; i++) {
    rets.push(Math.log(slice[i] / slice[i - 1]));
  }
  if (rets.length < 5) return null;
  const mean = rets.reduce((acc, r) => acc + r, 0) / rets.length;
  const variance = rets.reduce((acc, r) => acc + (r - mean) * (r - mean), 0) / (rets.length - 1);
  if (!(variance > 0)) return null;
  return Math.sqrt(variance * 252);
}

function legMidPrice(
  row: StrikeLadderRow,
  optionType: "call" | "put",
  spot: number,
  timeYears: number,
  fallbackIv: number,
): number {
  const mid = optionType === "call" ? row.callMid : row.putMid;
  if (mid !== null && mid > 0) return mid;
  const iv = (optionType === "call" ? row.callIv : row.putIv) ?? fallbackIv;
  return blackScholesPrice({ spot, strike: row.strike, timeYears, iv, type: optionType });
}

function makeLeg(
  action: "BUY" | "SELL",
  optionType: "call" | "put",
  row: StrikeLadderRow,
  spot: number,
  timeYears: number,
  fallbackIv: number,
): OptionStrategyLeg {
  const iv = (optionType === "call" ? row.callIv : row.putIv) ?? fallbackIv;
  const price = legMidPrice(row, optionType, spot, timeYears, iv);
  const g = blackScholesGreeks({ spot, strike: row.strike, timeYears, iv, type: optionType });
  const sign = action === "BUY" ? 1 : -1;
  return {
    action,
    optionType,
    strike: row.strike,
    price,
    delta: sign * g.delta,
    theta: sign * g.theta,
    vega: sign * g.vega,
    openInterest: optionType === "call" ? row.callOi : row.putOi,
  };
}

function payoffAtExpiryPerShare(legs: readonly OptionStrategyLeg[], terminalSpot: number, netPricePerShare: number): number {
  let intrinsicSum = 0;
  for (const leg of legs) {
    const intrinsic =
      leg.optionType === "call"
        ? Math.max(0, terminalSpot - leg.strike)
        : Math.max(0, leg.strike - terminalSpot);
    intrinsicSum += leg.action === "BUY" ? intrinsic : -intrinsic;
  }
  return intrinsicSum + netPricePerShare;
}

/** Log-normal Black-Scholes probability P(S_T > target) under drift r. */
function probAbove(spot: number, target: number, timeYears: number, iv: number, rate = 0.045): number {
  if (!(target > 0)) return 1;
  if (!(spot > 0)) return 0;
  const T = Math.max(timeYears, 1 / 3650);
  const sigma = Math.min(Math.max(iv, 0.05), 3.0);
  const d2 = (Math.log(spot / target) + (rate - 0.5 * sigma * sigma) * T) / (sigma * Math.sqrt(T));
  return Math.min(1, Math.max(0, normalCdf(d2)));
}

function buildStrategyIdea(params: {
  id: OptionStrategyKind;
  name: string;
  outlook: AssistantBias;
  style: "credit" | "debit";
  expiration: string;
  timeYears: number;
  spot: number;
  iv: number;
  multiplier: number;
  legs: OptionStrategyLeg[];
  baseScore: number;
  rationale: string;
  riskNote: string;
}): OptionStrategyIdea | null {
  const { id, name, outlook, style, expiration, timeYears, spot, iv, multiplier, legs, baseScore, rationale, riskNote } = params;
  if (!legs.length) return null;

  const netPricePerShare = legs.reduce(
    (sum, leg) => sum + (leg.action === "SELL" ? leg.price : -leg.price),
    0,
  );
  // Sanity: credit spreads must collect positive credit; debit spreads must cost positive debit
  if (style === "credit" && netPricePerShare <= 0.01) return null;
  if (style === "debit" && netPricePerShare >= -0.01) return null;

  // Evaluate payoff across key knots (strikes + wide range) for exact max profit/loss & breakevens
  const strikes = [...new Set(legs.map((l) => l.strike))].sort((a, b) => a - b);
  const span = Math.max(spot * Math.max(iv * Math.sqrt(timeYears) * 2.2, 0.08), (strikes.at(-1)! - strikes[0]) * 1.4, spot * 0.06);
  const lo = Math.max(0.01, spot - span);
  const hi = spot + span;
  const grid: PayoffPoint[] = [];
  const steps = 32;
  for (let i = 0; i <= steps; i++) {
    const s = lo + ((hi - lo) * i) / steps;
    const pnl = payoffAtExpiryPerShare(legs, s, netPricePerShare) * multiplier;
    grid.push({ spot: s, pnlUsd: pnl });
  }

  // Exact critical knots for bounded maxProfit / maxLoss
  const knotSpots = [0.0001, lo, ...strikes, hi, spot * 3];
  const knotPnls = knotSpots.map((s) => payoffAtExpiryPerShare(legs, s, netPricePerShare) * multiplier);
  const isUnlimitedUpside = id === "long-strangle";
  const maxProfitUsd = isUnlimitedUpside ? null : Math.max(...knotPnls);
  const minPnl = Math.min(...knotPnls);
  const maxLossUsd = Math.max(1e-2, Math.abs(Math.min(0, minPnl)));
  if (maxProfitUsd !== null && maxProfitUsd <= 0) return null;

  // Find breakevens by checking sign changes along fine grid + exact strikes
  const denseSpots = [...new Set([...knotSpots.filter((s) => s >= lo * 0.5 && s <= hi * 1.5), ...grid.map((p) => p.spot)])].sort(
    (a, b) => a - b,
  );
  const breakevens: number[] = [];
  for (let i = 1; i < denseSpots.length; i++) {
    const s0 = denseSpots[i - 1];
    const s1 = denseSpots[i];
    const p0 = payoffAtExpiryPerShare(legs, s0, netPricePerShare);
    const p1 = payoffAtExpiryPerShare(legs, s1, netPricePerShare);
    if ((p0 < 0 && p1 >= 0) || (p0 >= 0 && p1 < 0)) {
      const frac = Math.abs(p1 - p0) > 1e-9 ? -p0 / (p1 - p0) : 0.5;
      const be = s0 + frac * (s1 - s0);
      if (!breakevens.some((prev) => Math.abs(prev - be) < spot * 0.002)) {
        breakevens.push(be);
      }
    }
  }

  // Probability of profit from breakevens
  let popPct = 50;
  if (id === "iron-condor" && breakevens.length >= 2) {
    const pLo = probAbove(spot, breakevens[0], timeYears, iv);
    const pHi = probAbove(spot, breakevens[breakevens.length - 1], timeYears, iv);
    popPct = Math.max(1, Math.min(99, (pLo - pHi) * 100));
  } else if (id === "long-strangle" && breakevens.length >= 2) {
    const pBelowLo = 1 - probAbove(spot, breakevens[0], timeYears, iv);
    const pAboveHi = probAbove(spot, breakevens[breakevens.length - 1], timeYears, iv);
    popPct = Math.max(1, Math.min(99, (pBelowLo + pAboveHi) * 100));
  } else if ((id === "bull-put-credit" || id === "bull-call-debit") && breakevens.length >= 1) {
    popPct = Math.max(1, Math.min(99, probAbove(spot, breakevens[0], timeYears, iv) * 100));
  } else if ((id === "bear-call-credit" || id === "bear-put-debit") && breakevens.length >= 1) {
    popPct = Math.max(1, Math.min(99, (1 - probAbove(spot, breakevens[0], timeYears, iv)) * 100));
  }

  const netDelta = legs.reduce((s, l) => s + l.delta, 0);
  const netThetaPerDay = legs.reduce((s, l) => s + l.theta, 0) * multiplier;
  const netVega = legs.reduce((s, l) => s + l.vega, 0) * multiplier;
  const rewardRisk = maxProfitUsd !== null ? maxProfitUsd / maxLossUsd : null;

  // Score adjustment for realistic liquidity & PoP/RR quality
  const minLegOi = Math.min(...legs.map((l) => l.openInterest));
  const liqBonus = minLegOi >= 500 ? 6 : minLegOi >= 50 ? 2 : -4;
  const popBonus = style === "credit" ? (popPct >= 62 ? 6 : popPct < 48 ? -8 : 0) : (rewardRisk !== null && rewardRisk >= 1.2 ? 5 : 0);
  const score = Math.round(Math.max(15, Math.min(98, baseScore + liqBonus + popBonus)));

  return {
    id,
    name,
    outlook,
    style,
    expiration,
    dteDays: Math.max(1, Math.round(timeYears * 365)),
    legs,
    netPricePerShare,
    netCashflowUsd: netPricePerShare * multiplier,
    maxProfitUsd,
    maxLossUsd,
    rewardRisk,
    breakevens,
    popPct,
    netDelta,
    netThetaPerDay,
    netVega,
    score,
    rationale,
    riskNote,
    payoffCurve: grid,
  };
}

function nearestStrikeRow(rows: readonly StrikeLadderRow[], targetStrike: number): StrikeLadderRow | null {
  if (!rows.length) return null;
  let best = rows[0];
  let bestDist = Math.abs(best.strike - targetStrike);
  for (let i = 1; i < rows.length; i++) {
    const d = Math.abs(rows[i].strike - targetStrike);
    if (d < bestDist) {
      best = rows[i];
      bestDist = d;
    }
  }
  return best;
}

function strikeStepBelow(rows: readonly StrikeLadderRow[], anchor: StrikeLadderRow, minWidth: number): StrikeLadderRow | null {
  const below = rows.filter((r) => r.strike < anchor.strike - minWidth * 0.5);
  if (!below.length) return rows.find((r) => r.strike < anchor.strike) ?? null;
  return nearestStrikeRow(below, anchor.strike - minWidth);
}

function strikeStepAbove(rows: readonly StrikeLadderRow[], anchor: StrikeLadderRow, minWidth: number): StrikeLadderRow | null {
  const above = rows.filter((r) => r.strike > anchor.strike + minWidth * 0.5);
  if (!above.length) return rows.find((r) => r.strike > anchor.strike) ?? null;
  return nearestStrikeRow(above, anchor.strike + minWidth);
}

/**
 * Generates an actionable, zero-API-key Options Assistant analysis & ranked strategy recommendations
 * directly from live public options chain analytics (Yahoo Finance / Nasdaq / Deribit).
 */
export function analyzeOptionsAssistant(
  data: OptionsAnalytics,
  dailyCloses?: readonly number[],
): OptionsAssistantReport {
  const spot = data.spot;
  const atmIv = data.atmIv ?? 0.28;
  const rv20 = dailyCloses ? computeRealizedVolatility(dailyCloses, 20) : null;
  const ivRvRatio = rv20 && rv20 > 0.02 && data.atmIv ? data.atmIv / rv20 : null;
  const volVerdict: VolEdgeVerdict =
    ivRvRatio === null
      ? "unknown"
      : ivRvRatio >= 1.15
        ? "expensive"
        : ivRvRatio <= 0.9
          ? "cheap"
          : "fair";

  // 1. Directional & Gamma Regime scoring
  let bullScore = 0;
  const signals: string[] = [];

  if (data.gammaRegime === "positive") {
    signals.push("Positives Dealer-Gamma (Pinning): Rücksetzer werden tendenziell gedämpft, Range- & Prämienstrategien bevorzugt.");
  } else if (data.gammaRegime === "negative") {
    signals.push("Negatives Dealer-Gamma: Bewegungen können sich durch Dealer-Hedging verstärken (Breakout-/Trend-Umfeld).");
  }

  if (data.gammaFlip !== null) {
    if (spot > data.gammaFlip) {
      bullScore += 14;
      signals.push(`Spot über Gamma Flip (${data.gammaFlip.toFixed(data.gammaFlip >= 100 ? 0 : 2)}): konstruktive Marktstruktur.`);
    } else {
      bullScore -= 14;
      signals.push(`Spot unter Gamma Flip (${data.gammaFlip.toFixed(data.gammaFlip >= 100 ? 0 : 2)}): erhöhte Abwärts-Volatilität möglich.`);
    }
  }

  if (data.callWall && data.putWall) {
    const upRoom = data.callWall.distancePct;
    const dnRoom = Math.abs(data.putWall.distancePct);
    if (upRoom > dnRoom * 1.35) {
      bullScore += 12;
      signals.push(`Mehr Luft nach oben zur Call Wall (+${upRoom.toFixed(1)}%) als Puffer zur Put Wall (-${dnRoom.toFixed(1)}%).`);
    } else if (dnRoom > upRoom * 1.35) {
      bullScore -= 10;
      signals.push(`Call Wall nah (+${upRoom.toFixed(1)}%) — begrenztes unmittelbares Aufwärtspotenzial.`);
    } else {
      signals.push(`Spot balanciert zwischen Put Wall (-${dnRoom.toFixed(1)}%) und Call Wall (+${upRoom.toFixed(1)}%).`);
    }
  }

  if (data.pcRatioOi !== null) {
    if (data.pcRatioOi < 0.72) {
      bullScore += 10;
      signals.push(`Call-dominantes Open Interest (P/C OI ${data.pcRatioOi.toFixed(2)}) stützt bullische Tendenz.`);
    } else if (data.pcRatioOi > 1.25) {
      bullScore -= 10;
      signals.push(`Hohe Put-Absicherung im OI (P/C OI ${data.pcRatioOi.toFixed(2)}) zeigt defensive Positionierung.`);
    }
  }

  if (data.maxPainDistancePct !== null && Math.abs(data.maxPainDistancePct) >= 1.2) {
    bullScore += data.maxPainDistancePct > 0 ? 6 : -6;
  }

  if (ivRvRatio !== null && rv20 !== null && data.atmIv !== null) {
    if (volVerdict === "expensive") {
      signals.push(
        `IV (${(data.atmIv * 100).toFixed(1)}%) liegt ${((ivRvRatio - 1) * 100).toFixed(0)}% über 20T-RV (${(rv20 * 100).toFixed(1)}%) → Prämienverkauf (Credit Spreads / Iron Condor) im Vorteil.`,
      );
    } else if (volVerdict === "cheap") {
      signals.push(
        `IV (${(data.atmIv * 100).toFixed(1)}%) günstiger als 20T-RV (${(rv20 * 100).toFixed(1)}%) → Debit Spreads / Long-Optionen preislich attraktiv.`,
      );
    } else {
      signals.push(
        `IV (${(data.atmIv * 100).toFixed(1)}%) fair im Vergleich zur 20T-Realized-Vol (${(rv20 * 100).toFixed(1)}%).`,
      );
    }
  }

  const bias: AssistantBias = bullScore >= 12 ? "bullish" : bullScore <= -12 ? "bearish" : "neutral";
  const regime: AssistantRegime =
    data.gammaRegime === "positive" && Math.abs(bullScore) < 22
      ? "pinning"
      : data.gammaRegime === "negative" && Math.abs(bullScore) < 16
        ? "breakout"
        : bias === "bullish"
          ? "trend-up"
          : bias === "bearish"
            ? "trend-down"
            : "pinning";

  const confidence = Math.round(
    Math.min(
      92,
      Math.max(
        38,
        52 +
          Math.min(20, Math.abs(bullScore) * 0.6) +
          (data.callWall && data.putWall ? 8 : 0) +
          (data.gammaFlip !== null ? 6 : 0) +
          (ivRvRatio !== null ? 6 : 0),
      ),
    ),
  );

  // 2. Construct live strategies from actual strikes
  const rows = [...data.strikes].sort((a, b) => a.strike - b.strike);
  const expIso = data.includedExpirations[0] ?? data.availableExpirations[0] ?? "";
  const timeYears = expIso ? yearsToExpiry(expIso, data.asOf) : 7 / 365;
  const emUsd = data.expectedMoveUsd ?? spot * atmIv * Math.sqrt(timeYears);
  const wingWidth = Math.max(spot * 0.015, emUsd * 0.55);

  const atmRow = nearestStrikeRow(rows, spot);
  const putTarget = data.putWall && data.putWall.strike < spot ? data.putWall.strike : spot - emUsd * 0.8;
  const callTarget = data.callWall && data.callWall.strike > spot ? data.callWall.strike : spot + emUsd * 0.8;
  const shortPutRow = nearestStrikeRow(rows.filter((r) => r.strike <= spot * 0.995), putTarget);
  const shortCallRow = nearestStrikeRow(rows.filter((r) => r.strike >= spot * 1.005), callTarget);

  const candidates: OptionStrategyIdea[] = [];
  const creditBoost = volVerdict === "expensive" ? 12 : volVerdict === "cheap" ? -8 : 3;
  const debitBoost = volVerdict === "cheap" ? 12 : volVerdict === "expensive" ? -6 : 2;

  // A. Iron Condor (Put Wall + Call Wall Range)
  if (shortPutRow && shortCallRow && shortPutRow.strike < spot && shortCallRow.strike > spot) {
    const longPutRow = strikeStepBelow(rows, shortPutRow, wingWidth);
    const longCallRow = strikeStepAbove(rows, shortCallRow, wingWidth);
    if (longPutRow && longCallRow) {
      const idea = buildStrategyIdea({
        id: "iron-condor",
        name: "Iron Condor (Walls-Range)",
        outlook: "neutral",
        style: "credit",
        expiration: expIso,
        timeYears,
        spot,
        iv: atmIv,
        multiplier: data.multiplier,
        legs: [
          makeLeg("BUY", "put", longPutRow, spot, timeYears, atmIv),
          makeLeg("SELL", "put", shortPutRow, spot, timeYears, atmIv),
          makeLeg("SELL", "call", shortCallRow, spot, timeYears, atmIv),
          makeLeg("BUY", "call", longCallRow, spot, timeYears, atmIv),
        ],
        baseScore: (regime === "pinning" ? 78 : 56) + creditBoost,
        rationale: `Verkauft Prämie genau an Put Wall (${shortPutRow.strike}) & Call Wall (${shortCallRow.strike}) und profitiert von Zeitwertverlust (Theta) innerhalb der erwarteten Spanne.`,
        riskNote: "Begrenztes Risiko durch äußere Flügel; Ausbruch über Call Wall oder unter Put Wall gefährdet die Position.",
      });
      if (idea) candidates.push(idea);
    }
  }

  // B. Bull Put Credit Spread (Support at Put Wall)
  if (shortPutRow && shortPutRow.strike < spot) {
    const longPutRow = strikeStepBelow(rows, shortPutRow, wingWidth);
    if (longPutRow) {
      const idea = buildStrategyIdea({
        id: "bull-put-credit",
        name: "Bull Put Credit Spread",
        outlook: "bullish",
        style: "credit",
        expiration: expIso,
        timeYears,
        spot,
        iv: atmIv,
        multiplier: data.multiplier,
        legs: [
          makeLeg("SELL", "put", shortPutRow, spot, timeYears, atmIv),
          makeLeg("BUY", "put", longPutRow, spot, timeYears, atmIv),
        ],
        baseScore: (bias === "bullish" ? 76 : bias === "neutral" ? 68 : 44) + creditBoost,
        rationale: `Nutzt die Put Wall (${shortPutRow.strike}) als institutionellen Support und verdient sowohl bei steigenden als auch seitwärts laufenden Kursen.`,
        riskNote: "Maximalverlust tritt erst bei Schlusskurs unterhalb des Long-Put-Strikes ein.",
      });
      if (idea) candidates.push(idea);
    }
  }

  // C. Bear Call Credit Spread (Resistance at Call Wall)
  if (shortCallRow && shortCallRow.strike > spot) {
    const longCallRow = strikeStepAbove(rows, shortCallRow, wingWidth);
    if (longCallRow) {
      const idea = buildStrategyIdea({
        id: "bear-call-credit",
        name: "Bear Call Credit Spread",
        outlook: "bearish",
        style: "credit",
        expiration: expIso,
        timeYears,
        spot,
        iv: atmIv,
        multiplier: data.multiplier,
        legs: [
          makeLeg("SELL", "call", shortCallRow, spot, timeYears, atmIv),
          makeLeg("BUY", "call", longCallRow, spot, timeYears, atmIv),
        ],
        baseScore: (bias === "bearish" ? 76 : bias === "neutral" ? 64 : 42) + creditBoost,
        rationale: `Setzt auf Widerstand an der Call Wall (${shortCallRow.strike}) und kassiert Zeitwert, solange kein Ausbruch darüber erfolgt.`,
        riskNote: "Aufwärts-Squeeze über die Call Wall begrenzt durch den Long-Call-Flügel.",
      });
      if (idea) candidates.push(idea);
    }
  }

  // D. Bull Call Debit Spread (Directional Upside toward Call Wall)
  if (atmRow && shortCallRow && shortCallRow.strike > atmRow.strike) {
    const idea = buildStrategyIdea({
      id: "bull-call-debit",
      name: "Bull Call Debit Spread",
      outlook: "bullish",
      style: "debit",
      expiration: expIso,
      timeYears,
      spot,
      iv: atmIv,
      multiplier: data.multiplier,
      legs: [
        makeLeg("BUY", "call", atmRow, spot, timeYears, atmIv),
        makeLeg("SELL", "call", shortCallRow, spot, timeYears, atmIv),
      ],
      baseScore: (bias === "bullish" ? 74 : 48) + debitBoost,
      rationale: `Gekappter Aufwärtstrade bis zur Call Wall (${shortCallRow.strike}) — der verkaufte Call finanziert einen Teil der Prämie und reduziert IV-Crush.`,
      riskNote: "Benötigt zügige Aufwärtsbewegung vor Verfall; Verlust auf gezahlten Debit begrenzt.",
    });
    if (idea) candidates.push(idea);
  }

  // E. Bear Put Debit Spread (Directional Downside toward Put Wall)
  if (atmRow && shortPutRow && shortPutRow.strike < atmRow.strike) {
    const idea = buildStrategyIdea({
      id: "bear-put-debit",
      name: "Bear Put Debit Spread",
      outlook: "bearish",
      style: "debit",
      expiration: expIso,
      timeYears,
      spot,
      iv: atmIv,
      multiplier: data.multiplier,
      legs: [
        makeLeg("BUY", "put", atmRow, spot, timeYears, atmIv),
        makeLeg("SELL", "put", shortPutRow, spot, timeYears, atmIv),
      ],
      baseScore: (bias === "bearish" ? 74 : 46) + debitBoost,
      rationale: `Definiertes Abwärts-Setup Richtung Put Wall (${shortPutRow.strike}) — reduziert Kosten gegenüber einem nackten Long Put.`,
      riskNote: "Benötigt Abwärtsbewegung unter Breakeven vor Verfall; Risiko strikt auf Debit begrenzt.",
    });
    if (idea) candidates.push(idea);
  }

  // F. Long Strangle (Breakout in Negative Gamma + Cheap IV)
  if (shortPutRow && shortCallRow && shortPutRow.strike < spot && shortCallRow.strike > spot) {
    const idea = buildStrategyIdea({
      id: "long-strangle",
      name: "Long Strangle (Vol-Breakout)",
      outlook: "neutral",
      style: "debit",
      expiration: expIso,
      timeYears,
      spot,
      iv: atmIv,
      multiplier: data.multiplier,
      legs: [
        makeLeg("BUY", "put", shortPutRow, spot, timeYears, atmIv),
        makeLeg("BUY", "call", shortCallRow, spot, timeYears, atmIv),
      ],
      baseScore: (regime === "breakout" ? 70 : 38) + debitBoost,
      rationale: `Setzt bei negativem Gamma / günstiger IV auf eine starke Richtungsbewegung jenseits der erwarteten Spanne (egal ob nach oben oder unten).`,
      riskNote: "Hoher täglicher Zeitwertverlust (negatives Theta) bei Seitwärtsbewegung.",
    });
    if (idea) candidates.push(idea);
  }

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates[0];
  const regimeTitle =
    regime === "pinning"
      ? "Range / Pinning"
      : regime === "breakout"
        ? "Volatilitäts-Breakout"
        : regime === "trend-up"
          ? "Bullischer Trend"
          : "Bärischer Druck";
  const summary = top
    ? `${regimeTitle} (${confidence}% Konfidenz) · Empfohlen: ${top.name} (PoP ${top.popPct.toFixed(0)}%).`
    : `${regimeTitle} (${confidence}% Konfidenz) · Zu wenig liquide Strikes für Spread-Konstruktion.`;

  return {
    ticker: data.ticker,
    display: data.display,
    spot,
    bias,
    regime,
    confidence,
    atmIvPct: data.atmIv !== null ? data.atmIv * 100 : null,
    realizedVol20Pct: rv20 !== null ? rv20 * 100 : null,
    ivRvRatio,
    volVerdict,
    summary,
    signals: signals.slice(0, 4),
    strategies: candidates.slice(0, 4),
  };
}

function summarizeTradeReturns(
  id: OptionStrategyKind | "adaptive",
  name: string,
  returnsOnRisk: readonly number[],
): BacktestStrategyStats {
  const trades = returnsOnRisk.length;
  if (!trades) {
    return {
      id,
      name,
      trades: 0,
      wins: 0,
      winRatePct: 0,
      profitFactor: 0,
      avgReturnOnRiskPct: 0,
      totalReturnPct: 0,
      maxDrawdownPct: 0,
      sharpe: 0,
    };
  }
  let wins = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let equity = 1;
  let peak = 1;
  let maxDd = 0;
  // Allocate 5% account risk per spread cycle for realistic compounded equity curve
  const riskFraction = 0.05;
  for (const r of returnsOnRisk) {
    if (r > 0) {
      wins++;
      grossWin += r;
    } else if (r < 0) {
      grossLoss += Math.abs(r);
    }
    equity *= Math.max(0.1, 1 + r * riskFraction);
    if (equity > peak) peak = equity;
    const dd = peak > 0 ? (peak - equity) / peak : 0;
    if (dd > maxDd) maxDd = dd;
  }
  const mean = returnsOnRisk.reduce((a, b) => a + b, 0) / trades;
  const variance =
    trades > 1
      ? returnsOnRisk.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (trades - 1)
      : 0;
  const std = Math.sqrt(variance);
  const sharpe = std > 1e-6 ? (mean / std) * Math.sqrt(Math.min(52, trades)) : 0;
  const profitFactor = grossLoss > 1e-6 ? grossWin / grossLoss : grossWin > 0 ? 9.9 : 0;

  return {
    id,
    name,
    trades,
    wins,
    winRatePct: (wins / trades) * 100,
    profitFactor: Math.min(9.9, profitFactor),
    avgReturnOnRiskPct: mean * 100,
    totalReturnPct: (equity - 1) * 100,
    maxDrawdownPct: maxDd * 100,
    sharpe,
  };
}

function simulateSpreadTrade(params: {
  strategy: Exclude<OptionStrategyKind, "long-strangle">;
  entrySpot: number;
  pathCloses: readonly number[];
  entryIv: number;
  horizonDays: number;
  slippagePct: number;
}): number {
  const { strategy, entrySpot, pathCloses, entryIv, horizonDays, slippagePct } = params;
  const T0 = horizonDays / 252;
  const sigmaMove = entrySpot * entryIv * Math.sqrt(T0);
  const width = Math.max(entrySpot * 0.02, sigmaMove * 0.65);

  const buyPrice = (strike: number, type: "call" | "put", spot: number, T: number, iv: number, slip: number) =>
    blackScholesPrice({ spot, strike, timeYears: T, iv, type }) * (1 + slip);
  const sellPrice = (strike: number, type: "call" | "put", spot: number, T: number, iv: number, slip: number) =>
    blackScholesPrice({ spot, strike, timeYears: T, iv, type }) * (1 - slip);

  let legs: Array<{ action: "BUY" | "SELL"; type: "call" | "put"; strike: number }> = [];
  if (strategy === "iron-condor") {
    const sp = entrySpot - sigmaMove * 1.0;
    const sc = entrySpot + sigmaMove * 1.0;
    legs = [
      { action: "BUY", type: "put", strike: Math.max(entrySpot * 0.5, sp - width) },
      { action: "SELL", type: "put", strike: sp },
      { action: "SELL", type: "call", strike: sc },
      { action: "BUY", type: "call", strike: sc + width },
    ];
  } else if (strategy === "bull-put-credit") {
    const sp = entrySpot - sigmaMove * 0.8;
    legs = [
      { action: "SELL", type: "put", strike: sp },
      { action: "BUY", type: "put", strike: Math.max(entrySpot * 0.5, sp - width) },
    ];
  } else if (strategy === "bear-call-credit") {
    const sc = entrySpot + sigmaMove * 0.8;
    legs = [
      { action: "SELL", type: "call", strike: sc },
      { action: "BUY", type: "call", strike: sc + width },
    ];
  } else if (strategy === "bull-call-debit") {
    legs = [
      { action: "BUY", type: "call", strike: entrySpot },
      { action: "SELL", type: "call", strike: entrySpot + width },
    ];
  } else {
    legs = [
      { action: "BUY", type: "put", strike: entrySpot },
      { action: "SELL", type: "put", strike: Math.max(entrySpot * 0.5, entrySpot - width) },
    ];
  }

  const isCredit = strategy === "iron-condor" || strategy === "bull-put-credit" || strategy === "bear-call-credit";
  const entryNet = legs.reduce(
    (sum, leg) =>
      sum +
      (leg.action === "SELL"
        ? sellPrice(leg.strike, leg.type, entrySpot, T0, entryIv, slippagePct)
        : -buyPrice(leg.strike, leg.type, entrySpot, T0, entryIv, slippagePct)),
    0,
  );

  const maxRisk = isCredit ? Math.max(1e-4, width - Math.max(0, entryNet)) : Math.max(1e-4, Math.abs(entryNet));

  // Walk day-by-day through holding window with institutional profit-taking & stop discipline
  for (let d = 1; d <= pathCloses.length; d++) {
    const spotD = pathCloses[d - 1];
    const remT = Math.max(0, (horizonDays - d) / 252);
    const isFinal = d === pathCloses.length;
    const closeCost = legs.reduce((sum, leg) => {
      if (isFinal) {
        const intr = leg.type === "call" ? Math.max(0, spotD - leg.strike) : Math.max(0, leg.strike - spotD);
        return sum + (leg.action === "BUY" ? intr : -intr);
      }
      // To close a SELL leg we buy it back (-buyPrice); to close a BUY leg we sell it (+sellPrice)
      return (
        sum +
        (leg.action === "BUY"
          ? sellPrice(leg.strike, leg.type, spotD, remT, entryIv, slippagePct * 0.5)
          : -buyPrice(leg.strike, leg.type, spotD, remT, entryIv, slippagePct * 0.5))
      );
    }, 0);
    const pnl = entryNet + closeCost;
    if (!isFinal) {
      if (isCredit && entryNet > 0) {
        if (pnl >= entryNet * 0.55) return Math.max(-1, pnl / maxRisk);
        if (pnl <= -entryNet * 1.35) return Math.max(-1, pnl / maxRisk);
      } else if (!isCredit) {
        const maxDebitGain = Math.max(1e-4, width - Math.abs(entryNet));
        if (pnl >= maxDebitGain * 0.65) return Math.max(-1, pnl / maxRisk);
      }
    }
    if (isFinal) return Math.max(-1, pnl / maxRisk);
  }
  return 0;
}

/**
 * Zero-look-ahead walk-forward backtester for Options Assistant strategies over daily closing prices.
 * At each entry bar `t`, only closes `0..t` are visible for volatility, trend & strategy selection.
 */
export function backtestOptionsStrategies(
  rawCloses: readonly number[],
  options?: { horizonDays?: number; slippagePct?: number },
): OptionsBacktestResult | null {
  const closes = rawCloses.filter((c) => Number.isFinite(c) && c > 0);
  const horizonDays = Math.max(3, Math.min(20, Math.round(options?.horizonDays ?? 7)));
  const slippagePct = Math.max(0, Math.min(0.1, options?.slippagePct ?? 0.03));
  const warmup = 45;
  if (closes.length < warmup + horizonDays * 3) return null;

  const trimmed = closes.slice(-260);
  const stratIds: Array<Exclude<OptionStrategyKind, "long-strangle">> = [
    "iron-condor",
    "bull-put-credit",
    "bear-call-credit",
    "bull-call-debit",
    "bear-put-debit",
  ];
  const names: Record<Exclude<OptionStrategyKind, "long-strangle">, string> = {
    "iron-condor": "Iron Condor",
    "bull-put-credit": "Bull Put Credit",
    "bear-call-credit": "Bear Call Credit",
    "bull-call-debit": "Bull Call Debit",
    "bear-put-debit": "Bear Put Debit",
  };
  const bucket: Record<string, number[]> = { adaptive: [] };
  for (const id of stratIds) bucket[id] = [];

  let ivSum = 0;
  let rvSum = 0;
  let samples = 0;

  for (let t = warmup; t + horizonDays < trimmed.length; t += horizonDays) {
    const history = trimmed.slice(0, t + 1); // STRICT zero-look-ahead slice
    const rv20 = computeRealizedVolatility(history, 20);
    const rv5 = computeRealizedVolatility(history, 6);
    const rv45 = computeRealizedVolatility(history, 40) ?? rv20;
    if (!rv20) continue;

    // Empirical variance risk premium model: IV lags sudden vol spikes and stays elevated after selloffs
    const volRatio = rv5 ? rv5 / rv20 : 1;
    const volStress = volRatio > 1.25 ? 1.16 : volRatio < 0.82 ? 1.06 : 1.11;
    const entryIv = Math.min(1.5, Math.max(0.11, (rv20 * 0.65 + (rv45 ?? rv20) * 0.35) * volStress));
    const entrySpot = trimmed[t];
    const sma20 = history.slice(-20).reduce((a, b) => a + b, 0) / 20;
    const sma40 = history.slice(-40).reduce((a, b) => a + b, 0) / 40;
    const trendPct = (sma20 - sma40) / sma40;
    const spotVsSma20 = (entrySpot - sma20) / sma20;
    const path = trimmed.slice(t + 1, t + 1 + horizonDays);

    // Choose adaptive strategy strictly from past state:
    // - Strong confirmed trend + reasonable IV -> directional Debit Spread
    // - Elevated IV selloff or moderate trend -> aligned Credit Spread (avoid overpaying for high-IV puts)
    // - Range-bound regime -> Iron Condor
    const ret20 = history.length >= 21 ? (entrySpot - history[history.length - 21]) / history[history.length - 21] : 0;
    let chosen: Exclude<OptionStrategyKind, "long-strangle">;
    if (trendPct >= 0.022 && spotVsSma20 > 0 && ret20 > 0.02 && entryIv < 0.35) {
      chosen = "bull-call-debit";
    } else if (trendPct <= -0.022 && spotVsSma20 < 0 && ret20 < -0.02 && entryIv < 0.28) {
      chosen = "bear-put-debit";
    } else if (trendPct >= 0.01 && spotVsSma20 >= -0.005) {
      chosen = "bull-put-credit";
    } else if (trendPct <= -0.01 && spotVsSma20 <= 0.005) {
      chosen = "bear-call-credit";
    } else {
      chosen = "iron-condor";
    }

    for (const id of stratIds) {
      const r = simulateSpreadTrade({
        strategy: id,
        entrySpot,
        pathCloses: path,
        entryIv,
        horizonDays,
        slippagePct,
      });
      bucket[id].push(r);
      if (id === chosen) bucket.adaptive.push(r);
    }

    // Track realized vol over the realized holding window for IV-vs-RV comparison
    const realizedWindow = computeRealizedVolatility(trimmed.slice(t, t + 1 + horizonDays), horizonDays);
    ivSum += entryIv * 100;
    rvSum += (realizedWindow ?? rv20) * 100;
    samples++;
  }

  if (!samples) return null;

  return {
    barsUsed: trimmed.length,
    horizonDays,
    slippagePct: slippagePct * 100,
    avgIvPct: ivSum / samples,
    avgRvPct: rvSum / samples,
    adaptive: summarizeTradeReturns("adaptive", "Assistent (Adaptiv)", bucket.adaptive),
    strategies: stratIds.map((id) => summarizeTradeReturns(id, names[id], bucket[id])),
  };
}
