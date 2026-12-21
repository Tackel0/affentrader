import { beforeEach, describe, expect, it } from "vitest";
import { expandSearchAliases, resolveSearchAliasQuery } from "@/lib/market/symbolAliases";
import { getSymbol } from "@/lib/symbols";
import { createQuickLevelAlert } from "@/lib/alerts/quickLevelAlert";
import { useAlertStore } from "@/stores/useAlertStore";
import { useChartStore } from "@/stores/useChartStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { analyzeChart, higherTimeframeFor } from "@/lib/analysis/aiChartAnalysis";
import { compactVenueLabel, resolveCanonicalAssetForSwitch } from "@/components/SymbolVenueSwitcher";
import type { OHLCV } from "@/types/trading";

function makeTrendBars(direction: "up" | "down", count = 90, startPrice = 100): OHLCV[] {
  const bars: OHLCV[] = [];
  let price = startPrice;
  const step = direction === "up" ? 0.65 : -0.42;
  for (let i = 0; i < count; i++) {
    const open = price;
    const close = Math.max(5, open + step + Math.sin(i * 0.5) * 0.15);
    const high = Math.max(open, close) + 0.4;
    const low = Math.max(1, Math.min(open, close) - 0.35);
    bars.push({
      time: 1_700_000_000 + i * 900,
      open,
      high,
      low,
      close,
      volume: 1000 + (i === count - 1 ? 800 : 0),
    });
    price = close;
  }
  return bars;
}

