import { KNOWN_EQUITY_TICKERS } from "@/lib/assetIcon";
import { expandSearchAliases } from "@/lib/market/symbolAliases";
import { normalizeInterval, parseInterval } from "@/lib/market/intervals";
import { providerOf, tickerOf } from "@/lib/symbolId";
import type { Timeframe } from "@/types/trading";

const RESERVED_SEGMENTS = new Set([
  "api",
  "challenge",
  "terminal",
  "konto",
  "login",
  "logout",
  "risikohinweis",
  "impressum",
  "datenschutz",
  "manifest.webmanifest",
  "sw.js",
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
  "icon.svg",
  "icons",
  "screenshots",
  "workers",
  "_next",
  "health",
  "admin",
  "wp-admin",
  "wp-login.php",
]);

const DISALLOWED_FILE_EXT =
  /\.(?:js|mjs|cjs|css|map|json|xml|txt|html|htm|php|asp|aspx|jsp|ico|png|jpg|jpeg|gif|svg|webp|avif|woff|woff2|ttf|eot|wasm|webmanifest)$/i;

const CRYPTO_QUOTE_SUFFIX = /^[A-Z0-9]{2,14}(?:USDT|USDC|FDUSD|BUSD)$/;

const MAJOR_CRYPTO_SHORTHAND = new Set([
  "BTC", "ETH", "SOL", "BNB", "XRP", "DOGE", "ADA", "AVAX", "LINK", "DOT",
  "UNI", "AAVE", "NEAR", "LTC", "ATOM", "SHIB", "SUI", "HYPE", "PEPE", "ARB",
  "OP", "TON", "TRX", "XLM", "HBAR", "BCH", "XMR", "APT", "SEI", "TIA", "INJ",
]);

const REGIONAL_EXCHANGE_SUFFIX = /^[A-Z0-9-]{1,10}\.(?:DE|L|PA|AS|SW|TO|V|HK|T|KS|KQ|AX|MI|MC|ST|CO|HE|OL|VI|BR|F|MU|DU|SG|BE|HM)$/i;

const XETRA_PRIMARY_TICKERS = new Set([
  "RHM", "SIE", "ALV", "BMW", "VOW3", "MBG", "DTE", "ADS", "DBK", "IFX", "BAS", "MUV2", "EUNL",
]);

/**
 * Resolve a clean URL path segment (e.g. "SPY", "nvda", "SAP.DE", "BTCUSDT", "HL:xyz:NVDA", "YF:SPY")
 * into an internal AffenTerminal symbol ID, or return null if the path is not a valid symbol bookmark
 * (so Next.js serves a proper 404).
 */
