import { bybitMarket, providerOf, tickerOf } from "./symbolId";

export type AssetIconCategory = "crypto" | "equity" | "commodity" | "index" | "forex";

export interface AssetIconDescriptor {
  /** Stable cache key shared across venues (e.g. BTCUSDT, HL:BTC, KRAKEN:XBTUSD -> "crypto:BTC"). */
  key: string;
  category: AssetIconCategory;
  /** Canonical primary symbol/ticker/code (e.g. "BTC", "NVDA", "GOLD", "SPX", "EURUSD"). */
  code: string;
  /** Optional Yahoo regional suffix (".DE", ".L", ".PA", etc.) for non-US stocks. */
  suffix?: string;
  /** Display monogram fallback (1-3 chars). */
  monogram: string;
}

const COMMODITY_ALIAS: Record<string, { code: string; monogram: string }> = {
  "GC=F": { code: "GOLD", monogram: "AU" },
  GOLD: { code: "GOLD", monogram: "AU" },
  GOLDJM: { code: "GOLD", monogram: "AU" },
  XAU: { code: "GOLD", monogram: "AU" },
  XAUUSD: { code: "GOLD", monogram: "AU" },
  PAXG: { code: "GOLD", monogram: "AU" },
  XAUT: { code: "GOLD", monogram: "AU" },
  "SI=F": { code: "SILVER", monogram: "AG" },
  SILVER: { code: "SILVER", monogram: "AG" },
  SILVERJM: { code: "SILVER", monogram: "AG" },
  XAG: { code: "SILVER", monogram: "AG" },
  XAGUSD: { code: "SILVER", monogram: "AG" },
  "CL=F": { code: "OIL", monogram: "OIL" },
  "BZ=F": { code: "OIL", monogram: "OIL" },
  CL: { code: "OIL", monogram: "OIL" },
  WTI: { code: "OIL", monogram: "OIL" },
  USOIL: { code: "OIL", monogram: "OIL" },
  BRENTOIL: { code: "OIL", monogram: "OIL" },
  BRENT: { code: "OIL", monogram: "OIL" },
  OIL: { code: "OIL", monogram: "OIL" },
  "NG=F": { code: "GAS", monogram: "NG" },
  NATGAS: { code: "GAS", monogram: "NG" },
  GAS: { code: "GAS", monogram: "NG" },
  NG: { code: "GAS", monogram: "NG" },
  "HG=F": { code: "COPPER", monogram: "CU" },
  COPPER: { code: "COPPER", monogram: "CU" },
  HG: { code: "COPPER", monogram: "CU" },
  "PL=F": { code: "PLATINUM", monogram: "PT" },
  PLATINUM: { code: "PLATINUM", monogram: "PT" },
  PL: { code: "PLATINUM", monogram: "PT" },
  "PA=F": { code: "PLATINUM", monogram: "PD" },
  PALLADIUM: { code: "PLATINUM", monogram: "PD" },
  "ZC=F": { code: "CORN", monogram: "ZC" },
  CORN: { code: "CORN", monogram: "ZC" },
  ZC: { code: "CORN", monogram: "ZC" },
  "ZW=F": { code: "WHEAT", monogram: "ZW" },
  WHEAT: { code: "WHEAT", monogram: "ZW" },
  ZW: { code: "WHEAT", monogram: "ZW" },
  "ZS=F": { code: "SOY", monogram: "ZS" },
  SOY: { code: "SOY", monogram: "ZS" },
  SOYBEAN: { code: "SOY", monogram: "ZS" },
  SOYBEANS: { code: "SOY", monogram: "ZS" },
  ZS: { code: "SOY", monogram: "ZS" },
};

