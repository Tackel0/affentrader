// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import {
  toTwelveDataSymbol,
  twelveDataChart,
  twelveDataQuotes,
  twelveDataSearch,
  twelveDataValidateKey,
} from "@/lib/server/twelvedata";
import { GET as twelveDataGet } from "@/app/api/twelvedata/route";
import { NextRequest } from "next/server";
import {
  useTwelveDataStore,
  TWELVEDATA_STORAGE_KEY,
  hasTwelveDataKey,
  twelveDataApiKey,
} from "@/stores/useTwelveDataStore";
import {
  useAlpacaStore,
  ALPACA_STORAGE_KEY,
  hasAlpacaCredentials,
} from "@/stores/useAlpacaStore";
import { MarketConnections } from "@/components/MarketConnections";

describe("Twelve Data BYOK client & symbol normalization", () => {
  it("maps European, global, index, and FX tickers cleanly to official Twelve Data symbols", () => {
    expect(toTwelveDataSymbol("SAP.DE")).toEqual({ symbol: "SAP", exchange: "XETR" });
    expect(toTwelveDataSymbol("RHM.DE")).toEqual({ symbol: "RHM", exchange: "XETR" });
    expect(toTwelveDataSymbol("ASML.AS")).toEqual({ symbol: "ASML", exchange: "XAMS" });
    expect(toTwelveDataSymbol("SHEL.L")).toEqual({ symbol: "SHEL", exchange: "XLON" });
    expect(toTwelveDataSymbol("MC.PA")).toEqual({ symbol: "MC", exchange: "XPAR" });
    expect(toTwelveDataSymbol("NESN.SW")).toEqual({ symbol: "NESN", exchange: "XSWX" });
    expect(toTwelveDataSymbol("^GSPC")).toEqual({ symbol: "SPX" });
    expect(toTwelveDataSymbol("EURUSD=X")).toEqual({ symbol: "EUR/USD" });
    expect(toTwelveDataSymbol("AAPL")).toEqual({ symbol: "AAPL" });
  });

  it("loads bars, quotes (with >20 chunking), search hits, and validates keys via official api.twelvedata.com", async () => {
    const requestedUrls: string[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      expect(url.startsWith("https://api.twelvedata.com/")).toBe(true);
      if (url.includes("/api_usage")) {
        return new Response(
          JSON.stringify({ current_usage: 12, plan_limit: 800, plan_category: "Basic" }),
          { status: 200 },
        );
      }
      if (url.includes("/time_series")) {
        return new Response(
          JSON.stringify({
            meta: {
              symbol: "SAP",
              interval: "1day",
              currency: "EUR",
              exchange: "XETR",
              exchange_timezone: "Europe/Berlin",
              type: "Common Stock",
            },
            values: [
              { datetime: "2026-12-22", open: "240", high: "245", low: "239", close: "244", volume: "120000" },
              { datetime: "2026-12-21", open: "236", high: "241", low: "235", close: "240", volume: "110000" },
            ],
            status: "ok",
          }),
          { status: 200 },
        );
      }
      if (url.includes("/quote")) {
        const syms = (new URL(url).searchParams.get("symbol") ?? "").split(",");
        if (syms.length === 1) {
          return new Response(
            JSON.stringify({ symbol: syms[0], close: "244.5", previous_close: "240", high: "245", low: "239", timestamp: 1_766_400_000 }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify(
            Object.fromEntries(
              syms.map((s) => [s, { symbol: s, close: "100", previous_close: "98", high: "101", low: "97", timestamp: 1_766_400_000 }]),
            ),
          ),
          { status: 200 },
        );
      }
      if (url.includes("/symbol_search")) {
        return new Response(
          JSON.stringify({
            data: [
              { symbol: "SAP", instrument_name: "SAP SE", exchange: "XETR", mic_code: "XETR", instrument_type: "Common Stock" },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;

    const usage = await twelveDataValidateKey("td_test_key_12345678", fetcher);
    expect(usage).toEqual({ ok: true, currentUsage: 12, planLimit: 800, planCategory: "Basic" });

    const chart = await twelveDataChart(
      { ticker: "SAP.DE", interval: "1d", period1: 1_760_000_000, period2: 1_767_000_000 },
      "td_test_key_12345678",
      fetcher,
    );
    expect(chart.bars).toHaveLength(2);
    expect(chart.bars[0].close).toBe(240);
    expect(chart.bars[1].close).toBe(244);
    expect(chart.meta.currency).toBe("EUR");
    expect(chart.meta.timezone).toBe("Europe/Berlin");

    const quotes = await twelveDataQuotes(["SAP.DE"], "td_test_key_12345678", fetcher);
    expect(quotes["SAP.DE"]?.price).toBe(244.5);

    const hits = await twelveDataSearch("SAP", "td_test_key_12345678", fetcher);
    expect(hits[0]).toMatchObject({ symbol: "SAP.DE", name: "SAP SE", type: "stock" });
  });

  it("retains Alpaca snapshots when the Twelve Data fallback hits a quota", async () => {
    const { yahooSpark } = await import("@/lib/server/yahoo");
    const fetcher = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes("data.alpaca.markets")
        ? Response.json({ NVDA: { latestTrade: { p: 138.45 } } })
        : Response.json({ status: "error", message: "Quota exceeded" }, { status: 429 }),
    );
    const quotes = await yahooSpark(["NVDA", "SPY"], fetcher, {
      alpacaKey: "PK_TEST_123", alpacaSecret: "SK_TEST_456", twelveDataKey: "td_test_key_12345678",
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(quotes.NVDA?.price).toBe(138.45);
  });

  it("fetches real-time US equity quotes from official Alpaca IEX snapshots when Alpaca BYOK is connected", async () => {
    const { yahooSpark } = await import("@/lib/server/yahoo");
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url.startsWith("https://data.alpaca.markets/v2/stocks/snapshots?")).toBe(true);
      expect(url).toContain("feed=iex");
      const headers = init?.headers as Record<string, string>;
      expect(headers["APCA-API-KEY-ID"]).toBe("PK_TEST_123");
      expect(headers["APCA-API-SECRET-KEY"]).toBe("SK_TEST_456");
      return new Response(
        JSON.stringify({
          NVDA: {
            latestTrade: { p: 138.45, t: "2027-01-01T15:30:00Z" },
            dailyBar: { c: 138.4, h: 139.2, l: 136.1 },
            prevDailyBar: { c: 135.0 },
          },
          AAPL: {
            latestQuote: { bp: 229.1, ap: 229.3, t: "2027-01-01T15:30:00Z" },
            prevDailyBar: { c: 228.0 },
          },
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const quotes = await yahooSpark(["NVDA", "AAPL"], fetcher, {
      alpacaKey: "PK_TEST_123",
      alpacaSecret: "SK_TEST_456",
    });
    expect(quotes.NVDA?.price).toBe(138.45);
    expect(quotes.NVDA?.previousClose).toBe(135.0);
    expect(quotes.AAPL?.price).toBeCloseTo(229.2, 4);
  });

  it("validates /api/twelvedata missing key with 401 and rejects cross-origin calls with 403", async () => {
    const noKey = await twelveDataGet(new NextRequest("http://localhost/api/twelvedata?kind=validate"));
    expect(noKey.status).toBe(401);

    const badOrigin = await twelveDataGet(
      new NextRequest("http://localhost/api/twelvedata?kind=validate", {
        headers: { origin: "https://evil.example", "x-twelvedata-api-key": "td_test_key_12345678" },
      }),
    );
    expect(badOrigin.status).toBe(403);
  });
});

describe("BYOK opt-in persistence & guided MarketConnections modal", () => {
  beforeEach(() => {
    localStorage.clear();
    useTwelveDataStore.getState().disconnect();
    useAlpacaStore.getState().disconnect();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    useTwelveDataStore.getState().disconnect();
    useAlpacaStore.getState().disconnect();
  });

  it("stores Twelve Data key locally ONLY when opt-in remember=true and wipes it immediately on disconnect", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: true, currentUsage: 5, planLimit: 800, planCategory: "Basic" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    // Connect WITHOUT remember -> nothing written to localStorage
    const okNoRemember = await useTwelveDataStore.getState().connect("td_session_only_1234", false);
    expect(okNoRemember).toBe(true);
    expect(hasTwelveDataKey()).toBe(true);
    expect(twelveDataApiKey()).toBe("td_session_only_1234");
    expect(localStorage.getItem(TWELVEDATA_STORAGE_KEY)).toBeNull();

    // Connect WITH remember -> persisted to localStorage and hydrated cleanly
    const okRemember = await useTwelveDataStore.getState().connect("td_remembered_key_99", true);
    expect(okRemember).toBe(true);
    expect(localStorage.getItem(TWELVEDATA_STORAGE_KEY)).toContain("td_remembered_key_99");

    // Disconnect wipes both memory and localStorage
    useTwelveDataStore.getState().disconnect();
    expect(hasTwelveDataKey()).toBe(false);
    expect(localStorage.getItem(TWELVEDATA_STORAGE_KEY)).toBeNull();
  });

  it("renders foolproof 2-tab BYOK setup wizard with direct Alpaca & Twelve Data signup links", async () => {
    useAlpacaStore.getState().openModal("alpaca");
    const view = render(<MarketConnections />);

    const guide = view.getByText("Wo finde ich meinen Alpaca API-Key?");
    expect(guide.closest("details")?.open).toBe(false);
    fireEvent.click(guide);
    expect(guide.closest("details")?.open).toBe(true);
    expect(view.getByRole("link", { name: /Kostenlos bei Alpaca registrieren/i }).getAttribute("href")).toBe(
      "https://app.alpaca.markets/signup",
    );
    expect(view.getByRole("link", { name: /Alpaca Paper-Dashboard & API Keys öffnen/i }).getAttribute("href")).toBe(
      "https://app.alpaca.markets/paper/dashboard/overview",
    );
    expect(hasAlpacaCredentials()).toBe(false);
    expect(localStorage.getItem(ALPACA_STORAGE_KEY)).toBeNull();

    // Switch to Twelve Data tab -> direct Twelve Data signup & API key links appear
    fireEvent.click(view.getByRole("tab", { name: /Twelve Data/i }));
    fireEvent.click(view.getByText("Wo finde ich meinen Twelve Data API-Key?"));
    await waitFor(() => {
      expect(view.getByRole("link", { name: /Kostenlos bei Twelve Data registrieren/i }).getAttribute("href")).toBe(
        "https://twelvedata.com/register",
      );
      expect(view.getByRole("link", { name: /Twelve-Data API-Key direkt öffnen/i }).getAttribute("href")).toBe(
        "https://twelvedata.com/account/api-keys",
      );
    });
  });
});
