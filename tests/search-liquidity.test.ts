import { expect, it, vi } from "vitest";
import { searchMarketSnapshots } from "@/lib/market/searchMarketSnapshots";
import { resolvePreferredWatchlistSymbol } from "@/lib/watchlistPresets";
import { binanceEquity } from "@/lib/market/binanceEquities";

it("publishes Binance turnover before a slow Kraken response and reuses the shared request", async () => {
  let release!: (value: Response) => void;
  const slow = new Promise<Response>(resolve => { release = resolve; });
  const fetchQuotes = vi.fn(async (url: string) => url.includes("kraken") ? slow :
    Response.json([{ symbol: "GOOGLBUSDT", quoteVolume: "1000000", lastPrice: "269" }]));
  vi.stubGlobal("fetch", fetchQuotes);
  try {
    const partial = vi.fn();
    const result = searchMarketSnapshots(partial);
    const second = searchMarketSnapshots();
    await vi.waitFor(() => expect(partial).toHaveBeenCalledOnce());
    expect(partial.mock.calls[0][0].binance.get("GOOGLBUSDT").turnover).toEqual(1000000);
    release(Response.json({ error: [], result: { "ETH/USD": { c: ["123"], v: ["0", "50"], p: ["0", "120"] } } }));
    expect((await result).kraken.get("ETH/USD")?.turnover).toEqual(6000);
    expect(await second).toEqual(await result);
    expect(fetchQuotes).toHaveBeenCalledTimes(2);
  } finally { vi.unstubAllGlobals(); }
});

it("resolves only catalogued Binance equity tokens and preserves unrelated crypto", () => {
  const hyperliquid = [{ symbol: "HL:xyz:GOOGL", coin: "xyz:GOOGL", dex: "xyz", dexName: "XYZ", name: "GOOGL", volume: 900 }];
  const binance = [{ symbol: "GOOGLBUSDT", name: "GOOGLB", base: "GOOGLB" }];
  expect(resolvePreferredWatchlistSymbol("YF:GOOGL", { binance, hyperliquid })).toBe("GOOGLBUSDT");
  expect(resolvePreferredWatchlistSymbol("YF:GOOGL", { hyperliquid })).toBe("HL:xyz:GOOGL");
  expect(binanceEquity("SHIB")).toBeUndefined();
  expect(binanceEquity("BNB")).toBeUndefined();
  expect(binanceEquity("GOOGLB")?.aliases).not.toContain("GOOG");
});