const INDEX_ALIAS: Record<string, { code: string; monogram: string }> = {
  "^GSPC": { code: "SPX", monogram: "SPX" },
  SPX: { code: "SPX", monogram: "SPX" },
  SP500: { code: "SPX", monogram: "SPX" },
  SPX500: { code: "SPX", monogram: "SPX" },
  USA500: { code: "SPX", monogram: "SPX" },
  US500: { code: "SPX", monogram: "SPX" },
  "^NDX": { code: "NDX", monogram: "NDX" },
  "^IXIC": { code: "NDX", monogram: "NDX" },
  NDX: { code: "NDX", monogram: "NDX" },
  NDX100: { code: "NDX", monogram: "NDX" },
  NAS100: { code: "NDX", monogram: "NDX" },
  USTEC: { code: "NDX", monogram: "NDX" },
  USTECH: { code: "NDX", monogram: "NDX" },
  US100: { code: "NDX", monogram: "NDX" },
  USA100: { code: "NDX", monogram: "NDX" },
  XYZ100: { code: "NDX", monogram: "NDX" },
  "^DJI": { code: "DJI", monogram: "DOW" },
  DJI: { code: "DJI", monogram: "DOW" },
  US30: { code: "DJI", monogram: "DOW" },
  WS30: { code: "DJI", monogram: "DOW" },
  "^RUT": { code: "RUT", monogram: "RUT" },
  RUT: { code: "RUT", monogram: "RUT" },
  US2000: { code: "RUT", monogram: "RUT" },
  SMALL2000: { code: "RUT", monogram: "RUT" },
  "^GDAXI": { code: "DAX", monogram: "DAX" },
  DAX: { code: "DAX", monogram: "DAX" },
  GER40: { code: "DAX", monogram: "DAX" },
  DE40: { code: "DAX", monogram: "DAX" },
  "^FTSE": { code: "FTSE", monogram: "UK" },
  FTSE: { code: "FTSE", monogram: "UK" },
  UK100: { code: "FTSE", monogram: "UK" },
  "^N225": { code: "N225", monogram: "JP" },
  N225: { code: "N225", monogram: "JP" },
  JP225: { code: "N225", monogram: "JP" },
  JPN225: { code: "N225", monogram: "JP" },
  "^VIX": { code: "VIX", monogram: "VIX" },
  VIX: { code: "VIX", monogram: "VIX" },
  "DX-Y.NYB": { code: "DXY", monogram: "DXY" },
  DXY: { code: "DXY", monogram: "DXY" },
};

const FX_CURRENCIES = new Set(["EUR", "USD", "GBP", "JPY", "CHF", "AUD", "CAD", "NZD", "SEK", "NOK", "MXN", "SGD", "HKD", "CNH", "TRY", "ZAR"]);

const CRYPTO_QUOTES = ["USDT", "USDC", "FDUSD", "BUSD", "TUSD", "USD", "EUR", "BTC", "ETH", "BNB"];
const KRAKEN_QUOTES = ["USDT", "USDC", "USD", "EUR", "GBP", "XBT", "BTC", "ETH"];

/** Crypto coins that also appear on Hyperliquid builder DEXes (e.g. hyna:BTC, flx:BTC, cash:ETH). */
const KNOWN_CRYPTO_COINS = new Set([
  "BTC", "XBT", "ETH", "SOL", "BNB", "XRP", "DOGE", "XDG", "ADA", "AVAX", "LINK", "DOT", "UNI", "AAVE",
  "NEAR", "LTC", "BCH", "XMR", "ZEC", "SUI", "HYPE", "PEPE", "SHIB", "WIF", "BONK", "PUMP", "FARTCOIN",
  "ENA", "USDE", "ARB", "OP", "APT", "SEI", "TIA", "INJ", "FET", "RENDER", "RNDR", "TAO", "WLD", "TON",
  "TRX", "XLM", "HBAR", "VET", "FIL", "ICP", "ALGO", "ATOM", "ETC", "MKR", "LDO", "CRV", "PENDLE",
  "JUP", "PYTH", "ONDO", "EIGEN", "ETHFI", "LIT", "IP", "XPL", "LIGHTER", "BASED", "BTCD", "TOTAL2",
  "OTHERS", "STX", "IMX", "GMX", "SNX", "DYDX", "ZRX", "CFX", "CKB", "TRB", "DGB", "BB", "YB",
]);

/** Native crypto tokens ending in B/X/ON that must NEVER be mistaken for tokenized stock suffixes. */
const GENUINE_CRYPTO_END_B = new Set(["BNB", "DGB", "TRB", "CKB", "SHIB", "ARB", "BB", "YB", "BGB", "WBTC", "TBTC"]);
const GENUINE_CRYPTO_END_X = new Set([
  "TRX", "ZRX", "STX", "IOTX", "SNX", "AVAX", "STRAX", "CFX", "PUNDIX", "DYDX", "ADX",
  "FLUX", "CVX", "IMX", "GMX", "POLYX", "BEAMX", "FRAX", "XRP", "XLM", "XMR", "XTZ", "OKX", "HTX",
]);
const GENUINE_CRYPTO_END_ON = new Set(["TON", "AUCTION", "RON", "MOON", "NEON", "XION", "KRON", "ATOM"]);

