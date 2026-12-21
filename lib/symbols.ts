import type { MarketSymbol, Timeframe } from "@/types/trading";
import { intervalMs, PRESET_INTERVALS } from "@/lib/market/intervals";
import { bybitMarket, displayTicker, providerOf, symbolInfo, spotQuoteCurrency, tickerOf } from "@/lib/symbolId";
import { resolveTokenizedEquityTicker } from "@/lib/assetIcon";
import { canonicalAssetDisplayName } from "@/lib/market/symbolAliases";
/** Intervals that are always aggregated for every symbol. */
export const TIMEFRAMES: Timeframe[] = [...PRESET_INTERVALS];
/**
 * Duration lookup for any valid interval id, including custom ones
 * (`INTERVAL_MS["45s"]`). Tick intervals have no duration and report 1s.
 */
export const INTERVAL_MS: Record<Timeframe, number> = new Proxy(
  {} as Record<Timeframe, number>,
  { get: (_, key) => (typeof key === "string" ? intervalMs(key) : undefined) },
);
export const SYMBOLS: MarketSymbol[] = [
  {
    symbol: "BTCUSDT",
    base: "BTC",
    name: "Bitcoin",
    category: "Layer 1",
    seedPrice: 67432.8,
    color: "#f7931a",
  },
  {
    symbol: "ETHUSDT",
    base: "ETH",
    name: "Ethereum",
    category: "Layer 1",
    seedPrice: 3518.42,
    color: "#8098ee",
  },
  {
    symbol: "SOLUSDT",
    base: "SOL",
    name: "Solana",
    category: "Layer 1",
    seedPrice: 172.36,
    color: "#a58aff",
  },
  {
    symbol: "BNBUSDT",
    base: "BNB",
    name: "BNB",
    category: "Layer 1",
    seedPrice: 592.18,
    color: "#f3ba2f",
  },
  {
    symbol: "XRPUSDT",
    base: "XRP",
    name: "XRP",
    category: "Layer 1",
    seedPrice: 0.5328,
    color: "#d5d9e2",
  },
  {
    symbol: "DOGEUSDT",
    base: "DOGE",
    name: "Dogecoin",
    category: "Meme",
    seedPrice: 0.16342,
    color: "#c6a758",
  },
  {
    symbol: "AVAXUSDT",
    base: "AVAX",
    name: "Avalanche",
    category: "Layer 1",
    seedPrice: 36.85,
    color: "#e84142",
  },
  {
    symbol: "LINKUSDT",
    base: "LINK",
    name: "Chainlink",
    category: "Infrastructure",
    seedPrice: 17.62,
    color: "#426cdb",
  },
  {
    symbol: "ADAUSDT",
    base: "ADA",
    name: "Cardano",
    category: "Layer 1",
    seedPrice: 0.4623,
    color: "#437fe8",
  },
  {
    symbol: "DOTUSDT",
    base: "DOT",
    name: "Polkadot",
    category: "Infrastructure",
    seedPrice: 7.23,
    color: "#e6007a",
  },
  {
    symbol: "UNIUSDT",
    base: "UNI",
    name: "Uniswap",
    category: "DeFi",
    seedPrice: 10.31,
    color: "#ff479d",
  },
  {
    symbol: "AAVEUSDT",
    base: "AAVE",
    name: "Aave",
    category: "DeFi",
    seedPrice: 104.58,
    color: "#b18ec6",
  },
  {
    symbol: "NEARUSDT",
    base: "NEAR",
    name: "NEAR Protocol",
    category: "Layer 1",
    seedPrice: 6.34,
    color: "#63c4b8",
  },
  {
    symbol: "LTCUSDT",
    base: "LTC",
    name: "Litecoin",
    category: "Layer 1",
    seedPrice: 83.76,
    color: "#7298d5",
  },
  {
    symbol: "ATOMUSDT",
    base: "ATOM",
    name: "Cosmos",
    category: "Infrastructure",
    seedPrice: 8.39,
    color: "#9596b5",
  },
  {
    symbol: "SHIBUSDT",
    base: "SHIB",
    name: "Shiba Inu",
    category: "Meme",
    seedPrice: 0.0000247,
    color: "#f49a55",
  },
];
const PALETTE = ["#2962ff", "#089981", "#f7931a", "#9c27b0", "#e91e63", "#00bcd4", "#ff7043", "#8bc34a"];
export function getSymbol(symbol: string): MarketSymbol {
  const known = SYMBOLS.find((s) => s.symbol === symbol);
  if (known) return known;
  const bybit = bybitMarket(symbol);
  if (bybit) {
    const asset = getSymbol(bybit.pair);
    return { ...asset, symbol };
  }
  const provider = providerOf(symbol);
  if (provider !== "binance") {
    const info = symbolInfo(symbol);
    const ticker = displayTicker(symbol);
    const venue = provider === "hyperliquid" ? "hyperliquid" : provider === "kraken" ? "kraken" : provider === "bybit" ? "bybit" : null;
    const tokenizedEq = venue ? resolveTokenizedEquityTicker(ticker, venue) : null;
    const canonName = tokenizedEq
      ? canonicalAssetDisplayName(tokenizedEq)
      : canonicalAssetDisplayName(ticker.replace(/\.[A-Z]{1,4}$/i, ""));
    const friendlyName = info?.name ?? (tokenizedEq && canonName ? `${canonName} · ${provider === "hyperliquid" ? "Perp" : "Tokenized"}` : canonName ?? ticker);
    const hash = [...symbol].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
    return {
      symbol,
      base: ticker,
      name: friendlyName,
      category: "All",
      // Never used to synthesise prices for non-crypto markets.
      seedPrice: 1,
      color: PALETTE[hash % PALETTE.length],
    };
  }
  const quote = spotQuoteCurrency(symbol);
  const base = quote ? symbol.slice(0, -quote.length) : symbol;
  const tokenizedEq = quote === "USDT" ? resolveTokenizedEquityTicker(base, "binance") : null;
  const canonName = tokenizedEq ? canonicalAssetDisplayName(tokenizedEq) : quote === "USDT" ? canonicalAssetDisplayName(base) : null;
  return {
    symbol,
    base,
    name: tokenizedEq && canonName ? `${canonName} · Tokenized` : canonName ?? base,
    category: "All",
    seedPrice: 1,
    color: "#98a2b3",
  };
}
const priceAtLeastHundred = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format;
const priceAtLeastOne = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format;
const fractionalPrice = new Intl.NumberFormat("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 5 }).format;
const subMillPrice = new Intl.NumberFormat("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 8 }).format;
const compactNumber = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format;
const fractionalVolume = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 4 }).format;
const subCentVolume = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 5 }).format;

