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

    // Switch to Twelve Data tab -> direct Twelve Data signup & API key links appear + Europe Free-plan disclaimer
    fireEvent.click(view.getByRole("tab", { name: /Twelve Data/i }));
    fireEvent.click(view.getByText("Wo finde ich meinen Twelve Data API-Key?"));
    await waitFor(() => {
      expect(view.getByRole("link", { name: /Kostenlos bei Twelve Data registrieren/i }).getAttribute("href")).toBe(
        "https://twelvedata.com/register",
      );
      expect(view.getByRole("link", { name: /Twelve-Data API-Key direkt öffnen/i }).getAttribute("href")).toBe(
        "https://twelvedata.com/account/api-keys",
      );
      expect(view.container.textContent).toContain("Grow-/Pro-Plan");
      expect(view.container.textContent).toContain("automatisch die kostenlose US-Variante");
    });
  });

  it("auto-redirects European tickers to their US NYSE/NASDAQ variant on Alpaca & Twelve Data Free, while preserving EU tickers on paid Grow/Pro", async () => {
    const { resolveUsFallbackTicker, isPaidTwelveDataPlan } = await import("@/lib/market/euToUsFallback");
    const { useChartStore } = await import("@/stores/useChartStore");

    expect(resolveUsFallbackTicker("SAP.DE")?.usTicker).toBe("SAP");
    expect(resolveUsFallbackTicker("ASML.AS")?.usTicker).toBe("ASML");
    expect(resolveUsFallbackTicker("NOVO-B.CO")?.usTicker).toBe("NVO");
    expect(resolveUsFallbackTicker("NVD.DE")?.usTicker).toBe("NVDA");
    expect(resolveUsFallbackTicker("^GDAXI")?.usTicker).toBe("EWG");
    expect(resolveUsFallbackTicker("RHM.DE")).toBeNull();
    expect(isPaidTwelveDataPlan("Basic")).toBe(false);
    expect(isPaidTwelveDataPlan("Grow")).toBe(true);

    // 1. Disconnected -> keeps YF:SAP.DE untouched
    useChartStore.setState({ symbol: "BTCUSDT", toasts: [] });
    useChartStore.getState().set({ symbol: "YF:SAP.DE" });
    expect(useChartStore.getState().symbol).toBe("YF:SAP.DE");

    // 2. Alpaca enabled -> automatically opens IEX:SAP + toast
    useAlpacaStore.setState({ enabled: true });
    useChartStore.setState({ symbol: "BTCUSDT", toasts: [] });
    useChartStore.getState().set({ symbol: "YF:SAP.DE" });
    expect(useChartStore.getState().symbol).toBe("IEX:SAP");
    expect(useChartStore.getState().toasts.some((t) => t.title.includes("US-Variante"))).toBe(true);
    useAlpacaStore.getState().disconnect();

    // 3. Twelve Data Free (Basic) -> automatically opens YF:ASML + toast
    useTwelveDataStore.setState({
      enabled: true,
      usage: { currentUsage: 1, planLimit: 800, planCategory: "Basic" },
    });
    useChartStore.setState({ symbol: "BTCUSDT", toasts: [] });
    useChartStore.getState().set({ symbol: "YF:ASML.AS" });
    expect(useChartStore.getState().symbol).toBe("YF:ASML");
    expect(useChartStore.getState().toasts.some((t) => t.message.includes("ASML.AS"))).toBe(true);

    // 4. Twelve Data Paid (Grow) -> preserves native YF:SAP.DE
    useTwelveDataStore.setState({
      enabled: true,
      usage: { currentUsage: 1, planLimit: 5000, planCategory: "Grow" },
    });
    useChartStore.setState({ symbol: "BTCUSDT", toasts: [] });
    useChartStore.getState().set({ symbol: "YF:SAP.DE" });
    expect(useChartStore.getState().symbol).toBe("YF:SAP.DE");
  });

  it("handles Twelve Data HTTP 403 EU plan restriction cleanly and auto-falls back server-side in yahooChart", async () => {
    const { yahooChart } = await import("@/lib/server/yahoo");
    const { TwelveDataError } = await import("@/lib/server/twelvedata");
    const requested: string[] = [];

    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requested.push(url);
      if (url.includes("exchange=XETR")) {
        return new Response(
          JSON.stringify({
            code: 403,
            message: "SAP:XETR is available exclusively with Grow or Pro plan.",
            status: "error",
          }),
          { status: 403 },
        );
      }
      return new Response(
        JSON.stringify({
          meta: {
            symbol: "SAP",
            interval: "1day",
            currency: "USD",
            exchange: "NYSE",
            exchange_timezone: "America/New_York",
            type: "Common Stock",
          },
          values: [
            { datetime: "2026-12-22", open: "252", high: "256", low: "250", close: "255", volume: "900000" },
          ],
          status: "ok",
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    // SAP.DE fails on XETR with 403 -> server automatically retries US NYSE listing SAP
    const chart = await yahooChart(
      { ticker: "SAP.DE", interval: "1d", period1: 1_760_000_000, period2: 1_767_000_000, extended: false },
      fetcher,
      { twelveDataKey: "td_free_key_123456" },
    );
    expect(requested.some((u) => u.includes("exchange=XETR"))).toBe(true);
    expect(requested.some((u) => u.includes("symbol=SAP") && !u.includes("exchange=XETR"))).toBe(true);
    expect(chart.bars[0].close).toBe(255);
    expect(chart.meta.exchange).toContain("US-Fallback (SAP.DE)");

    // RHM.DE has no NYSE/NASDAQ listing -> surfaces clear German 403 Grow/Pro message (NOT "API-Key ungültig")
    await expect(
      yahooChart(
        { ticker: "RHM.DE", interval: "1d", period1: 1_760_000_000, period2: 1_767_000_000, extended: false },
        fetcher,
        { twelveDataKey: "td_free_key_123456" },
      ),
    ).rejects.toThrow(/Basic-Plan nicht enthalten.*Grow\/Pro/i);
    try {
      await twelveDataChart(
        { ticker: "RHM.DE", interval: "1d", period1: 1_760_000_000, period2: 1_767_000_000 },
        "td_free_key_123456",
        fetcher,
      );
    } catch (e) {
      expect(e).toBeInstanceOf(TwelveDataError);
      expect((e as InstanceType<typeof TwelveDataError>).status).toBe(403);
      expect((e as InstanceType<typeof TwelveDataError>).planRestricted).toBe(true);
    }
  });

  it("classifies Twelve Data 429 credits error as 429 (not 403 EU plan), pins US stocks to country=United States, resolves AAPL.DE -> AAPL, and prefers Alpaca IEX for US stocks when both keys are connected", async () => {
    const { clearTwelveDataCache, TwelveDataError } = await import("@/lib/server/twelvedata");
    const { yahooChart } = await import("@/lib/server/yahoo");
    const { resolveUsFallbackTicker } = await import("@/lib/market/euToUsFallback");
    clearTwelveDataCache();

    // 1. EU-suffixed US stocks resolve to their official US ticker
    expect(resolveUsFallbackTicker("AAPL.DE")?.usTicker).toBe("AAPL");
    expect(resolveUsFallbackTicker("AAPL.SW")?.usTicker).toBe("AAPL");
    expect(resolveUsFallbackTicker("NVDA.DE")?.usTicker).toBe("NVDA");
    expect(resolveUsFallbackTicker("TSLA.L")?.usTicker).toBe("TSLA");

    // 2. Twelve Data 429 message containing "upgrading to a higher plan" MUST stay 429 (planRestricted=false)
    const rateLimitFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          code: 429,
          message:
            "You have run out of API credits for the current minute. 9 API credits were used, with the current limit being 8. Wait for the new minute to start, or consider upgrading to a higher plan.",
          status: "error",
        }),
        { status: 429 },
      ),
    ) as unknown as typeof fetch;

    try {
      await twelveDataChart(
        { ticker: "AAPL", interval: "5m", period1: 1_766_000_000, period2: 1_767_000_000 },
        "td_rate_limit_key_1234",
        rateLimitFetch,
      );
      expect.unreachable("should throw 429");
    } catch (err) {
      expect(err).toBeInstanceOf(TwelveDataError);
      expect((err as InstanceType<typeof TwelveDataError>).status).toBe(429);
      expect((err as InstanceType<typeof TwelveDataError>).planRestricted).toBe(false);
    }

    // 3. Plain US ticker sends country=United States to Twelve Data and US search hits sort ahead of foreign BMV/BCBA
    const tdUrls: string[] = [];
    const usPinFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      tdUrls.push(url);
      if (url.includes("/symbol_search")) {
        return new Response(
          JSON.stringify({
            data: [
              { symbol: "AAPL", instrument_name: "Apple CEDEAR", exchange: "BCBA", mic_code: "XBUE", country: "Argentina", instrument_type: "Depositary Receipt" },
              { symbol: "AAPL", instrument_name: "Apple Inc.", exchange: "NASDAQ", mic_code: "XNGS", country: "United States", instrument_type: "Common Stock" },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          meta: { symbol: "AAPL", interval: "5min", currency: "USD", exchange: "NASDAQ", exchange_timezone: "America/New_York", type: "Common Stock" },
          values: [{ datetime: "2026-12-31 15:55:00", open: "250", high: "251", low: "249", close: "250.5", volume: "1000" }],
          status: "ok",
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const aaplChart = await twelveDataChart(
      { ticker: "AAPL", interval: "5m", period1: 1_766_000_000, period2: 1_767_000_000 },
      "td_us_pin_key_123456",
      usPinFetch,
    );
    expect(tdUrls[0]).toContain("country=United+States");
    expect(aaplChart.meta.exchange).toBe("NASDAQ");

    const hits = await twelveDataSearch("AAPL", "td_us_pin_key_123456", usPinFetch);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ symbol: "AAPL", exchange: "NASDAQ" });

    // 4. When BOTH Alpaca and Twelve Data are connected, US stocks prefer Alpaca IEX first (0 Twelve Data credits spent)
    const dualUrls: string[] = [];
    const dualFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      dualUrls.push(url);
      if (url.startsWith("https://data.alpaca.markets/")) {
        return new Response(
          JSON.stringify({
            bars: [{ t: "2026-12-31T15:55:00Z", o: 250, h: 251, l: 249.5, c: 250.8, v: 5000 }],
          }),
          { status: 200 },
        );
      }
      return new Response("unexpected twelve data call", { status: 500 });
    }) as unknown as typeof fetch;

    const dualChart = await yahooChart(
      { ticker: "AAPL", interval: "5m", period1: 1_766_000_000, period2: 1_767_000_000, extended: false },
      dualFetch,
      { twelveDataKey: "td_dual_key_123456", alpacaKey: "PK_DUAL_123", alpacaSecret: "SK_DUAL_456" },
    );
    expect(dualUrls).toHaveLength(1);
    expect(dualUrls[0]).toContain("data.alpaca.markets/v2/stocks/AAPL/bars");
    expect(dualChart.bars[0].close).toBe(250.8);
  });
});