/** Known stock/ETF tickers appearing across Yahoo, Alpaca, Hyperliquid, Bybit, Kraken & Binance (*B/*X/*ON). */
export const KNOWN_EQUITY_TICKERS = new Set([
  // Mega-Cap & Tech
  "NVDA", "AAPL", "MSFT", "AMZN", "GOOGL", "GOOG", "META", "TSLA",
  // Semiconductors & Hardware
  "AVGO", "AMD", "TSM", "MU", "INTC", "QCOM", "ASML", "ARM", "AMAT", "LRCX", "KLAC", "TXN", "ADI",
  "MRVL", "NXPI", "ON", "SMCI", "SNDK", "WDC", "DELL", "HPE", "IBM", "COHR", "LITE", "GLW", "CRDO",
  "ALAB", "AAOI", "AXTI", "TER", "CIEN", "SKHX", "SMSN", "MUU",
  // ETFs & ETPs
  "SPY", "QQQ", "IWM", "DIA", "VOO", "VTI", "SMH", "SOXX", "SOXL", "SOXS", "TQQQ", "SQQQ",
  "XLK", "XLF", "XLE", "XLV", "XLI", "TLT", "TMF", "GLD", "SLV", "GDX", "USO", "UNG", "IBIT", "IGV",
  "ARKK", "UVXY", "EWY", "EWJ", "EWT", "EWZ", "KWEB", "URNM", "NVDL", "NVDS",
  // Software, Internet & Crypto-Proxies
  "PLTR", "NFLX", "ORCL", "CRM", "NOW", "UBER", "ABNB", "ADBE", "CRWD", "PANW", "DDOG", "NET", "ZS",
  "MDB", "SNOW", "SHOP", "SPOT", "PYPL", "SQ", "SOFI", "ZM", "COIN", "HOOD", "MSTR", "CRCL", "NBIS",
  "CRWV", "IREN", "MARA", "RIOT", "CLSK", "CIFR", "BMNR", "RDDT", "APP", "RBLX", "TTWO", "U", "SNAP",
  "PINS", "DKNG", "MELI", "NU", "DJT", "GPRO",
  // Space, Quantum, Nuclear & AI Labs
  "RKLB", "ASTS", "IONQ", "RGTI", "QBTS", "OKLO", "SMR", "VST", "CEG", "GEV", "BE", "FLNC", "USAR",
  "SPACEX", "OPENAI", "ANTHROPIC",
  // Financials
  "JPM", "BRK.B", "BRK-B", "BRK.A", "BRK-A", "BAC", "WFC", "C", "GS", "MS", "V", "MA", "AXP", "BLK", "SCHW",
  // Consumer & Healthcare
  "WMT", "COST", "HD", "LOW", "MCD", "SBUX", "KO", "PEP", "NKE", "DIS", "CMCSA", "TGT",
  "LLY", "UNH", "JNJ", "ABBV", "MRK", "PFE", "BMY", "GILD", "AMGN", "NVO", "MRNA", "HIMS", "GME", "AMC",
  // Energy, Mining, Industrials & Defense
  "XOM", "CVX", "COP", "SLB", "OXY", "FCX", "NEM", "GE", "CAT", "DE", "BA", "LMT", "RTX", "HON", "UPS", "FDX",
  // Global / China / Europe
  "BABA", "PDD", "JD", "BIDU", "NIO", "XPEV", "LI", "RIVN", "LCID", "F", "GM", "NOK",
  "TENCENT", "XIAOMI", "BYD", "POPMART", "SAP", "SIE", "ALV", "AIR", "RHM", "BMW", "VOW3", "MBG", "DTE", "ADS", "DBK", "IFX", "BAS", "MUV2",
]);

/** Tickers that collide with a major native crypto ticker on Binance/Bybit when un-suffixed, so only suffixed (*B/*X/*ON) or builder-DEX forms map to equity. */
const SUFFIXED_ONLY_EQUITIES = new Set(["STX", "ON", "C", "U", "F", "BE", "NU", "G", "M", "S", "V", "T", "X"]);