export function formatPrice(value: number, compact = false): string {
  if (compact) return compactNumber(value);
  const magnitude = Math.abs(value);
  if (magnitude >= 100) return priceAtLeastHundred(value);
  if (magnitude >= 1) return priceAtLeastOne(value);
  return magnitude < 0.001 ? subMillPrice(value) : fractionalPrice(value);
}

export function formatVolume(value: number): string {
  const magnitude = Math.abs(value);
  if (magnitude < 0.01) return subCentVolume(value);
  if (magnitude < 1) return fractionalVolume(value);
  return compactNumber(value);
}

export interface SymbolDescription {
  /** Long title, e.g. "Bitcoin / TetherUS" or "Apple Inc.". */
  title: string;
  /** Compact label for small panes. */
  short: string;
  venue: string;
  quote: string;
  /** Large watermark text drawn behind the chart. */
  watermark: string;
  caption: string;
  delayed: boolean;
  crypto: boolean;
  /** Data source name for status text: Binance, Hyperliquid or Yahoo Finance. */
  feed: string;
  /** True when the venue streams individual trades and order-book depth. */
  streams: boolean;
}

export function describeSymbol(symbol: string): SymbolDescription {
  const asset = getSymbol(symbol);
  const bybit = bybitMarket(symbol);
  if (bybit) {
    const quote = spotQuoteCurrency(bybit.pair);
    const base = bybit.pair.slice(0, -quote.length);
    const market = bybit.category === "spot" ? "Spot" : "Perp";
    return { title: `${base} / ${quote} · ${market}`, short: `${base}/${quote}`, venue: `Bybit · ${market}`, quote,
      watermark: base, caption: `BYBIT · ${market.toUpperCase()}`, delayed: false, crypto: bybit.category === "spot", feed: "Bybit", streams: true };
  }
  if (providerOf(symbol) === "kraken") {
    const [base, quote] = tickerOf(symbol).split("/");
    return { title: `${base} / ${quote}`, short: `${base}/${quote}`, venue: "Kraken", quote,
      watermark: base, caption: "KRAKEN · SPOT", delayed: false, crypto: true, feed: "Kraken", streams: true };
  }
  if (providerOf(symbol) === "alpaca") {
    const sip = symbol.startsWith("SIP:");
    return { title: asset.name, short: asset.base, venue: sip ? "SIP · Alpaca" : "IEX · Alpaca", quote: "USD", watermark: asset.base, caption: sip ? "US EQUITY · DELAYED SIP HISTORY · RAW" : "US EQUITY · IEX ONLY · RAW", delayed: sip, crypto: false, feed: sip ? "Alpaca SIP history" : "Alpaca IEX", streams: false };
  }
  if (providerOf(symbol) === "hyperliquid") {
    const info = symbolInfo(symbol);
    return {
      title: info?.name ?? `${asset.base} perpetual`,
      short: asset.base,
      venue: info?.exchange || "Hyperliquid",
      quote: "USD",
      watermark: asset.base,
      caption: `${info?.exchange || "Hyperliquid"} · PERP`,
      delayed: false,
      crypto: false,
      feed: "Hyperliquid",
      streams: true,
    };
  }
  if (providerOf(symbol) === "yahoo") {
    const info = symbolInfo(symbol);
    return {
      title: asset.name,
      short: asset.base,
      venue: info?.exchange || "Yahoo Finance",
      quote: info?.currency ?? "",
      watermark: asset.base,
      caption: info ? `${info.type.toUpperCase()} · ${info.exchange}` : "YAHOO FINANCE",
      delayed: info?.delayed ?? true,
      crypto: false,
      feed: "Yahoo Finance",
      streams: false,
    };
  }
  return {
    title: `${asset.name} / ${spotQuoteCurrency(symbol) === "USDT" ? "TetherUS" : spotQuoteCurrency(symbol)}`,
    short: symbol,
    venue: "BINANCE",
    quote: spotQuoteCurrency(symbol),
    watermark: symbol,
    caption: "BINANCE · SPOT",
    delayed: false,
    crypto: true,
    feed: "Binance",
    streams: true,
  };
}