describe("AffenTrader UX & Quant Upgrades (Search, Venue Switch, 1-Click Alerts, HTF AI, Focus Mode)", () => {
  beforeEach(() => {
    useAlertStore.setState({ alerts: [], logs: [], rules: [], events: [] });
    useChartStore.setState({ symbol: "YF:NVDA", timeframe: "15m", quotes: {}, toasts: [] });
    useWorkspaceStore.setState({ focusMode: false });
  });

  it("resolves ISIN, WKN, and misspelled company names to canonical tickers", () => {
    // ISIN & WKN (US & DACH)
    expect(expandSearchAliases("US67066G1040").canonicalTickers).toContain("NVDA");
    expect(expandSearchAliases("918422").canonicalTickers).toContain("NVDA");
    expect(expandSearchAliases("DE0007030009").canonicalTickers).toContain("RHM");
    expect(expandSearchAliases("703000").canonicalTickers).toContain("RHM");
    expect(expandSearchAliases("A0RPWH").canonicalTickers).toContain("EUNL");

    // Typo tolerance (Damerau-Levenshtein)
    expect(expandSearchAliases("nividia").canonicalTickers).toContain("NVDA");
    expect(expandSearchAliases("palntir").canonicalTickers).toContain("PLTR");
    expect(expandSearchAliases("microsft").canonicalTickers).toContain("MSFT");
    expect(resolveSearchAliasQuery("nividia")).toEqual({ ticker: "NVDA", name: "NVIDIA" });
    expect(resolveSearchAliasQuery("703000")).toEqual({ ticker: "RHM", name: "Rheinmetall" });
  });

  it("exposes clean human-readable names for Binance *B and multi-venue tokenized stocks in getSymbol()", () => {
    expect(getSymbol("NVDABUSDT").name).toBe("NVIDIA · Tokenized");
    expect(getSymbol("TSLABUSDT").name).toBe("Tesla · Tokenized");
    expect(getSymbol("AAPLBUSDT").name).toBe("Apple · Tokenized");
    expect(getSymbol("HL:xyz:NVDA").name).toBe("NVIDIA · Perp");
  });

  it("resolves cross-venue canonical assets and compact venue labels across all exchanges", () => {
    expect(resolveCanonicalAssetForSwitch("NVDABUSDT")).toEqual({ category: "equity", code: "NVDA" });
    expect(resolveCanonicalAssetForSwitch("HL:xyz:NVDA")).toEqual({ category: "equity", code: "NVDA" });
    expect(resolveCanonicalAssetForSwitch("YF:NVDA")).toEqual({ category: "equity", code: "NVDA" });
    expect(resolveCanonicalAssetForSwitch("YF:NVD.DE")).toEqual({ category: "equity", code: "NVDA" });
    expect(resolveCanonicalAssetForSwitch("BTCUSDT")).toEqual({ category: "crypto", code: "BTC" });
    expect(resolveCanonicalAssetForSwitch("HL:BTC")).toEqual({ category: "crypto", code: "BTC" });

    expect(compactVenueLabel("NVDABUSDT")).toBe("Binance · Token");
    expect(compactVenueLabel("BTCUSDT")).toBe("Binance");
    expect(compactVenueLabel("HL:xyz:NVDA")).toBe("HL · XYZ");
    expect(compactVenueLabel("BYBIT:LINEAR:NVDAUSDT")).toBe("Bybit");
  });

  it("creates 1-click quick level alerts with automatic crossing direction and deduplication", () => {
    const above = createQuickLevelAlert({
      symbol: "YF:NVDA",
      price: 150,
      currentPrice: 135,
      label: "Call Wall",
    });
    expect(above.created).toBe(true);
    expect(above.alert?.condition).toBe("crossing_up");

    const below = createQuickLevelAlert({
      symbol: "YF:NVDA",
      price: 120,
      currentPrice: 135,
      label: "Put Wall",
    });
    expect(below.created).toBe(true);
    expect(below.alert?.condition).toBe("crossing_down");

    // Duplicate click on same level should not stack duplicate alerts
    const dup = createQuickLevelAlert({
      symbol: "YF:NVDA",
      price: 150,
      currentPrice: 135,
      label: "Call Wall",
    });
    expect(dup.created).toBe(false);
    expect(dup.duplicate).toBe(true);
    expect(useAlertStore.getState().alerts).toHaveLength(2);
  });

  it("enriches AI Chart Analysis with higher-timeframe (HTF) confluence & counter-trend caution", () => {
    expect(higherTimeframeFor("5m")).toBe("1h");
    expect(higherTimeframeFor("15m")).toBe("4h");
    expect(higherTimeframeFor("1h")).toBe("1D");
    expect(higherTimeframeFor("1D")).toBe("1W");
    expect(higherTimeframeFor("1W")).toBeNull();

    const primaryBull = makeTrendBars("up", 90, 100);
    const htfBull = makeTrendBars("up", 60, 80);
    const htfBear = makeTrendBars("down", 60, 180);

    const base = analyzeChart({ symbol: "YF:NVDA", timeframe: "15m", bars: primaryBull });
    const aligned = analyzeChart({
      symbol: "YF:NVDA",
      timeframe: "15m",
      bars: primaryBull,
      htf: { timeframe: "4h", bars: htfBull },
    });
    const counter = analyzeChart({
      symbol: "YF:NVDA",
      timeframe: "15m",
      bars: primaryBull,
      htf: { timeframe: "4h", bars: htfBear },
    });

    expect(aligned.htfContext?.alignedWithPrimary).toBe(true);
    expect(aligned.htfContext?.bias).toBe("bullish");
    expect(aligned.confidence).toBeGreaterThanOrEqual(base.confidence);

    expect(counter.htfContext?.alignedWithPrimary).toBe(false);
    expect(counter.htfContext?.bias).toBe("bearish");
    expect(counter.confidence).toBeLessThan(aligned.confidence);
    expect(counter.bullets.some((b) => b.includes("HTF 4h"))).toBe(true);
  });

  it("toggles Focus Mode cleanly via useWorkspaceStore", () => {
    expect(useWorkspaceStore.getState().focusMode).toBe(false);
    useWorkspaceStore.getState().toggleFocusMode();
    expect(useWorkspaceStore.getState().focusMode).toBe(true);
    useWorkspaceStore.getState().toggleFocusMode();
    expect(useWorkspaceStore.getState().focusMode).toBe(false);
  });
});