export function resolveUrlSymbol(rawSegment: string | undefined | null): string | null {
  if (!rawSegment) return null;
  let decoded = rawSegment;
  try {
    decoded = decodeURIComponent(rawSegment);
  } catch {
    return null;
  }
  const trimmed = decoded.trim();
  if (!trimmed || trimmed.length > 32 || /[\s/\\?#<>'"`]/.test(trimmed)) return null;

  const lower = trimmed.toLowerCase();
  if (RESERVED_SEGMENTS.has(lower) || DISALLOWED_FILE_EXT.test(lower)) return null;

  const upper = trimmed.toUpperCase();

  // 1. Explicit provider-prefixed symbols (YF:SPY, HL:xyz:NVDA, IEX:NVDA, SIP:SPY, BYBIT:LINEAR:BTCUSDT, KRK:BTC-USD)
  if (/^YF:[A-Z0-9^.=_-]{1,20}$/.test(upper)) {
    return upper;
  }
  if (/^IEX:[A-Z]{1,5}(?:\.[A-Z])?$/.test(upper) || /^SIP:[A-Z]{1,5}(?:\.[A-Z])?$/.test(upper)) {
    return upper;
  }
  if (/^HL:(?:[a-z0-9_-]{1,12}:)?[A-Za-z0-9._-]{1,16}$/i.test(trimmed)) {
    const rest = trimmed.slice(3);
    const colon = rest.indexOf(":");
    if (colon >= 0) {
      return `HL:${rest.slice(0, colon).toLowerCase()}:${rest.slice(colon + 1).toUpperCase()}`;
    }
    return `HL:${rest.toUpperCase()}`;
  }
  if (/^BYBIT:(?:(?:LINEAR|SPOT):)?[A-Z0-9]{4,18}$/.test(upper)) {
    const rest = upper.slice(6);
    return rest.includes(":") ? `BYBIT:${rest}` : `BYBIT:LINEAR:${rest}`;
  }
  if (/^(?:KRK|KRAKEN):[A-Z0-9]{2,8}[-/][A-Z]{3,4}$/.test(upper)) {
    const pair = upper.replace(/^(?:KRK|KRAKEN):/, "").replace("-", "/");
    return `KRK:${pair}`;
  }
  if (/^BINANCE:[A-Z0-9]{4,18}$/.test(upper)) {
    return upper.slice(8);
  }

  // 2. Direct Binance spot & tokenized stock pairs (e.g. BTCUSDT, NVDABUSDT, TSLABUSDT)
  if (CRYPTO_QUOTE_SUFFIX.test(upper)) {
    return upper;
  }

  // 3. Yahoo indices, futures, forex & -USD crypto (e.g. ^GSPC, ^GDAXI, GC=F, EURUSD=X, BTC-USD)
  if (/^\^[A-Z0-9.-]{1,10}$/.test(upper) || /^[A-Z0-9]{1,8}=[FX]$/.test(upper) || /^[A-Z0-9]{2,8}-USD$/.test(upper)) {
    return `YF:${upper}`;
  }

  // 4. Regional exchange stocks (e.g. SAP.DE, NVD.DE, RHM.DE, NVDA.TO, ASML.AS)
  if (REGIONAL_EXCHANGE_SUFFIX.test(upper)) {
    return `YF:${upper}`;
  }

  // 5. US share classes (BRK.B / BRK-B / BF.B)
  if (/^(?:BRK|BF)[.-][AB]$/.test(upper)) {
    return `YF:${upper.replace(".", "-")}`;
  }

  // 6. Major crypto shorthands (e.g. /BTC -> BTCUSDT, /ETH -> ETHUSDT, /SOL -> SOLUSDT)
  if (MAJOR_CRYPTO_SHORTHAND.has(upper)) {
    return `${upper}USDT`;
  }

  // 7. Known equity/ETF ticker or clean 1–5 letter US ticker (e.g. /SPY, /QQQ, /NVDA, /AAPL, /TSLA, /PLTR)
  if (KNOWN_EQUITY_TICKERS.has(upper) || /^[A-Z]{1,5}$/.test(upper)) {
    return `YF:${upper.replace(".", "-")}`;
  }

  // 8. Exact company name / ISIN / WKN bookmark (e.g. /nvidia -> YF:NVDA, /US67066G1040 -> YF:NVDA, /703000 -> YF:RHM.DE)
  if (/^[A-Za-z0-9]{4,14}$/.test(trimmed)) {
    const expanded = expandSearchAliases(trimmed);
    const primary = expanded.canonicalTickers[0];
    if (primary && (KNOWN_EQUITY_TICKERS.has(primary) || REGIONAL_EXCHANGE_SUFFIX.test(primary) || XETRA_PRIMARY_TICKERS.has(primary))) {
      if (REGIONAL_EXCHANGE_SUFFIX.test(primary)) return `YF:${primary}`;
      if (XETRA_PRIMARY_TICKERS.has(primary)) return `YF:${primary}.DE`;
      return `YF:${primary.replace(".", "-")}`;
    }
  }

  return null;
}

/** Resolve an optional `?tf=` / `?interval=` query string into a valid chart Timeframe. */
export function resolveUrlTimeframe(raw: string | string[] | undefined): Timeframe | undefined {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val) return undefined;
  const trimmed = val.trim();
  if (!trimmed || !parseInterval(trimmed)) return undefined;
  return normalizeInterval(trimmed) as Timeframe;
}

/** Convert an internal AffenTerminal symbol into its cleanest shareable/bookmarkable URL path (e.g. "YF:SPY" -> "/SPY"). */
export function symbolToBookmarkPath(symbol: string): string {
  const provider = providerOf(symbol);
  if (provider === "yahoo") {
    const raw = tickerOf(symbol);
    // Use bare clean URL like /SPY, /NVDA, /SAP.DE when round-tripping maps back cleanly
    if (resolveUrlSymbol(raw) === symbol) {
      return `/${encodeURIComponent(raw)}`;
    }
    return `/${encodeURIComponent(symbol)}`;
  }
  if (provider === "kraken") {
    return `/${encodeURIComponent(symbol.replace("/", "-"))}`;
  }
  return `/${encodeURIComponent(symbol)}`;
}

/** Fast pathname check for proxy.ts workspace navigation handling (single-segment symbol routes like "/SPY"). */
export function isValidSymbolRoutePath(pathname: string): boolean {
  if (!pathname.startsWith("/") || pathname === "/") return false;
  const segment = pathname.slice(1);
  if (segment.includes("/")) return false;
  return resolveUrlSymbol(segment) !== null;
}
