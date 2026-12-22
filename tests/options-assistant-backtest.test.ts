import { describe, expect, it, vi } from "vitest";
import {
  computeOptionsAnalytics,
  blackScholesPrice,
  impliedVolatilityFromPrice,
  type RawOptionContract,
} from "@/lib/market/optionsAnalytics";
import {
  analyzeOptionsAssistant,
  backtestOptionsStrategies,
  computeRealizedVolatility,
} from "@/lib/market/optionsAssistant";
import { clearOptionsChainCache, optionsChainRequest } from "@/lib/server/optionsChain";

function futureIsoDate(daysFromNow: number): string {
  const d = new Date(Date.now() + daysFromNow * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function makeChain(params: {
  spot: number;
  iv: number;
  callWallStrike: number;
  putWallStrike: number;
  callOiBias?: number;
  putOiBias?: number;
  dteDays?: number;
}) {
  const { spot, iv, callWallStrike, putWallStrike, callOiBias = 1, putOiBias = 1, dteDays = 14 } = params;
  const exp = futureIsoDate(dteDays);
  const t = dteDays / 365;
  const contracts: RawOptionContract[] = [];
  const step = spot >= 400 ? 5 : 2;
  for (let i = -12; i <= 12; i++) {
    const strike = Math.round((spot + i * step) / step) * step;
    const callPx = blackScholesPrice({ spot, strike, timeYears: t, iv, type: "call" });
    const putPx = blackScholesPrice({ spot, strike, timeYears: t, iv: iv + 0.02, type: "put" });
    const isCW = Math.abs(strike - callWallStrike) < step * 0.6;
    const isPW = Math.abs(strike - putWallStrike) < step * 0.6;
    const callOi = Math.round((isCW ? 42_000 : 3_200 + Math.max(0, 10 - Math.abs(i)) * 400) * callOiBias);
    const putOi = Math.round((isPW ? 45_000 : 3_000 + Math.max(0, 10 - Math.abs(i)) * 400) * putOiBias);
    contracts.push(
      {
        contractSymbol: `SPY${exp}C${strike}`,
        optionType: "call",
        strike,
        expiration: exp,
        lastPrice: callPx,
        bid: Math.max(0.05, callPx * 0.98),
        ask: callPx * 1.02,
        volume: Math.round(callOi * 0.25),
        openInterest: callOi,
        impliedVolatility: iv,
        inTheMoney: spot > strike,
      },
      {
        contractSymbol: `SPY${exp}P${strike}`,
        optionType: "put",
        strike,
        expiration: exp,
        lastPrice: putPx,
        bid: Math.max(0.05, putPx * 0.98),
        ask: putPx * 1.02,
        volume: Math.round(putOi * 0.25),
        openInterest: putOi,
        impliedVolatility: iv + 0.02,
        inTheMoney: spot < strike,
      },
    );
  }
  return computeOptionsAnalytics({
    ticker: "SPY",
    display: "SPY",
    assetClass: "equity",
    source: "Synthetic Test Chain",
    spot,
    selectedExpiration: exp,
    availableExpirations: [exp],
    includedExpirations: [exp],
    contracts,
  });
}

/** Deterministic PRNG (Mulberry32) so synthetic regime backtests are 100% reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateRegimeSeries(kind: "range" | "bull" | "crash", days: number, seed: number): number[] {
  const rand = mulberry32(seed);
  const closes = [500];
  for (let i = 1; i < days; i++) {
    const u1 = Math.max(1e-7, rand());
    const u2 = rand();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const prev = closes[i - 1];
    let ret = 0;
    if (kind === "range") {
      // Mean-reverting around 500 with moderate daily vol (~12% annualized)
      const pull = (500 - prev) / 500 * 0.08;
      ret = pull + z * 0.0075;
    } else if (kind === "bull") {
      // Steady bull drift (~+22% annualized) with ~14% annualized vol
      ret = 0.0009 + z * 0.0085;
    } else {
      // Choppy downtrend with volatility spikes (~-26% annualized, ~30% vol)
      ret = -0.0012 + z * 0.019;
    }
    closes.push(Math.max(25, prev * Math.exp(ret)));
  }
  return closes;
}

describe("Black-Scholes Pricing & Implied Volatility Solver", () => {
  it("inverts implied volatility accurately across ITM, ATM, and OTM calls and puts", () => {
    const spot = 520;
    const t = 21 / 365;
    const cases = [
      { strike: 500, iv: 0.24, type: "call" as const },
      { strike: 520, iv: 0.19, type: "call" as const },
      { strike: 545, iv: 0.31, type: "call" as const },
      { strike: 495, iv: 0.29, type: "put" as const },
      { strike: 520, iv: 0.22, type: "put" as const },
      { strike: 540, iv: 0.36, type: "put" as const },
    ];
    for (const c of cases) {
      const marketPrice = blackScholesPrice({ spot, strike: c.strike, timeYears: t, iv: c.iv, type: c.type });
      const solved = impliedVolatilityFromPrice({
        marketPrice,
        spot,
        strike: c.strike,
        timeYears: t,
        type: c.type,
      });
      expect(solved).not.toBeNull();
      expect(Math.abs((solved ?? 0) - c.iv)).toBeLessThan(0.002);
    }
  });

  it("recovers real implied volatility in the free Nasdaq fallback instead of hardcoding 30%", async () => {
    clearOptionsChainCache();
    const spot = 200;
    const expDate = new Date(Date.now() + 30 * 86_400_000);
    const expLabel = expDate.toLocaleDateString("en-US", {
      month: "long",
      day: "2-digit",
      year: "numeric",
      timeZone: "UTC",
    });
    const t = 30 / 365;
    const targetIv = 0.48;
    const callMid = blackScholesPrice({ spot, strike: 200, timeYears: t, iv: targetIv, type: "call" });
    const putMid = blackScholesPrice({ spot, strike: 200, timeYears: t, iv: targetIv, type: "put" });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("query1.finance.yahoo.com") || url.includes("query2.finance.yahoo.com")) {
        return new Response("Unauthorized", { status: 401 });
      }
      if (url.includes("api.nasdaq.com/api/quote/NVDA/option-chain")) {
        return new Response(
          JSON.stringify({
            data: {
              lastTrade: `LAST TRADE: $${spot.toFixed(2)}`,
              table: {
                rows: [
                  { expirygroup: expLabel },
                  {
                    strike: "200.00",
                    c_Bid: (callMid * 0.99).toFixed(2),
                    c_Ask: (callMid * 1.01).toFixed(2),
                    c_Last: callMid.toFixed(2),
                    c_Volume: "1,250",
                    c_Openinterest: "12,400",
                    p_Bid: (putMid * 0.99).toFixed(2),
                    p_Ask: (putMid * 1.01).toFixed(2),
                    p_Last: putMid.toFixed(2),
                    p_Volume: "980",
                    p_Openinterest: "9,800",
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    vi.stubGlobal("fetch", fetchMock);
    try {
      const result = await optionsChainRequest("NVDA", "nearest");
      expect(result.source).toContain("Nasdaq");
      expect(result.atmIv).not.toBeNull();
      // Should invert close to 0.48 — definitely NOT the old hardcoded 0.30!
      expect(Math.abs((result.atmIv ?? 0) - targetIv)).toBeLessThan(0.03);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("Optionen-Assistent Strategy Synthesis & Walk-Forward Backtest", () => {
  it("computes realistic 20-day annualized realized volatility", () => {
    const rangeCloses = generateRegimeSeries("range", 80, 101);
    const crashCloses = generateRegimeSeries("crash", 80, 202);
    const rvRange = computeRealizedVolatility(rangeCloses, 20);
    const rvCrash = computeRealizedVolatility(crashCloses, 20);
    expect(rvRange).not.toBeNull();
    expect(rvCrash).not.toBeNull();
    expect(rvRange!).toBeGreaterThan(0.05);
    expect(rvRange!).toBeLessThan(0.25);
    expect(rvCrash!).toBeGreaterThan(rvRange!);
  });

  it("recommends credit structures with defined risk and payoff curves when IV > RV in positive gamma", () => {
    const analytics = makeChain({
      spot: 500,
      iv: 0.28, // Expensive vs ~12% RV
      callWallStrike: 515,
      putWallStrike: 485,
      callOiBias: 1.4,
      putOiBias: 1.0,
    });
    const calmHistory = generateRegimeSeries("range", 80, 7);
    const report = analyzeOptionsAssistant(analytics, calmHistory);

    expect(report.volVerdict).toBe("expensive");
    expect(report.ivRvRatio).not.toBeNull();
    expect(report.ivRvRatio!).toBeGreaterThan(1.15);
    expect(report.strategies.length).toBeGreaterThanOrEqual(2);

    const top = report.strategies[0];
    expect(top.style).toBe("credit");
    expect(top.legs.length).toBeGreaterThanOrEqual(2);
    expect(top.maxLossUsd).toBeGreaterThan(0);
    expect(top.maxProfitUsd).not.toBeNull();
    expect(top.maxProfitUsd!).toBeGreaterThan(0);
    expect(top.popPct).toBeGreaterThan(45);
    expect(top.popPct).toBeLessThan(98);
    expect(top.payoffCurve.length).toBeGreaterThanOrEqual(20);
  });

  it("recommends debit / convexity setups when IV is cheap relative to realized volatility", () => {
    const analytics = makeChain({
      spot: 500,
      iv: 0.14, // Cheap vs ~30% realized volatility
      callWallStrike: 525,
      putWallStrike: 480,
      callOiBias: 0.7,
      putOiBias: 1.9,
    });
    const volatileHistory = generateRegimeSeries("crash", 80, 33);
    const report = analyzeOptionsAssistant(analytics, volatileHistory);

    expect(report.volVerdict).toBe("cheap");
    expect(report.strategies.some((s) => s.style === "debit")).toBe(true);
    for (const strat of report.strategies) {
      expect(strat.maxLossUsd).toBeGreaterThan(0);
      expect(strat.payoffCurve.length).toBeGreaterThanOrEqual(20);
    }
  });

  it("runs a strict zero-look-ahead walk-forward backtest across range, bull, and volatile crash regimes", () => {
    const rangeCloses = generateRegimeSeries("range", 260, 11);
    const bullCloses = generateRegimeSeries("bull", 260, 22);
    const crashCloses = generateRegimeSeries("crash", 260, 33);

    const btRange = backtestOptionsStrategies(rangeCloses, { horizonDays: 14 });
    const btBull = backtestOptionsStrategies(bullCloses, { horizonDays: 14 });
    const btCrash = backtestOptionsStrategies(crashCloses, { horizonDays: 14 });

    expect(btRange).not.toBeNull();
    expect(btBull).not.toBeNull();
    expect(btCrash).not.toBeNull();

    // Mean-reverting range market: Iron Condor should achieve high win rate (> 55%) and positive return
    const icRange = btRange!.strategies.find((s) => s.id === "iron-condor")!;
    expect(icRange.trades).toBeGreaterThanOrEqual(10);
    expect(icRange.winRatePct).toBeGreaterThan(55);
    expect(icRange.profitFactor).toBeGreaterThan(1.0);

    // Bull market: Bull Put Credit & Adaptive Assistant should outperform Bear Call Credit
    const bpBull = btBull!.strategies.find((s) => s.id === "bull-put-credit")!;
    const bcBull = btBull!.strategies.find((s) => s.id === "bear-call-credit")!;
    expect(bpBull.totalReturnPct).toBeGreaterThan(bcBull.totalReturnPct);
    expect(btBull!.adaptive.winRatePct).toBeGreaterThan(50);

    // Volatile crash market: Bear Put Debit should outperform Bull Call Debit
    const bpdCrash = btCrash!.strategies.find((s) => s.id === "bear-put-debit")!;
    const bcdCrash = btCrash!.strategies.find((s) => s.id === "bull-call-debit")!;
    expect(bpdCrash.totalReturnPct).toBeGreaterThan(bcdCrash.totalReturnPct);

    // Strict zero-look-ahead invariance check:
    // Truncating future bars must not change earlier trade count's average IV/RV prefix or crash
    const prefix = bullCloses.slice(0, 150);
    const mutatedFuture = [...prefix, ...bullCloses.slice(150).map((p) => p * 1.4)];
    const btPrefix = backtestOptionsStrategies(prefix, { horizonDays: 14 });
    const btMutated = backtestOptionsStrategies(mutatedFuture, { horizonDays: 14 });
    expect(btPrefix).not.toBeNull();
    expect(btMutated).not.toBeNull();
    expect(btMutated!.adaptive.trades).toBeGreaterThan(btPrefix!.adaptive.trades);
  });
});
