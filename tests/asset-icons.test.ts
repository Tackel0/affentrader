import { afterEach, describe, expect, it, vi } from "vitest";
import { assetIconUrl, resolveAssetIconKey } from "@/lib/assetIcon";
import { clearAssetIconCache, resolveAssetIcon, sanitizeAndNormalizeSvg } from "@/lib/server/assetIcon";
import { GET } from "@/app/api/asset-icon/route";

describe("Asset icon resolution & security", () => {
  afterEach(() => {
    clearAssetIconCache();
  });

  it("canonicalizes symbols across Binance, Hyperliquid, Bybit, Kraken, Yahoo, and Alpaca into shared cache keys", () => {
    expect(resolveAssetIconKey("BTCUSDT").key).toBe("crypto:BTC");
    expect(resolveAssetIconKey("HL:BTC").key).toBe("crypto:BTC");
    expect(resolveAssetIconKey("BYBIT:linear:BTCUSDT").key).toBe("crypto:BTC");
    expect(resolveAssetIconKey("KRAKEN:XBTUSD").key).toBe("crypto:BTC");
    expect(assetIconUrl("BTCUSDT")).toBe(assetIconUrl("HL:BTC"));

    expect(resolveAssetIconKey("YF:NVDA").key).toBe("equity:NVDA");
    expect(resolveAssetIconKey("IEX:NVDA").key).toBe("equity:NVDA");
    expect(resolveAssetIconKey("HL:xyz:NVDA").key).toBe("equity:NVDA");
    expect(resolveAssetIconKey("BYBIT:linear:NVDAUSDT").key).toBe("equity:NVDA");
    expect(resolveAssetIconKey("YF:BRK-B").key).toBe("equity:BRK.B");
    expect(resolveAssetIconKey("YF:SAP.DE")).toMatchObject({ key: "equity:SAP.DE", code: "SAP", suffix: ".DE" });

    expect(resolveAssetIconKey("YF:GC=F").key).toBe("commodity:GOLD");
    expect(resolveAssetIconKey("HL:xyz:GOLD").key).toBe("commodity:GOLD");
    expect(resolveAssetIconKey("PAXGUSDT").key).toBe("commodity:GOLD");
    expect(resolveAssetIconKey("YF:CL=F").key).toBe("commodity:OIL");
    expect(resolveAssetIconKey("YF:^GSPC").key).toBe("index:SPX");
    expect(resolveAssetIconKey("HL:xyz:SP500").key).toBe("index:SPX");
    expect(resolveAssetIconKey("HL:flx:USA100").key).toBe("index:NDX");
    expect(resolveAssetIconKey("YF:EURUSD=X").key).toBe("forex:EURUSD");
  });

  it("resolves Binance *B, Bybit/Kraken *X, and Ondo *ON tokenized stocks to authentic equity icon keys without breaking native crypto coins", () => {
    // Binance tokenized stocks (*B suffix)
    expect(resolveAssetIconKey("NVDABUSDT").key).toBe("equity:NVDA");
    expect(resolveAssetIconKey("TSLABUSDT").key).toBe("equity:TSLA");
    expect(resolveAssetIconKey("AAPLBUSDT").key).toBe("equity:AAPL");
    expect(resolveAssetIconKey("SPYBUSDT").key).toBe("equity:SPY");
    expect(resolveAssetIconKey("QQQBUSDT").key).toBe("equity:QQQ");
    expect(resolveAssetIconKey("MSTRBUSDT").key).toBe("equity:MSTR");
    expect(resolveAssetIconKey("BRKBBUSDT").key).toBe("equity:BRK.B");
    expect(resolveAssetIconKey("TENCENTBUSDT").key).toBe("equity:TENCENT");
    expect(resolveAssetIconKey("STXBUSDT").key).toBe("equity:STX");
    expect(assetIconUrl("NVDABUSDT")).toBe(assetIconUrl("YF:NVDA"));

    // Bybit / Kraken *X, Yahoo *-USD xStocks, and Ondo *ON tokenized stocks
    expect(resolveAssetIconKey("BYBIT:SPOT:NVDAXUSDT").key).toBe("equity:NVDA");
    expect(resolveAssetIconKey("KRK:NVDAX/USD").key).toBe("equity:NVDA");
    expect(resolveAssetIconKey("YF:NVDAX-USD").key).toBe("equity:NVDA");
    expect(resolveAssetIconKey("YF:BTC-USD").key).toBe("crypto:BTC");
    expect(resolveAssetIconKey("NVDAONUSDT").key).toBe("equity:NVDA");

    // Genuine crypto tokens ending in B/X/ON & Hyperliquid builder-DEX crypto coins stay crypto
    expect(resolveAssetIconKey("BNBUSDT").key).toBe("crypto:BNB");
    expect(resolveAssetIconKey("SHIBUSDT").key).toBe("crypto:SHIB");
    expect(resolveAssetIconKey("ARBUSDT").key).toBe("crypto:ARB");
    expect(resolveAssetIconKey("STXUSDT").key).toBe("crypto:STX");
    expect(resolveAssetIconKey("AVAXUSDT").key).toBe("crypto:AVAX");
    expect(resolveAssetIconKey("TONUSDT").key).toBe("crypto:TON");
    expect(resolveAssetIconKey("HL:cash:BTC").key).toBe("crypto:BTC");
    expect(resolveAssetIconKey("HL:hyna:ETH").key).toBe("crypto:ETH");
  });

  it("injects viewBox into TradingView SVGs and blocks unsafe active SVG content", () => {
    const tvSvg = `<!-- by TradingView --><svg width="56" height="56" xmlns="http://www.w3.org/2000/svg"><rect width="56" height="56" fill="#000"/></svg>`;
    const normalized = sanitizeAndNormalizeSvg(tvSvg);
    expect(normalized).toContain('viewBox="0 0 56 56"');
    expect(normalized).not.toContain("<!--");

    expect(sanitizeAndNormalizeSvg('<svg><script>alert(1)</script></svg>')).toBeNull();
    expect(sanitizeAndNormalizeSvg('<svg onload="alert(1)"></svg>')).toBeNull();
    expect(sanitizeAndNormalizeSvg('<svg><a href="javascript:alert(1)"></a></svg>')).toBeNull();
    expect(sanitizeAndNormalizeSvg('<svg><foreignObject><div>x</div></foreignObject></svg>')).toBeNull();
    expect(sanitizeAndNormalizeSvg('<svg><image href="https://evil.example/x.png"/></svg>')).toBeNull();
  });

  it("fetches, normalizes, and caches open-source equity & crypto logos and serves built-in vector art & monogram fallbacks", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url).not.toContain("tradingview.com");
      if (url.includes("nvstly/icons@main/ticker_icons/NVDA.png")) {
        return new Response(Uint8Array.from([137, 80, 78, 71]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      if (url.includes("simple-icons@14/icons/bmw.svg")) {
        return new Response(
          `<svg role="img" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><title>BMW</title><path d="M12 0a12 12 0 1 0 0 24 12 12 0 0 0 0-24z"/></svg>`,
          { status: 200, headers: { "Content-Type": "image/svg+xml" } },
        );
      }
      if (url.includes("coincap.io/assets/icons/btc@2x.png")) {
        return new Response(Uint8Array.from([137, 80, 78, 71]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      return new Response("Not Found", { status: 404 });
    });
    const fetcher = mockFetch as unknown as typeof fetch;

    // MIT nvstly/icons PNG resolves and caches across equity:NVDA and tokenized NVDABUSDT
    const nvda1 = await resolveAssetIcon("equity:NVDA", fetcher);
    expect(nvda1?.authentic).toBe(true);
    expect(nvda1?.contentType).toBe("image/png");
    const nvda2 = await resolveAssetIcon("NVDABUSDT", fetcher);
    expect(nvda2?.authentic).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // CC0 simple-icons SVG fallback wraps EU/DAX brands into a 56x56 vector badge
    const bmw = await resolveAssetIcon("YF:BMW.DE", fetcher);
    expect(bmw?.authentic).toBe(true);
    expect(bmw?.contentType).toContain("image/svg+xml");
    expect(bmw?.body.toString("utf8")).toContain('viewBox="0 0 56 56"');
    expect(bmw?.body.toString("utf8")).toContain("<path");

    // Built-in ETF vector badge resolves locally with 0 extra fetches
    const callsBeforeSpy = mockFetch.mock.calls.length;
    const spy = await resolveAssetIcon("YF:SPY", fetcher);
    expect(spy?.authentic).toBe(true);
    expect(spy?.body.toString("utf8")).toContain("SPY");
    expect(mockFetch).toHaveBeenCalledTimes(callsBeforeSpy);

    // Open CoinCap PNG icon resolves and caches for crypto
    const callsBeforeBtc = mockFetch.mock.calls.length;
    const btc1 = await resolveAssetIcon("BTCUSDT", fetcher);
    expect(btc1?.authentic).toBe(true);
    expect(btc1?.contentType).toBe("image/png");
    const btc2 = await resolveAssetIcon("crypto:BTC", fetcher);
    expect(btc2?.authentic).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(callsBeforeBtc + 1);

    const fx = await resolveAssetIcon("forex:EURUSD", fetcher);
    expect(fx?.authentic).toBe(true);
    expect(fx?.body.toString("utf8")).toContain("EUR");
    expect(fx?.body.toString("utf8")).toContain("USD");

    const corn = await resolveAssetIcon("commodity:CORN", fetcher);
    expect(corn?.authentic).toBe(true);
    expect(corn?.contentType).toContain("image/svg+xml");

    const fallback = await resolveAssetIcon("crypto:UNKNOWNTOKEN", fetcher);
    expect(fallback?.authentic).toBe(false);
    expect(fallback?.body.toString("utf8")).toContain("<svg");

    expect(await resolveAssetIcon("../../../etc/passwd", fetcher)).toBeNull();
  });

  it("serves /api/asset-icon with sandbox CSP and rejects invalid inputs with 400", async () => {
    const bad = await GET(new Request("https://affentrader.local/api/asset-icon?k=bad%20input!"));
    expect(bad.status).toBe(400);

    const ok = await GET(new Request("https://affentrader.local/api/asset-icon?k=forex:EURUSD"));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toContain("image/svg+xml");
    expect(ok.headers.get("content-security-policy")).toContain("sandbox");
    expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
    expect(ok.headers.get("cache-control")).toContain("max-age=604800");
  });
});