/** Special ticker remappings for wrapped / tokenized equity aliases. */
const EQUITY_CODE_ALIAS: Record<string, string> = {
  BRKB: "BRK.B",
  "BRK-B": "BRK.B",
  BRKA: "BRK.A",
  "BRK-A": "BRK.A",
  SPCX: "SPACEX",
  SKHY: "SKHX",
  TCNT: "TENCENT",
  OAI: "OPENAI",
  ANTH: "ANTHROPIC",
};

function stripCryptoQuote(raw: string, quotes: readonly string[] = CRYPTO_QUOTES): string {
  const upper = raw.toUpperCase();
  for (const q of quotes) {
    if (q === "TUSD" && upper.length <= 6) continue;
    if (upper.length > q.length + 1 && upper.endsWith(q)) {
      return upper.slice(0, -q.length);
    }
  }
  return upper;
}

function normalizeCryptoBase(base: string): string {
  const cleaned = base
    .replace(/^k(?=[A-Z]{3,})/, "")
    .toUpperCase()
    .replace(/^1000000|^10000|^1000/, "");
  if (cleaned === "XBT") return "BTC";
  if (cleaned === "XDG") return "DOGE";
  return cleaned || base.toUpperCase();
}

function matchForex(raw: string): AssetIconDescriptor | null {
  const clean = raw.toUpperCase().replace(/=X$/, "").replace(/[/\-_]/g, "");
  if (clean.length !== 6) return null;
  const a = clean.slice(0, 3);
  const b = clean.slice(3, 6);
  if (!FX_CURRENCIES.has(a) || !FX_CURRENCIES.has(b) || a === b) return null;
  return { key: `forex:${a}${b}`, category: "forex", code: `${a}${b}`, monogram: a };
}

function canonicalEquityCode(candidate: string): string | null {
  const upper = candidate.toUpperCase();
  const aliased = EQUITY_CODE_ALIAS[upper] ?? upper.replace(/-/g, ".");
  if (KNOWN_EQUITY_TICKERS.has(aliased) || KNOWN_EQUITY_TICKERS.has(upper)) {
    return aliased;
  }
  return null;
}

/**
 * Resolves a tokenized equity base asset (after stripping quote currency like USDT/USD) across
 * Binance (*B / *ON / *X), Bybit (*X / *ON / direct), Kraken (*X / *ON), and Hyperliquid builder DEXes
 * into its canonical underlying equity ticker (e.g. "NVDAB" -> "NVDA", "NVDAX" -> "NVDA", "BRKBB" -> "BRK.B").
 */
export function resolveTokenizedEquityTicker(
  rawBase: string,
  venue: "binance" | "bybit" | "kraken" | "hyperliquid",
): string | null {
  const upper = rawBase.toUpperCase().trim();
  if (!upper) return null;

  // 1. Binance tokenized stocks suffix: *B (e.g. NVDAB, TSLAB, AAPLB, SPYB, BRKBB, MUB, STXB, TENCENTB)
  if (venue === "binance" && upper.length >= 3 && upper.endsWith("B") && !GENUINE_CRYPTO_END_B.has(upper)) {
    const stripped = upper.slice(0, -1);
    const matched = canonicalEquityCode(stripped);
    if (matched) return matched;
    // Allow STXB -> STX (Seagate) & similar short tickers when suffixed with B
    if (SUFFIXED_ONLY_EQUITIES.has(stripped)) return stripped;
  }

  // 2. xStocks suffix: *X on Bybit, Kraken, Binance (e.g. NVDAX, AAPLX, TSLAX, SPYX, MSTRX, BRKBX)
  if (upper.length >= 3 && upper.endsWith("X") && !GENUINE_CRYPTO_END_X.has(upper)) {
    const stripped = upper.slice(0, -1);
    const matched = canonicalEquityCode(stripped);
    if (matched) return matched;
    if (SUFFIXED_ONLY_EQUITIES.has(stripped)) return stripped;
  }

  // 3. Ondo tokenized equities suffix: *ON (e.g. NVDAON, TSLAON, AAPLON, SPYON, QQQON)
  if (upper.length >= 4 && upper.endsWith("ON") && !GENUINE_CRYPTO_END_ON.has(upper)) {
    const stripped = upper.slice(0, -2);
    const matched = canonicalEquityCode(stripped);
    if (matched) return matched;
  }

  // 4. Direct match (e.g. BYBIT:LINEAR:NVDAUSDT, HL:xyz:NVDA, NVDAUSDT) — avoid colliding with native crypto symbols
  if (!SUFFIXED_ONLY_EQUITIES.has(upper) && !KNOWN_CRYPTO_COINS.has(upper)) {
    const direct = canonicalEquityCode(upper);
    if (direct) return direct;
  }

  return null;
}

