// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { render, fireEvent, waitFor, within, cleanup, act } from "@testing-library/react";
import {
  alignFxUsdSeries,
  computeCurrencyStrengthSnapshots,
  computeFxCrossMatrix,
  resampleTo4h,
  type FxBarPoint,
  type FxCentralBankRow,
  type FxTerminalPayload,
} from "@/lib/market/fxStrength";
import { clearFxDataCache, fetchFxTerminalData } from "@/lib/server/fxData";
import { parseTerminalCommand } from "@/lib/terminal/commands";
import { FxPanel } from "@/components/FxPanel";

function makeLinearBars(start: number, end: number, count = 24, startMs = Date.UTC(2026, 11, 20, 0, 0)): FxBarPoint[] {
  return Array.from({ length: count }, (_, i) => ({
    time: startMs + i * 900_000,
    close: start + ((end - start) * i) / (count - 1),
  }));
}

function makeYahooChartResponse(bars: FxBarPoint[]) {
  return new Response(
    JSON.stringify({
      chart: {
        result: [
          {
            meta: {
              symbol: "FX",
              regularMarketPrice: bars.at(-1)?.close ?? 1,
              previousClose: bars.at(-2)?.close ?? 1,
            },
            timestamp: bars.map((b) => Math.floor(b.time / 1000)),
            indicators: {
              quote: [
                {
                  open: bars.map((b) => b.close),
                  high: bars.map((b) => b.close * 1.001),
                  low: bars.map((b) => b.close * 0.999),
                  close: bars.map((b) => b.close),
                  volume: bars.map(() => 1000),
                },
              ],
            },
          },
        ],
      },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

describe("FX Currency Strength & 28-Cross Engine", () => {
  it("computes zero-sum G8 strength (0..100), exact cross rates, and playback history", () => {
    // GBP strengthens strongly (+2.5%), CHF weakens strongly (USDCHF rises +2.5% -> CHF falls -2.5%)
    const { times, usdRates } = alignFxUsdSeries({
      EUR: makeLinearBars(1.08, 1.092),
      GBP: makeLinearBars(1.26, 1.292),
      AUD: makeLinearBars(0.65, 0.656),
      NZD: makeLinearBars(0.59, 0.598),
      JPY: makeLinearBars(154.0, 155.5), // weak JPY
      CAD: makeLinearBars(1.39, 1.402), // weak CAD
      CHF: makeLinearBars(0.88, 0.903), // weakest CHF
    });

    const snapshots = computeCurrencyStrengthSnapshots(times, usdRates, "impulse", 16);
    expect(snapshots.length).toBeGreaterThanOrEqual(10);
    const live = snapshots[0];
    expect(live.candlesAgo).toBe(0);
    expect(live.entries).toHaveLength(8);
    expect(live.entries[0].currency).toBe("GBP");
    expect(live.entries[0].score).toBe(100);
    expect(live.entries[7].currency).toBe("CHF");
    expect(live.entries[7].score).toBe(0);

    // Zero-sum invariant across equal-weighted G8 cross returns
    const sumReturns = live.entries.reduce((acc, e) => acc + e.returnPct, 0);
    expect(Math.abs(sumReturns)).toBeLessThan(0.02);

    const centralBanks: FxCentralBankRow[] = [
      { currency: "USD", centralBank: "Fed", centralBankFull: "Federal Reserve", policyRate: 4.25, policyRatePrev: 4.5, policyRateChangeBps: -25, policyRateDate: "2026-12-01", policyRateSource: "FRED", bond10y: 4.2, bond10yPrev: 4.1, bond10yChangeBps: 10, bond10yDate: "2026-12-20", stance: "dovish", carryVsUsdBps: 0, bondSpreadVsUsBps: 0 },
      { currency: "GBP", centralBank: "BoE", centralBankFull: "Bank of England", policyRate: 4.5, policyRatePrev: 4.5, policyRateChangeBps: 0, policyRateDate: "2026-12-01", policyRateSource: "FRED", bond10y: 4.35, bond10yPrev: 4.3, bond10yChangeBps: 5, bond10yDate: "2026-12-20", stance: "neutral", carryVsUsdBps: 25, bondSpreadVsUsBps: 15 },
      { currency: "CHF", centralBank: "SNB", centralBankFull: "SNB", policyRate: 0.5, policyRatePrev: 0.75, policyRateChangeBps: -25, policyRateDate: "2026-12-01", policyRateSource: "FRED", bond10y: 0.45, bond10yPrev: 0.5, bond10yChangeBps: -5, bond10yDate: "2026-12-20", stance: "dovish", carryVsUsdBps: -375, bondSpreadVsUsBps: -375 },
    ];

    const crosses = computeFxCrossMatrix({ usdRates, latestStrength: live.entries, centralBanks });
    expect(crosses).toHaveLength(28);
    const gbpChf = crosses.find((c) => c.pair === "GBP/CHF")!;
    expect(gbpChf).toBeTruthy();
    expect(gbpChf.yahooSymbol).toBe("YF:GBPCHF=X");
    expect(gbpChf.bias).toBe("long");
    expect(gbpChf.strengthSpread).toBe(100);
    expect(gbpChf.carryBps).toBe(400);
    // Exact no-arbitrage cross rate: GBPUSD * USDCHF
    expect(gbpChf.rate).toBeCloseTo(1.292 * 0.903, 3);
    expect(crosses[0].pair).toBe("GBP/CHF");
  });

  it("resamples hourly FX bars cleanly into 4-hour UTC buckets", () => {
    const start = Date.UTC(2026, 11, 20, 0, 0);
    const hourly: FxBarPoint[] = Array.from({ length: 12 }, (_, i) => ({
      time: start + i * 3_600_000,
      close: 1.08 + i * 0.001,
    }));
    const h4 = resampleTo4h(hourly);
    expect(h4).toHaveLength(3);
    expect(h4[0].close).toBeCloseTo(1.083, 5);
    expect(h4[2].close).toBeCloseTo(1.091, 5);
  });

  it("parses FX, FOREX, STRENGTH, RATES, BONDS, CARRY, and DXY terminal commands", () => {
    for (const cmd of ["FX", "FOREX", "STRENGTH", "CURRENCIES", "RATES", "BONDS", "CARRY", "DXY"]) {
      expect(parseTerminalCommand(cmd)).toEqual({ kind: "view", view: "fx" });
    }
  });
});

describe("FX Server Aggregator (Yahoo + FRED zero-API-key)", () => {
  beforeEach(() => clearFxDataCache());

  it("combines 7 Yahoo FX pairs with FRED G8 policy rates and 10Y bond yields", async () => {
    const barsByTicker: Record<string, FxBarPoint[]> = {
      "EURUSD=X": makeLinearBars(1.08, 1.088),
      "GBPUSD=X": makeLinearBars(1.26, 1.285),
      "AUDUSD=X": makeLinearBars(0.65, 0.655),
      "NZDUSD=X": makeLinearBars(0.59, 0.596),
      "USDJPY=X": makeLinearBars(154.0, 156.2),
      "USDCAD=X": makeLinearBars(1.39, 1.396),
      "USDCHF=X": makeLinearBars(0.88, 0.892),
      "DX-Y.NYB": makeLinearBars(106.5, 105.9, 6),
      "^TNX": makeLinearBars(4.32, 4.25, 6),
      "^FVX": makeLinearBars(4.12, 4.08, 6),
      "GC=F": makeLinearBars(2650, 2680, 6),
      "^VIX": makeLinearBars(15.4, 14.8, 6),
    };
    const fredCsv: Record<string, string> = {
      DFEDTARU: "observation_date,DFEDTARU\n2026-11-01,4.50\n2026-12-01,4.25\n",
      ECBDFR: "observation_date,ECBDFR\n2026-11-01,3.00\n2026-12-01,2.75\n",
      IUDSOIA: "observation_date,IUDSOIA\n2026-11-01,4.70\n2026-12-01,4.70\n",
      IRSTCI01JPM156N: "observation_date,IRSTCI01JPM156N\n2026-11-01,0.25\n2026-12-01,0.50\n",
      DGS10: "observation_date,DGS10\n2026-12-18,4.30\n2026-12-19,4.25\n",
      T10Y2Y: "observation_date,T10Y2Y\n2026-12-18,0.18\n2026-12-19,0.22\n",
      IRLTLT01DEM156N: "observation_date,IRLTLT01DEM156N\n2026-11-01,2.30\n2026-12-01,2.24\n",
    };

    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("fred.stlouisfed.org")) {
        const id = new URL(url).searchParams.get("id") ?? "";
        const csv = fredCsv[id];
        return csv ? new Response(csv, { status: 200 }) : new Response("", { status: 404 });
      }
      for (const [ticker, bars] of Object.entries(barsByTicker)) {
        if (url.includes(encodeURIComponent(ticker)) || url.includes(ticker)) {
          return makeYahooChartResponse(bars);
        }
      }
      return new Response("Not Found", { status: 404 });
    }) as unknown as typeof fetch;

    const payload = await fetchFxTerminalData("15m", fetcher, Date.UTC(2026, 11, 22, 8, 30));
    expect(payload.timeframe).toBe("15m");
    expect(payload.impulseSnapshots[0].entries).toHaveLength(8);
    expect(payload.crosses).toHaveLength(28);
    expect(payload.us10y2ySpread).toBe(0.22);

    const usd = payload.centralBanks.find((c) => c.currency === "USD")!;
    const eur = payload.centralBanks.find((c) => c.currency === "EUR")!;
    const jpy = payload.centralBanks.find((c) => c.currency === "JPY")!;
    expect(usd.policyRate).toBe(4.25);
    expect(usd.stance).toBe("dovish");
    expect(eur.policyRate).toBe(2.75);
    expect(eur.carryVsUsdBps).toBe(-150);
    expect(eur.bond10y).toBe(2.24);
    expect(jpy.stance).toBe("hawkish");
  });
});

describe("FxPanel UI Rendering & Interactions", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const samplePayload: FxTerminalPayload = {
    timeframe: "15m",
    updatedAt: Date.UTC(2026, 11, 22, 8, 55),
    source: "Yahoo Finance FX · FRED",
    impulseSnapshots: [
      {
        candlesAgo: 0,
        time: Date.UTC(2026, 11, 22, 8, 55),
        entries: [
          { currency: "GBP", score: 100, returnPct: 0.42, deltaScore: 8, usdRate: 1.29 },
          { currency: "NZD", score: 92, returnPct: 0.35, deltaScore: 4, usdRate: 0.60 },
          { currency: "EUR", score: 70, returnPct: 0.18, deltaScore: 2, usdRate: 1.09 },
          { currency: "AUD", score: 57, returnPct: 0.08, deltaScore: -1, usdRate: 0.66 },
          { currency: "USD", score: 31, returnPct: -0.12, deltaScore: -3, usdRate: 1 },
          { currency: "CAD", score: 10, returnPct: -0.25, deltaScore: -2, usdRate: 1.40 },
          { currency: "JPY", score: 7, returnPct: -0.29, deltaScore: -4, usdRate: 155.4 },
          { currency: "CHF", score: 0, returnPct: -0.37, deltaScore: -4, usdRate: 0.90 },
        ],
      },
      {
        candlesAgo: 1,
        time: Date.UTC(2026, 11, 22, 8, 40),
        entries: [
          { currency: "NZD", score: 100, returnPct: 0.3, deltaScore: 0, usdRate: 0.599 },
          { currency: "GBP", score: 92, returnPct: 0.25, deltaScore: 0, usdRate: 1.288 },
          { currency: "EUR", score: 68, returnPct: 0.12, deltaScore: 0, usdRate: 1.089 },
          { currency: "AUD", score: 58, returnPct: 0.06, deltaScore: 0, usdRate: 0.659 },
          { currency: "USD", score: 34, returnPct: -0.1, deltaScore: 0, usdRate: 1 },
          { currency: "CAD", score: 12, returnPct: -0.2, deltaScore: 0, usdRate: 1.399 },
          { currency: "JPY", score: 11, returnPct: -0.21, deltaScore: 0, usdRate: 155.1 },
          { currency: "CHF", score: 0, returnPct: -0.22, deltaScore: 0, usdRate: 0.899 },
        ],
      },
    ],
    trendSnapshots: [],
    crosses: [
      {
        pair: "GBP/CHF",
        yahooSymbol: "YF:GBPCHF=X",
        base: "GBP",
        quote: "CHF",
        rate: 1.161,
        changePct: 0.79,
        baseScore: 100,
        quoteScore: 0,
        strengthSpread: 100,
        carryBps: 400,
        bondSpreadBps: 390,
        bias: "long",
        confluenceScore: 100,
      },
    ],
    centralBanks: [
      {
        currency: "USD",
        centralBank: "Fed",
        centralBankFull: "Federal Reserve",
        policyRate: 4.25,
        policyRatePrev: 4.5,
        policyRateChangeBps: -25,
        policyRateDate: "2026-12-01",
        policyRateSource: "FRED",
        bond10y: 4.25,
        bond10yPrev: 4.3,
        bond10yChangeBps: -5,
        bond10yDate: "2026-12-20",
        stance: "dovish",
        carryVsUsdBps: 0,
        bondSpreadVsUsBps: 0,
      },
      {
        currency: "EUR",
        centralBank: "EZB",
        centralBankFull: "Europäische Zentralbank",
        policyRate: 2.75,
        policyRatePrev: 3.0,
        policyRateChangeBps: -25,
        policyRateDate: "2026-12-01",
        policyRateSource: "FRED",
        bond10y: 2.24,
        bond10yPrev: 2.3,
        bond10yChangeBps: -6,
        bond10yDate: "2026-12-20",
        stance: "dovish",
        carryVsUsdBps: -150,
        bondSpreadVsUsBps: -201,
      },
    ],
    macroDrivers: [
      { id: "dxy", label: "US-Dollar-Index (DXY)", symbol: "YF:DX-Y.NYB", price: 105.9, changePct: -0.35, unit: "pts" },
      { id: "us10y", label: "US 10Y Yield", symbol: "YF:^TNX", price: 4.25, changePct: -0.8, unit: "%" },
    ],
    us10y2ySpread: 0.22,
  };

  it("renders 8 strength bars, supports timeframe switch, playback, fundamentals, calendar, and chart open", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/terminal-fx")) {
        const tf = new URL(url, "http://localhost").searchParams.get("tf") ?? "15m";
        return new Response(JSON.stringify({ ...samplePayload, timeframe: tf }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/feeds?kind=economic")) {
        return new Response(
          JSON.stringify({
            events: [
              {
                id: "ev-cpi",
                title: "US Core CPI m/m",
                country: "USD",
                impact: "high",
                time: Date.now() + 3_600_000,
                forecast: "0.3%",
                previous: "0.2%",
                actual: "",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("{}", { status: 200 });
    });

    const onOpenChart = vi.fn();
    const { container } = render(<FxPanel onOpenChart={onOpenChart} />);
    const panel = within(container);

    // 1. Wait for strength bars
    await waitFor(() => {
      expect(container.querySelectorAll(".fx-meter-col")).toHaveLength(8);
    });
    expect(container.querySelector(".fx-meter-col strong")?.textContent).toBe("GBP");

    // 2. Step Play-Back 1 candle ago -> NZD becomes #1
    await act(async () => {
      fireEvent.click(panel.getByRole("button", { name: "Eine Kerze zurück" }));
    });
    expect(container.querySelector(".fx-meter-col strong")?.textContent).toBe("NZD");

    // 3. Switch timeframe to h1
    await act(async () => {
      fireEvent.click(panel.getByRole("button", { name: "h1" }));
    });
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith("/api/terminal-fx?tf=1h", expect.anything());
    });

    // 4. Open strongest pair chart
    fireEvent.click(panel.getByRole("button", { name: /Chart GBP\/CHF/i }));
    expect(onOpenChart).toHaveBeenCalledWith("YF:GBPCHF=X");

    // 5. Switch to Zinsen & Bonds tab
    fireEvent.click(panel.getByRole("tab", { name: /Zinsen & Bonds/i }));
    expect(container.textContent).toContain("US-Dollar-Index (DXY)");
    expect(container.textContent).toContain("EZB");
    expect(container.textContent).toContain("-150 bps");

    // 6. Switch to Forex-Kalender tab
    fireEvent.click(panel.getByRole("tab", { name: /Forex-Kalender/i }));
    await waitFor(() => {
      expect(container.textContent).toContain("US Core CPI m/m");
    });

    // 7. Switch to 28 Paare Matrix tab
    fireEvent.click(panel.getByRole("tab", { name: /28 Paare/i }));
    expect(container.textContent).toContain("GBP/CHF");
  });
});
