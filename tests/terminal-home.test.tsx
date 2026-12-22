// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { render, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
import {
  classifyBtpBundSpread,
  classifyOatBundSpread,
  classifyYieldCurve,
  clearTerminalHomeCache,
  computeRiskRegime,
  fetchTerminalHomeData,
  type TerminalHomePayload,
} from "@/lib/server/terminalHome";
import { clearFeedCache } from "@/lib/server/feeds";
import { parseTerminalCommand } from "@/lib/terminal/commands";
import { TerminalHomePanel } from "@/components/TerminalHomePanel";

function yahooChartResp(price: number, prev: number) {
  const t = Math.floor(Date.UTC(2026, 11, 21, 16, 0) / 1000);
  return new Response(
    JSON.stringify({
      chart: {
        result: [
          {
            meta: { regularMarketPrice: price, previousClose: prev },
            timestamp: [t - 86_400, t],
            indicators: {
              quote: [
                {
                  open: [prev, price],
                  high: [prev, price],
                  low: [prev, price],
                  close: [prev, price],
                  volume: [100, 100],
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

describe("Terminal Home Overview (Spreads, Bonds, Oil, US10Y & Events)", () => {
  beforeEach(() => {
    clearTerminalHomeCache();
    clearFeedCache();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("classifies OAT-Bund, BTP-Bund, Yield Curve and Risk Regime accurately", () => {
    expect(classifyOatBundSpread(52).status).toBe("calm");
    expect(classifyOatBundSpread(74).status).toBe("elevated");
    expect(classifyOatBundSpread(92).status).toBe("stress");

    expect(classifyBtpBundSpread(110).status).toBe("calm");
    expect(classifyBtpBundSpread(185).status).toBe("stress");

    expect(classifyYieldCurve(-15).status).toBe("inverted");
    expect(classifyYieldCurve(38).status).toBe("calm");

    expect(
      computeRiskRegime({ vix: 28, hyOasBps: 480, oatBundBps: 90, fearGreedValue: 20, fearGreedLabel: "Fear" }).regime,
    ).toBe("risk-off");
    expect(
      computeRiskRegime({ vix: 13.5, hyOasBps: 310, oatBundBps: 50, fearGreedValue: 70, fearGreedLabel: "Greed" }).regime,
    ).toBe("risk-on");
  });

  it("parses HOME, OVERVIEW, SPREADS, OAT, BUND, and OIL commands", () => {
    for (const cmd of ["HOME", "OVERVIEW", "START", "DASHBOARD", "SPREADS", "OAT", "BUND", "OIL"]) {
      expect(parseTerminalCommand(cmd)).toEqual({ kind: "view", view: "home" });
    }
  });

  it("aggregates FR-DE OAT-Bund spread, IT-DE BTP-Bund, US10Y-2Y, Brent/WTI oil & upcoming events from free feeds", async () => {
    const now = Date.UTC(2026, 11, 22, 12, 0);
    const quotePrices: Record<string, [number, number]> = {
      "^GSPC": [6020, 5990],
      "^GDAXI": [20350, 20210],
      "^TNX": [4.38, 4.32],
      "^VIX": [14.8, 15.2],
      "BZ=F": [74.5, 73.1],
      "CL=F": [70.2, 69.0],
      "GC=F": [2660, 2645],
      "DX-Y.NYB": [106.4, 106.1],
      "EURUSD=X": [1.052, 1.055],
    };
    const fredCsv: Record<string, string> = {
      IRLTLT01DEM156N: "observation_date,IRLTLT01DEM156N\n2026-11-01,2.25\n2026-12-01,2.30\n",
      IRLTLT01FRM156N: "observation_date,IRLTLT01FRM156N\n2026-11-01,2.95\n2026-12-01,3.08\n",
      IRLTLT01ITM156N: "observation_date,IRLTLT01ITM156N\n2026-11-01,3.45\n2026-12-01,3.55\n",
      DGS10: "observation_date,DGS10\n2026-12-18,4.32\n2026-12-19,4.38\n",
      DGS2: "observation_date,DGS2\n2026-12-18,4.15\n2026-12-19,4.12\n",
      T10Y2Y: "observation_date,T10Y2Y\n2026-12-18,0.17\n2026-12-19,0.26\n",
      BAMLH0A0HYM2: "observation_date,BAMLH0A0HYM2\n2026-12-18,3.25\n2026-12-19,3.20\n",
      DFEDTARU: "observation_date,DFEDTARU\n2026-12-01,4.25\n",
      ECBDFR: "observation_date,ECBDFR\n2026-12-01,2.75\n",
    };

    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("fred.stlouisfed.org")) {
        const id = new URL(url).searchParams.get("id") ?? "";
        return fredCsv[id] ? new Response(fredCsv[id], { status: 200 }) : new Response("", { status: 404 });
      }
      if (url.includes("nfs.faireconomy.media")) {
        return new Response(
          JSON.stringify([
            {
              title: "US Core PCE Price Index m/m",
              country: "USD",
              date: new Date(now + 4 * 3_600_000).toISOString(),
              impact: "High",
              forecast: "0.2%",
              previous: "0.3%",
            },
            {
              title: "ECB Monetary Policy Statement",
              country: "EUR",
              date: new Date(now + 26 * 3_600_000).toISOString(),
              impact: "High",
              forecast: "",
              previous: "",
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("alternative.me/fng")) {
        return new Response(
          JSON.stringify({ data: [{ value: "66", value_classification: "Greed", timestamp: String(Math.floor(now / 1000)) }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      for (const [ticker, [p, prev]] of Object.entries(quotePrices)) {
        if (url.includes(encodeURIComponent(ticker)) || url.includes(ticker)) {
          return yahooChartResp(p, prev);
        }
      }
      return new Response("", { status: 404 });
    }) as unknown as typeof fetch;

    const data = await fetchTerminalHomeData(fetcher, now);
    const oatBund = data.spreads.find((s) => s.id === "oat-bund")!;
    const btpBund = data.spreads.find((s) => s.id === "btp-bund")!;
    const us10y2y = data.spreads.find((s) => s.id === "us-10y-2y")!;
    const brentWti = data.spreads.find((s) => s.id === "brent-wti")!;

    // FR 3.08% - DE 2.30% = +78 bps (elevated, +8 bps vs prior 70 bps)
    expect(oatBund.valueBps).toBe(78);
    expect(oatBund.changeBps).toBe(8);
    expect(oatBund.status).toBe("elevated");

    // IT 3.55% - DE 2.30% = +125 bps
    expect(btpBund.valueBps).toBe(125);
    expect(us10y2y.valueBps).toBe(26);
    expect(brentWti.valueUsd).toBe(4.3);

    expect(data.policyRates.fed.rate).toBe(4.25);
    expect(data.policyRates.ecb.rate).toBe(2.75);
    expect(data.riskRegime.regime).toBe("risk-on");
    expect(data.upcomingEvents.length).toBe(2);
    expect(data.upcomingEvents[0].title).toContain("US Core PCE");
  });

  it("renders TerminalHomePanel with spreads, oil, US10Y, upcoming events, and interactive navigation", async () => {
    const mockPayload: TerminalHomePayload = {
      updatedAt: Date.UTC(2026, 11, 22, 12, 30),
      source: "Yahoo Finance · FRED · ForexFactory",
      quotes: [
        { id: "sp500", label: "S&P 500", group: "indices", symbol: "YF:^GSPC", price: 6020, changePct: 0.5, unit: "pts", decimals: 0 },
        { id: "us10y", label: "US 10Y Treasury", group: "rates", symbol: "YF:^TNX", price: 4.38, changePct: 1.2, unit: "%", decimals: 2 },
        { id: "brent", label: "Brent Öl", group: "energy", symbol: "YF:BZ=F", price: 74.5, changePct: 1.9, unit: "$", decimals: 2 },
      ],
      spreads: [
        {
          id: "oat-bund",
          label: "Frankreich – Deutschland (10J)",
          subtitle: "OAT–Bund Spread · Euro-Stabilität",
          valueBps: 78,
          changeBps: 8,
          unit: "bps",
          status: "elevated",
          statusLabel: "Erhöht (60–85 bps)",
          date: "2026-12-01",
        },
      ],
      bonds: [
        { country: "Deutschland", code: "DE", label: "DE 10Y Bund", yield10y: 2.3, prevYield10y: 2.25, changeBps: 5, spreadVsDeBps: 0, spreadVsUsBps: -208, date: "2026-12-01", source: "FRED" },
        { country: "Frankreich", code: "FR", label: "FR 10Y OAT", yield10y: 3.08, prevYield10y: 2.95, changeBps: 13, spreadVsDeBps: 78, spreadVsUsBps: -130, date: "2026-12-01", source: "FRED" },
      ],
      policyRates: { fed: { rate: 4.25, date: "2026-12-01" }, ecb: { rate: 2.75, date: "2026-12-01" } },
      riskRegime: { regime: "risk-on", label: "Risk-On / Konstruktiv", reason: "VIX niedrig (14.8)", fearGreedValue: 66, fearGreedLabel: "Greed" },
      upcomingEvents: [
        {
          id: "ev-pce",
          title: "US Core PCE Price Index m/m",
          country: "USD",
          impact: "high",
          time: Date.now() + 7_200_000,
          forecast: "0.2%",
          previous: "0.3%",
          actual: "",
        },
      ],
    };

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(mockPayload), { status: 200, headers: { "content-type": "application/json" } }),
    );

    const onOpenChart = vi.fn();
    const onNavigateView = vi.fn();
    const { container } = render(<TerminalHomePanel onOpenChart={onOpenChart} onNavigateView={onNavigateView} />);
    const panel = within(container);

    await waitFor(() => {
      expect(container.textContent).toContain("Frankreich – Deutschland (10J)");
    });
    expect(container.textContent).toContain("+78 bps");
    expect(container.textContent).toContain("$74.50");
    expect(container.textContent).toContain("4.38%");
    expect(container.textContent).toContain("US Core PCE Price Index m/m");

    fireEvent.click(panel.getByRole("button", { name: /Brent Öl/i }));
    expect(onOpenChart).toHaveBeenCalledWith("YF:BZ=F");

    fireEvent.click(panel.getByRole("button", { name: /FX Währungsstärke/i }));
    expect(onNavigateView).toHaveBeenCalledWith("fx");
  });
});