/** Resolve any AffenTerminal symbol ID (Binance, Hyperliquid, Bybit, Kraken, Yahoo, Alpaca) to a canonical asset icon key. */
export function resolveAssetIconKey(symbol: string): AssetIconDescriptor {
  const trimmed = (symbol || "BTCUSDT").trim();
  const provider = providerOf(trimmed);

  if (provider === "hyperliquid") {
    const rawCoin = tickerOf(trimmed);
    const colon = rawCoin.indexOf(":");
    const isBuilderDex = colon >= 0;
    const rawUnderlying = (isBuilderDex ? rawCoin.slice(colon + 1) : rawCoin).replace(/-PERP$/i, "");
    const underlying = rawUnderlying.toUpperCase();
    if (COMMODITY_ALIAS[underlying]) {
      const c = COMMODITY_ALIAS[underlying];
      return { key: `commodity:${c.code}`, category: "commodity", code: c.code, monogram: c.monogram };
    }
    if (INDEX_ALIAS[underlying]) {
      const idx = INDEX_ALIAS[underlying];
      return { key: `index:${idx.code}`, category: "index", code: idx.code, monogram: idx.monogram };
    }
    const fx = matchForex(underlying);
    if (fx) return fx;
    const normCrypto = normalizeCryptoBase(rawUnderlying);
    if (KNOWN_CRYPTO_COINS.has(normCrypto) && !KNOWN_EQUITY_TICKERS.has(underlying)) {
      return { key: `crypto:${normCrypto}`, category: "crypto", code: normCrypto, monogram: normCrypto.slice(0, 3) };
    }
    const tokenized = resolveTokenizedEquityTicker(underlying, "hyperliquid");
    if (tokenized) {
      return { key: `equity:${tokenized}`, category: "equity", code: tokenized, monogram: tokenized.replace(/\..*$/, "").slice(0, 3) };
    }
    if (isBuilderDex) {
      const eq = EQUITY_CODE_ALIAS[underlying] ?? underlying.replace(/-/g, ".");
      return { key: `equity:${eq}`, category: "equity", code: eq, monogram: eq.replace(/\..*$/, "").slice(0, 3) };
    }
    return { key: `crypto:${normCrypto}`, category: "crypto", code: normCrypto, monogram: normCrypto.slice(0, 3) };
  }

  if (provider === "bybit") {
    const market = bybitMarket(trimmed);
    const raw = (market?.pair ?? tickerOf(trimmed)).toUpperCase();
    const base = stripCryptoQuote(raw);
    if (COMMODITY_ALIAS[base]) {
      const c = COMMODITY_ALIAS[base];
      return { key: `commodity:${c.code}`, category: "commodity", code: c.code, monogram: c.monogram };
    }
    if (INDEX_ALIAS[base]) {
      const idx = INDEX_ALIAS[base];
      return { key: `index:${idx.code}`, category: "index", code: idx.code, monogram: idx.monogram };
    }
    const tokenized = resolveTokenizedEquityTicker(base, "bybit");
    if (tokenized) {
      return { key: `equity:${tokenized}`, category: "equity", code: tokenized, monogram: tokenized.replace(/\..*$/, "").slice(0, 3) };
    }
    const norm = normalizeCryptoBase(base);
    return { key: `crypto:${norm}`, category: "crypto", code: norm, monogram: norm.slice(0, 3) };
  }

  if (provider === "kraken" || /^KRAKEN:/i.test(trimmed)) {
    const raw = (provider === "kraken" ? tickerOf(trimmed) : trimmed.slice(7)).toUpperCase().replace(/\//g, "");
    const fx = matchForex(raw);
    if (fx) return fx;
    const strippedBase = stripCryptoQuote(raw, KRAKEN_QUOTES);
    if (COMMODITY_ALIAS[strippedBase]) {
      const c = COMMODITY_ALIAS[strippedBase];
      return { key: `commodity:${c.code}`, category: "commodity", code: c.code, monogram: c.monogram };
    }
    const tokenized = resolveTokenizedEquityTicker(strippedBase, "kraken");
    if (tokenized) {
      return { key: `equity:${tokenized}`, category: "equity", code: tokenized, monogram: tokenized.replace(/\..*$/, "").slice(0, 3) };
    }
    const base = normalizeCryptoBase(strippedBase);
    return { key: `crypto:${base}`, category: "crypto", code: base, monogram: base.slice(0, 3) };
  }

  if (provider === "yahoo" || provider === "alpaca") {
    const raw = tickerOf(trimmed).toUpperCase();
    if (COMMODITY_ALIAS[raw]) {
      const c = COMMODITY_ALIAS[raw];
      return { key: `commodity:${c.code}`, category: "commodity", code: c.code, monogram: c.monogram };
    }
    if (INDEX_ALIAS[raw]) {
      const idx = INDEX_ALIAS[raw];
      return { key: `index:${idx.code}`, category: "index", code: idx.code, monogram: idx.monogram };
    }
    const fx = matchForex(raw);
    if (fx) return fx;
    if (/^[A-Z0-9]+-USD$/i.test(raw)) {
      const stem = raw.slice(0, -4);
      const tokenized = resolveTokenizedEquityTicker(stem, "bybit");
      if (tokenized) {
        return { key: `equity:${tokenized}`, category: "equity", code: tokenized, monogram: tokenized.replace(/\..*$/, "").slice(0, 3) };
      }
      const base = normalizeCryptoBase(stem);
      return { key: `crypto:${base}`, category: "crypto", code: base, monogram: base.slice(0, 3) };
    }
    const dotMatch = raw.match(/^([A-Z0-9-]+)(\.[A-Z]{1,4})$/);
    if (dotMatch) {
      const [, stem, suffix] = dotMatch;
      // Preserve US share classes like BRK.B vs regional exchange suffixes (.DE, .L, .PA, .SW, .TO)
      if (suffix.length === 2 && (stem === "BRK" || stem === "BF")) {
        const cls = `${stem}${suffix}`;
        return { key: `equity:${cls}`, category: "equity", code: cls, monogram: stem };
      }
      return { key: `equity:${stem}${suffix}`, category: "equity", code: stem, suffix, monogram: stem.slice(0, 3) };
    }
    const normalized = raw.replace(/^(BRK|BF)-([AB])$/, "$1.$2");
    return { key: `equity:${normalized}`, category: "equity", code: normalized, monogram: normalized.replace(/\..*$/, "").slice(0, 3) };
  }

  // Default: Binance / raw spot & tokenized stock pairs (e.g. BTCUSDT, PAXGUSDT, NVDABUSDT, TSLABUSDT, NVDAONUSDT)
  const upper = trimmed.toUpperCase();
  if (COMMODITY_ALIAS[upper]) {
    const c = COMMODITY_ALIAS[upper];
    return { key: `commodity:${c.code}`, category: "commodity", code: c.code, monogram: c.monogram };
  }
  if (INDEX_ALIAS[upper]) {
    const idx = INDEX_ALIAS[upper];
    return { key: `index:${idx.code}`, category: "index", code: idx.code, monogram: idx.monogram };
  }
  const fx = matchForex(upper);
  if (fx) return fx;
  const base = stripCryptoQuote(upper);
  if (COMMODITY_ALIAS[base]) {
    const c = COMMODITY_ALIAS[base];
    return { key: `commodity:${c.code}`, category: "commodity", code: c.code, monogram: c.monogram };
  }
  if (INDEX_ALIAS[base]) {
    const idx = INDEX_ALIAS[base];
    return { key: `index:${idx.code}`, category: "index", code: idx.code, monogram: idx.monogram };
  }
  const tokenized = resolveTokenizedEquityTicker(base, "binance");
  if (tokenized) {
    return { key: `equity:${tokenized}`, category: "equity", code: tokenized, monogram: tokenized.replace(/\..*$/, "").slice(0, 3) };
  }
  const norm = normalizeCryptoBase(base);
  return { key: `crypto:${norm}`, category: "crypto", code: norm, monogram: norm.slice(0, 3) };
}

/** Same-origin cached URL for any asset icon, deduplicated across venues via canonical key. */
export function assetIconUrl(symbol: string): string {
  const { key } = resolveAssetIconKey(symbol);
  return `/api/asset-icon?k=${encodeURIComponent(key)}`;
}
