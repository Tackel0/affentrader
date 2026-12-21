import { describe, expect, it } from "vitest";
import {
  isValidSymbolRoutePath,
  resolveUrlSymbol,
  resolveUrlTimeframe,
  symbolToBookmarkPath,
} from "@/lib/market/symbolRoute";
import {
  CANDLE_LIMIT_PRESETS,
  clampCandleLimit,
  configuredCandleDepth,
  DEFAULT_CANDLE_LIMIT,
  PHONE_DEFAULT_CANDLE_LIMIT,
  useWorkspaceStore,
} from "@/stores/useWorkspaceStore";
import { GERMAN_ZONE, TIMEZONES, isValidZone, offsetLabel } from "@/lib/timezones";
import { useChartStore } from "@/stores/useChartStore";

describe("Colleague feedback: direct bookmark URLs, candle limit setting, German timezone", () => {
  it("resolves direct bookmarkable URL symbols across US stocks, DACH stocks, crypto, tokenized stocks & providers", () => {
    // Direct US stocks & ETFs
    expect(resolveUrlSymbol("SPY")).toBe("YF:SPY");
    expect(resolveUrlSymbol("spy")).toBe("YF:SPY");
    expect(resolveUrlSymbol("NVDA")).toBe("YF:NVDA");
    expect(resolveUrlSymbol("BRK.B")).toBe("YF:BRK-B");
    expect(resolveUrlSymbol("BRK-B")).toBe("YF:BRK-B");

    // German / regional stocks & company/ISIN/WKN bookmarks
    expect(resolveUrlSymbol("SAP.DE")).toBe("YF:SAP.DE");
    expect(resolveUrlSymbol("NVD.DE")).toBe("YF:NVD.DE");
    expect(resolveUrlSymbol("RHM.DE")).toBe("YF:RHM.DE");
    expect(resolveUrlSymbol("rheinmetall")).toBe("YF:RHM.DE");
    expect(resolveUrlSymbol("703000")).toBe("YF:RHM.DE");
    expect(resolveUrlSymbol("nvidia")).toBe("YF:NVDA");
    expect(resolveUrlSymbol("US67066G1040")).toBe("YF:NVDA");

    // Crypto pairs, shorthands & Binance *B tokenized stocks
    expect(resolveUrlSymbol("BTC")).toBe("BTCUSDT");
    expect(resolveUrlSymbol("eth")).toBe("ETHUSDT");
    expect(resolveUrlSymbol("BTCUSDT")).toBe("BTCUSDT");
    expect(resolveUrlSymbol("NVDABUSDT")).toBe("NVDABUSDT");

    // Explicit provider-prefixed bookmarks
    expect(resolveUrlSymbol("YF:SPY")).toBe("YF:SPY");
    expect(resolveUrlSymbol("YF%3ASPY")).toBe("YF:SPY");
    expect(resolveUrlSymbol("HL:xyz:NVDA")).toBe("HL:xyz:NVDA");
    expect(resolveUrlSymbol("HL:BTC")).toBe("HL:BTC");
    expect(resolveUrlSymbol("IEX:NVDA")).toBe("IEX:NVDA");
    expect(resolveUrlSymbol("BYBIT:LINEAR:BTCUSDT")).toBe("BYBIT:LINEAR:BTCUSDT");
    expect(resolveUrlSymbol("KRK:BTC-USD")).toBe("KRK:BTC/USD");

    // Optional timeframe query param
    expect(resolveUrlTimeframe("15m")).toBe("15m");
    expect(resolveUrlTimeframe("1D")).toBe("1D");
    expect(resolveUrlTimeframe("not-a-tf")).toBeUndefined();
  });

  it("rejects reserved paths, static assets, and invalid nonsense routes so 404 still works properly", () => {
    for (const invalid of [
      "api",
      "terminal",
      "konto",
      "login",
      "favicon.ico",
      "robots.txt",
      "sitemap.xml",
      "sw.js",
      "app.js",
      "style.css",
      "wp-admin",
      "wp-login.php",
      "some-random-broken-page",
      "definitelynotaticker123",
      "../etc/passwd",
      "",
    ]) {
      expect(resolveUrlSymbol(invalid), invalid).toBeNull();
    }
    expect(isValidSymbolRoutePath("/SPY")).toBe(true);
    expect(isValidSymbolRoutePath("/SAP.DE")).toBe(true);
    expect(isValidSymbolRoutePath("/terminal")).toBe(false);
    expect(isValidSymbolRoutePath("/foo/bar")).toBe(false);
    expect(isValidSymbolRoutePath("/favicon.ico")).toBe(false);
  });

  it("formats clean round-trip bookmark paths for sharing & browser bookmarks", () => {
    expect(symbolToBookmarkPath("YF:SPY")).toBe("/SPY");
    expect(symbolToBookmarkPath("YF:SAP.DE")).toBe("/SAP.DE");
    expect(symbolToBookmarkPath("BTCUSDT")).toBe("/BTCUSDT");
    expect(symbolToBookmarkPath("NVDABUSDT")).toBe("/NVDABUSDT");
    expect(symbolToBookmarkPath("KRK:BTC/USD")).toBe("/KRK%3ABTC-USD");
    expect(resolveUrlSymbol(symbolToBookmarkPath("YF:SPY").slice(1))).toBe("YF:SPY");
    expect(resolveUrlSymbol(symbolToBookmarkPath("KRK:BTC/USD").slice(1))).toBe("KRK:BTC/USD");
  });

  it("raises default candle limit to 1500 and lets users configure up to 20,000 bars", () => {
    expect(DEFAULT_CANDLE_LIMIT).toBe(1500);
    expect(CANDLE_LIMIT_PRESETS).toContain(1500);
    expect(CANDLE_LIMIT_PRESETS).toContain(20000);
    expect(clampCandleLimit(50)).toBe(300);
    expect(clampCandleLimit(999999)).toBe(20000);

    useWorkspaceStore.setState({ candleLimit: DEFAULT_CANDLE_LIMIT, candleLimitCustom: false });
    expect(configuredCandleDepth(false)).toBe(1500);
    expect(configuredCandleDepth(true)).toBe(PHONE_DEFAULT_CANDLE_LIMIT);

    useWorkspaceStore.getState().setCandleLimit(5000);
    expect(configuredCandleDepth(false)).toBe(5000);
    expect(configuredCandleDepth(true)).toBe(5000);
  });

  it("defaults to German timezone (Europe/Berlin) and highlights Berlin clearly", () => {
    expect(GERMAN_ZONE).toBe("Europe/Berlin");
    expect(isValidZone(GERMAN_ZONE)).toBe(true);
    expect(TIMEZONES.find((z) => z.id === "Europe/Berlin")?.label).toContain("Deutschland");
    expect(offsetLabel(GERMAN_ZONE, new Date("2026-01-15T12:00:00Z"))).toBe("UTC+1");
    expect(offsetLabel(GERMAN_ZONE, new Date("2026-07-15T12:00:00Z"))).toBe("UTC+2");
    expect(useChartStore.getInitialState().timezone).toBe("Europe/Berlin");
  });
});
