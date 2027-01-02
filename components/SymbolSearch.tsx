"use client";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { KeyRound, Search, Plus, Check, SlidersHorizontal, ArrowUp, ArrowDown, RotateCcw, X, Clock } from "lucide-react";
import { useChartStore } from "@/stores/useChartStore";
import { remainingWatchlistSlots, useWatchlistStore } from "@/stores/useWatchlistStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { isSection, sectionName } from "@/lib/watchlist";
import { SYMBOLS, formatPrice } from "@/lib/symbols";
import { binanceEquity } from "@/lib/market/binanceEquities";
import { loadSymbolCatalog } from "@/hooks/useSymbolCatalog";
import {
  exchangeOfTicker,
  POPULAR,
  POPULAR_BY_EXCHANGE,
  STOCK_EXCHANGES,
  TYPE_FOR_TAB,
  type MarketTab,
} from "@/lib/markets";
import { providerOf, bybitSymbol, displayTicker, isYahooTicker, registerSymbolInfo, symbolInfo, symbolLabel, spotQuoteCurrency, tickerOf, yahooSymbol, iexSymbol, sipSymbol, IEX_TICKER } from "@/lib/symbolId";
import { useAlpacaStore } from "@/stores/useAlpacaStore";
import { useTwelveDataStore } from "@/stores/useTwelveDataStore";
import { hyperliquidCatalog } from "@/hooks/useHyperliquidCatalog";
import type { HyperliquidAsset } from "@/lib/market/hyperliquid";
import { yahooQuotes, yahooSearch } from "@/lib/market/yahooClient";
import { loadBybitCatalog } from "@/lib/market/bybitClient";
import { searchMarketSnapshots, type SearchMarketSnapshots } from "@/lib/market/searchMarketSnapshots";
import {
  DEFAULT_SEARCH_EXCHANGE_PRIORITY,
  rankedSearchRows,
  SEARCH_EXCHANGES,
  searchExchangeLabel,
  searchVenue,
  type SearchExchangeId,
  type SearchRow as Row,
} from "@/lib/market/symbolSearch";
import { resolveTokenizedEquityTicker } from "@/lib/assetIcon";
import { aliasesForCanonicalTicker, canonicalAssetDisplayName, resolveSearchAliasQuery } from "@/lib/market/symbolAliases";
import type { YahooSearchHit } from "@/lib/market/yahoo";
import type { AssetCategory, MarketSymbol } from "@/types/trading";
import { Modal, AssetBadge } from "./ui";
import { CurrentAssetVenuesStrip } from "./SymbolVenueSwitcher";

type SearchMarket = MarketTab | "all";
const SEARCH_TABS: { id: SearchMarket; label: string }[] = [
  { id: "all", label: "Alle" }, { id: "stock", label: "Aktien" },
  { id: "etf", label: "ETFs" }, { id: "crypto", label: "Krypto" },
  { id: "perps", label: "Perps" }, { id: "forex", label: "Forex" }, { id: "index", label: "Indizes" },
];

function instrumentLabel(row: Row) {
  const provider = providerOf(row.symbol);
  if (provider === "hyperliquid" || row.symbol.startsWith("BYBIT:LINEAR:")) return "Perpetual";
  if (isCryptoBrokerEquity(row)) return "Aktien-Token";
  if (provider === "alpaca" && !row.type) return "Aktie";
  switch (row.type) {
    case "crypto": return "Krypto";
    case "stock": return "Aktie";
    case "etf": return "ETF";
    case "index": return "Index";
    case "forex": return "Forex";
    case "future": return "Future";
    default: return provider === "yahoo" ? "Wertpapier" : "Krypto";
  }
}
const STABLE_QUOTE = /(?:USDT|USDC)$/;
const DEFAULT_KRAKEN_PAIRS = ["BTC/USD", "ETH/USD", "SOL/USD"];
const BYBIT_PERPS = "bybit-linear";
const RECENT_SYMBOLS_KEY = "affentrader-recent-symbols";
const HIDE_CRYPTO_STOCKS_KEY = "affentrader-hide-crypto-stocks";
const MAX_RECENT_SYMBOLS = 6;

function readHideCryptoStocks(): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(HIDE_CRYPTO_STOCKS_KEY);
    if (raw === "1") return true;
    if (raw === "0") return false;
    return null;
  } catch {
    return null;
  }
}

function writeHideCryptoStocks(value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HIDE_CRYPTO_STOCKS_KEY, value ? "1" : "0");
  } catch {
    // ignore storage errors
  }
}

function isCryptoBrokerEquity(row: Row): boolean {
  const prov = providerOf(row.symbol);
  if (prov === "alpaca" || prov === "yahoo") return false;
  return Boolean(row.canonicalBase) || row.type === "stock";
}

function readRecentSymbols(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SYMBOLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, MAX_RECENT_SYMBOLS)
      : [];
  } catch {
    return [];
  }
}

function recordRecentSymbol(symbol: string): string[] {
  const next = [symbol, ...readRecentSymbols().filter((s) => s !== symbol)].slice(0, MAX_RECENT_SYMBOLS);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(RECENT_SYMBOLS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota / privacy errors
    }
  }
  return next;
}

function clearRecentSymbols(): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(RECENT_SYMBOLS_KEY);
    } catch {
      // ignore
    }
  }
}

function yahooRow(hit: YahooSearchHit, live = false): Row {
  return {
    symbol: yahooSymbol(hit.symbol),
    base: displayTicker(yahooSymbol(hit.symbol)),
    name: hit.name,
    venue: [hit.exchange, "Twelve Data"].filter(Boolean).join(" · "),
    quote: exchangeOfTicker(hit.symbol).currency,
    type: hit.type,
    realTime: live,
  };
}

export function SymbolSearch() {
  const open = useChartStore((s) => s.searchOpen);
  const target = useChartStore((s) => s.searchTarget);
  const sectionIndex = useChartStore((s) => s.searchSectionIndex);
  if (!open) return null;
  return <SymbolSearchModal key={`${target}:${sectionIndex ?? ""}`} target={target} sectionIndex={sectionIndex} />;
}

function SymbolSearchModal({ target, sectionIndex }: { target: "chart" | "watchlist"; sectionIndex?: number }) {
  const [equityFeed, setEquityFeed] = useState<"yahoo" | "iex" | "sip">(() =>
    useAlpacaStore.getState().enabled && !useTwelveDataStore.getState().enabled ? "iex" : "yahoo",
  );
  const [venueControlsOpen, setVenueControlsOpen] = useState(false);
  const [hideCryptoPref, setHideCryptoPref] = useState<boolean | null>(() => readHideCryptoStocks());
  const [recents, setRecents] = useState<string[]>(() => readRecentSymbols());
  const [apiQuotes, setApiQuotes] = useState<Record<string, number>>({});
  const searchPreferences = useWorkspaceStore((s) => s.searchPreferences);
  const enabledExchanges = useMemo(
    () => new Set(searchPreferences.enabledExchanges),
    [searchPreferences.enabledExchanges],
  );
  const alpacaEnabled = useAlpacaStore(state => state.enabled);
  const twelveDataEnabled = useTwelveDataStore(state => state.enabled);
  const connectedApiProviders = useMemo<SearchExchangeId[]>(() => {
    const list: SearchExchangeId[] = [];
    if (alpacaEnabled) list.push("alpaca");
    if (twelveDataEnabled) list.push("yahoo");
    return list;
  }, [alpacaEnabled, twelveDataEnabled]);
  const activeList = useWatchlistStore(state => state.lists.find(list => list.id === state.activeId));
  const members = useMemo(() => new Set(activeList?.symbols), [activeList]);
  const listFull = !activeList || remainingWatchlistSlots(activeList.symbols) === 0;
  const watchSymbols = target === "watchlist" ? activeList?.symbols : undefined;
  const validSection = target === "watchlist"
    && sectionIndex !== undefined
    && watchSymbols !== undefined
    && Number.isInteger(sectionIndex)
    && sectionIndex >= 0
    && sectionIndex < watchSymbols.length
    && isSection(watchSymbols[sectionIndex]);
  const addSectionIndex = validSection ? sectionIndex : undefined;
  const addSectionName = validSection ? sectionName(watchSymbols[sectionIndex]) : undefined;
  const pendingList = useRef<{ id: string; symbols: string[] } | null>(null);
  const watchMembers = target === "watchlist" ? members : undefined;
  const watchFull = useMemo(() => watchSymbols !== undefined && remainingWatchlistSlots(watchSymbols) === 0, [watchSymbols]);
  const seed = useChartStore(state => state.searchSeed);
  const [query, setQuery] = useState(seed ?? ""),
    [debounced, setDebounced] = useState(""),
    [category, setCategory] = useState<AssetCategory>("All"),
    [market, setMarket] = useState<SearchMarket>("all"),
    [catalog, setCatalog] = useState<MarketSymbol[]>(SYMBOLS),
    [remote, setRemote] = useState<{ query: string; hits: YahooSearchHit[] }>({ query: "", hits: [] }),
    [selectedExchange, setExchange] = useState("all"),
    [dex, setDex] = useState("all"),
    [perps, setPerps] = useState<HyperliquidAsset[]>([]),
    [snapshots, setSnapshots] = useState<SearchMarketSnapshots>(),
    [bybit, setBybit] = useState<Awaited<ReturnType<typeof loadBybitCatalog>>>([]),
    [bybitUnavailable, setBybitUnavailable] = useState(false),
    [perpsError, setPerpsError] = useState(""),
    [perpsRetry, setPerpsRetry] = useState(0),
    [bybitRetry, setBybitRetry] = useState(0),
    [pendingEnter, setPendingEnter] = useState(() => {
      // Only replay a recent Enter from the same chart search, never a late chunk load.
      const { searchSubmitAt, searchSeed } = useChartStore.getState();
      return target === "chart" && !!searchSeed?.trim() && searchSubmitAt !== undefined && Date.now() - searchSubmitAt < 2000;
    }),
    [activeSymbol, setActiveSymbol] = useState<string>(),
    [loading, setLoading] = useState(true),
    [perpsLoading, setPerpsLoading] = useState(true),
    [bybitLoading, setBybitLoading] = useState(true),
    [quotesLoading, setQuotesLoading] = useState(true);
  const prefix = /^([a-z]+)\s*:/i.exec(query.trim());
  const prefixRaw = prefix?.[1].toLowerCase();
  const venue: SearchExchangeId | undefined =
    prefixRaw === "twelvedata" || prefixRaw === "td"
      ? "yahoo"
      : prefixRaw === "iex"
        ? "alpaca"
        : SEARCH_EXCHANGES.find(item => item.id === prefixRaw)?.id;
  const term = venue && prefix ? query.trim().slice(prefix[0].length).trim() : query.trim();
  const sources = useMemo(() => venue
    ? searchPreferences.enabledExchanges.filter(id => id === venue)
    : searchPreferences.enabledExchanges, [venue, searchPreferences.enabledExchanges]);
  // Apply the saved filter and any query prefix without losing the user's current feed choice.
  const yahooAvailable = sources.includes("yahoo");
  const alpacaAvailable = sources.includes("alpaca");
  const noEquitySource = (market === "stock" || market === "etf") && !yahooAvailable && !alpacaAvailable;
  const preferred = equityFeed === "sip" && target === "watchlist" ? "yahoo" : equityFeed;
  const feed = !alpacaAvailable ? "yahoo" : preferred === "yahoo" && !yahooAvailable ? "iex" : preferred;
  const exchange = feed === "yahoo" ? selectedExchange : "all";
  const alpaca = useCallback((m: SearchMarket) => feed !== "yahoo" && (m === "stock" || m === "etf"), [feed]);
  const equitySymbol = feed === "sip" ? sipSymbol : iexSymbol;
  const equityVenue = feed === "sip" ? "SIP · Alpaca" : "IEX · Alpaca";

  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const close = useCallback(
    () => useChartStore.getState().set({
      searchOpen: false,
      searchSeed: undefined,
      searchSubmitAt: undefined,
      searchSectionIndex: undefined,
    }),
    [],
  );
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(term), 180);
    return () => clearTimeout(timer);
  }, [term]);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void loadSymbolCatalog()
      .then((list) => {
        if (!cancelled) setCatalog(list);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  // Enter starts the relevant catalogs immediately instead of waiting for debounce.
  const hasQuery = Boolean(debounced || venue || pendingEnter || (seed && query === seed));
  const crossStockSearch = Boolean(debounced.trim()) && market === "stock" && !alpaca(market) && !noEquitySource && !venue && exchange === "all";
  const needsPerps = sources.includes("hyperliquid") && (market === "perps" || ((market === "all" || crossStockSearch) && hasQuery));
  useEffect(() => {
    if (!needsPerps) return;
    let cancelled = false;
    setPerpsLoading(true);
    setPerpsError("");
    void hyperliquidCatalog()
      .then(assets => { if (!cancelled) setPerps(assets); })
      .catch(() => { if (!cancelled) setPerpsError("Hyperliquid ist gerade nicht verfügbar."); })
      .finally(() => { if (!cancelled) setPerpsLoading(false); });
    return () => { cancelled = true; };
  }, [needsPerps, perpsRetry]);
  const needsSnapshots = (sources.includes("binance") || sources.includes("kraken"))
    && (market === "all" || market === "crypto" || crossStockSearch);
  useEffect(() => {
    if (!needsSnapshots) return;
    let cancelled = false;
    const update = (value: SearchMarketSnapshots) => { if (!cancelled) setSnapshots(value); };
    setQuotesLoading(true);
    void searchMarketSnapshots(update).then(update).finally(() => {
      if (!cancelled) setQuotesLoading(false);
    });
    return () => { cancelled = true; };
  }, [needsSnapshots]);
  const needsBybit = sources.includes("bybit") && (hasQuery && (market === "all" || market === "crypto" || crossStockSearch) || market === "perps");
  useEffect(() => {
    if (!needsBybit) return;
    let cancelled = false;
    setBybitLoading(true);
    setBybitUnavailable(false);
    void loadBybitCatalog().then(value => {
      if (cancelled) return;
      setBybitLoading(false);
      setBybit(value);
      setBybitUnavailable(!value.length);
    });
    return () => { cancelled = true; };
  }, [needsBybit, bybitRetry]);

  const searchYahoo = (sources.includes("yahoo") || sources.includes("alpaca"))
    && market !== "crypto" && market !== "perps";
  useEffect(() => {
    const text = debounced.trim();
    if (!searchYahoo || !text) return;
    const abort = new AbortController();
    const abortableFetch: typeof fetch = (input, init) => fetch(input, { ...init, signal: init?.signal
      ? AbortSignal.any([init.signal, abort.signal]) : abort.signal });
    // If user searches a known ticker (e.g. "NVDA"), WKN ("703000"), ISIN ("US67066G1040"),
    // or typo ("nividia"), also query its canonical company name / ticker so international listings
    // (e.g. Xetra NVD.DE, RHM.DE) are discovered too.
    const aliasHint = resolveSearchAliasQuery(text);
    const rawAliasName = (canonicalAssetDisplayName(text) ?? aliasHint?.name)?.replace(/\s*\(.*?\)\s*/g, "").trim();
    const extraQueries = new Set<string>();
    if (
      rawAliasName &&
      rawAliasName.length >= 3 &&
      rawAliasName.toUpperCase() !== text.toUpperCase() &&
      !text.includes(" ")
    ) {
      extraQueries.add(rawAliasName);
    }
    if (
      aliasHint?.ticker &&
      aliasHint.ticker.toUpperCase() !== text.toUpperCase() &&
      aliasHint.ticker.toUpperCase() !== rawAliasName?.toUpperCase()
    ) {
      extraQueries.add(aliasHint.ticker);
    }
    const requests = [
      yahooSearch(text, abortableFetch),
      ...[...extraQueries].slice(0, 2).map((q) => yahooSearch(q, abortableFetch).catch(() => [] as YahooSearchHit[])),
    ];
    void Promise.all(requests)
      .then((groups) => {
        if (abort.signal.aborted) return;
        const merged = new Map<string, YahooSearchHit>();
        for (const hits of groups) {
          for (const hit of hits) {
            if (!merged.has(hit.symbol)) merged.set(hit.symbol, hit);
          }
        }
        setRemote({ query: text, hits: [...merged.values()] });
      })
      .catch(() => { if (!abort.signal.aborted) setRemote({ query: text, hits: [] }); });
    return () => abort.abort();
  }, [searchYahoo, debounced]);

  const perpRows = useMemo<Row[]>(() => perps
    .filter(a => market !== "perps" || dex === "all" || (dex === "main" ? !a.dex : a.dex === dex))
    .map(a => {
      const tokenizedEq = resolveTokenizedEquityTicker(a.name, "hyperliquid");
      const canon = tokenizedEq ?? a.name.toUpperCase();
      const displayName = canonicalAssetDisplayName(canon);
      return {
        symbol: a.symbol,
        base: a.name,
        canonicalBase: tokenizedEq ?? undefined,
        aliases: aliasesForCanonicalTicker(canon),
        name: displayName ? `${displayName} · Perpetual` : `${a.name} perpetual`,
        venue: a.dex ? `Hyperliquid · ${a.dexName} · Perp` : "Hyperliquid · Perp",
        quote: "USD",
        type: tokenizedEq ? "stock" : "future",
        realTime: true,
        price: a.mark,
        turnover: a.volume,
      };
    }), [perps, dex, market]);
  const dexes = useMemo(() => [...new Map(perps.filter(a => a.dex).map(a => [a.dex, a.dexName])).entries()], [perps]);
  const crypto = useMemo<Row[]>(() => catalog
    .filter(s => market !== "crypto" || category === "All" || s.category === category)
    .map(s => {
      const token = binanceEquity(s.base);
      const tokenizedEq = resolveTokenizedEquityTicker(s.base, "binance") ?? token?.ticker ?? null;
      if (tokenizedEq) {
        const displayName = canonicalAssetDisplayName(tokenizedEq) ?? token?.name;
        const aliasList = [...new Set([...aliasesForCanonicalTicker(tokenizedEq), ...(token?.aliases ?? [])])];
        return {
          symbol: s.symbol,
          base: s.base,
          canonicalBase: tokenizedEq,
          aliases: aliasList,
          name: displayName ? `${displayName} · Tokenized Stock` : `${tokenizedEq} · Tokenized Stock`,
          venue: "Binance · Tokenized",
          quote: "USDT",
          type: "stock",
          realTime: true,
          ...snapshots?.binance.get(s.symbol),
        };
      }
      return {
        symbol: s.symbol,
        base: s.base,
        aliases: aliasesForCanonicalTicker(s.base),
        name: s.name,
        venue: "Binance · Spot",
        quote: "USDT",
        realTime: true,
        ...snapshots?.binance.get(s.symbol),
      };
    }), [catalog, category, market, snapshots]);
  const krakenRows = useMemo<Row[]>(() => (market !== "crypto" || category === "All" ? [
    ...new Set([...DEFAULT_KRAKEN_PAIRS, ...(snapshots?.kraken.keys() ?? [])]),
  ].map(pair => {
    const [base, quote] = pair.split("/");
    const tokenizedEq = resolveTokenizedEquityTicker(base, "kraken");
    const displayName = tokenizedEq ? canonicalAssetDisplayName(tokenizedEq) : null;
    return {
      symbol: `KRK:${pair}`,
      base,
      canonicalBase: tokenizedEq ?? undefined,
      aliases: tokenizedEq ? aliasesForCanonicalTicker(tokenizedEq) : aliasesForCanonicalTicker(base),
      name: displayName ? `${displayName} · Tokenized Stock` : `${base} / ${quote}`,
      venue: tokenizedEq ? "Kraken · Tokenized" : "Kraken · Spot",
      quote,
      type: tokenizedEq ? "stock" : "crypto",
      realTime: true,
      ...snapshots?.kraken.get(pair),
    };
  }) : []), [category, market, snapshots]);
  const bybitRows = useMemo<Row[]>(() => bybit
    .filter(({ category: kind }) => market === "all" || crossStockSearch || (market === "crypto" && kind === "spot" && category === "All")
      || (market === "perps" && kind === "linear" && (dex === "all" || dex === BYBIT_PERPS)))
    .map(({ ticker, category: kind }) => {
      const base = ticker.pair.replace(STABLE_QUOTE, "");
      const tokenizedEq = resolveTokenizedEquityTicker(base, "bybit");
      const canon = tokenizedEq ?? base;
      const displayName = tokenizedEq ? canonicalAssetDisplayName(tokenizedEq) : null;
      return {
        symbol: bybitSymbol(kind, ticker.pair),
        base,
        canonicalBase: tokenizedEq ?? undefined,
        aliases: aliasesForCanonicalTicker(canon),
        name: tokenizedEq && displayName
          ? `${displayName} · ${kind === "spot" ? "Tokenized Stock" : "Perpetual"}`
          : ticker.pair,
        venue: kind === "spot" ? (tokenizedEq ? "Bybit · Tokenized" : "Bybit · Spot") : "Bybit · Perp",
        quote: spotQuoteCurrency(ticker.pair),
        type: tokenizedEq ? "stock" : kind === "spot" ? "crypto" : "future",
        price: ticker.price,
        turnover: ticker.turnover,
        realTime: true,
      };
    }), [bybit, category, dex, market, crossStockSearch]);

  const listings = useMemo<Row[]>(() => {
    if (market === "perps" || (market === "crypto" && category !== "All")) return [];
    const baseListings = market === "all" ? Object.entries(POPULAR).flatMap(([kind, rows]) =>
      rows.map(row => ({ ...row, type: TYPE_FOR_TAB[kind as keyof typeof TYPE_FOR_TAB] }))) :
      ((market === "stock" || market === "etf") && exchange !== "all" && exchange !== "us" ?
        POPULAR_BY_EXCHANGE[exchange] ?? [] : POPULAR[market])
        .map(row => ({ ...row, type: TYPE_FOR_TAB[market] }));
    const hits = remote.query === debounced.trim() ? remote.hits : [];
    return [
      ...baseListings.map(row => ({ ...yahooRow({ ...row, symbol: row.ticker }, twelveDataEnabled), quote: row.currency })),
      ...hits.filter(hit => isYahooTicker(hit.symbol)).map(hit => yahooRow(hit, twelveDataEnabled)),
    ].filter(row => (market === "all" || row.type === TYPE_FOR_TAB[market] || (market === "stock" && row.type === "other"))
      && (market === "all" || exchange === "all" || (market !== "stock" && market !== "etf")
        || exchangeOfTicker(tickerOf(row.symbol)).id === exchange));
  }, [market, category, exchange, remote, debounced, twelveDataEnabled]);

  const crossTickers = useMemo(() => {
    if (remote.query !== debounced.trim() || !remote.hits.length) return [] as string[];
    const qLower = debounced.trim().toLowerCase();
    const qUpper = debounced.trim().toUpperCase();
    const out = new Set<string>();
    for (const hit of remote.hits) {
      if (hit.type !== "stock" && hit.type !== "etf") continue;
      const stem = hit.symbol.replace(/\.[A-Z]{1,4}$/i, "").toUpperCase();
      if (stem.length < 2 || stem.length > 6) continue;
      const nameLower = hit.name.toLowerCase();
      // Link live stocks whose name or ticker matches the query so ANY global company name
      // automatically discovers matching Binance/Hyperliquid/Bybit/Kraken tokenized equities —
      // without promoting leveraged/derivative ETFs (e.g. NVDL, NVDY) into Score-0 canonical tickers.
      if (hit.type === "stock") {
        if (stem === qUpper || nameLower.includes(qLower)) out.add(stem);
      } else if (stem === qUpper || (qLower.length >= 4 && nameLower.startsWith(qLower))) {
        out.add(stem);
      }
    }
    return [...out];
  }, [remote, debounced]);

  const includeAlpacaIex = alpacaEnabled && alpacaAvailable && (
    market === "all" ||
    ((market === "stock" || market === "etf") && (exchange === "all" || exchange === "us"))
  );
  const equityRows = useMemo<Row[]>(() => (
    alpaca(market) || includeAlpacaIex
      ? listings.filter(row => IEX_TICKER.test(row.base) && row.quote === "USD" && (row.type === "stock" || row.type === "etf"))
        .map(row => ({
          ...row,
          symbol: alpaca(market) ? equitySymbol(row.base) : iexSymbol(row.base),
          venue: alpaca(market) ? equityVenue : "IEX · Alpaca",
          realTime: alpaca(market) ? feed === "iex" : true,
        }))
      : []
  ), [alpaca, market, includeAlpacaIex, listings, equitySymbol, equityVenue, feed]);
  const direct = useMemo<Row | null>(() => (
    alpaca(market) && IEX_TICKER.test(debounced.trim().toUpperCase()) ? {
      symbol: equitySymbol(debounced), base: debounced.trim().toUpperCase(),
      name: "US ticker · availability requires provider confirmation", venue: equityVenue, quote: "USD",
      realTime: feed === "iex" && alpacaEnabled,
    } : null
  ), [alpaca, market, debounced, equitySymbol, equityVenue, feed, alpacaEnabled]);
  const liveDirectRow = useMemo<Row | null>(() => {
    if (!includeAlpacaIex || alpaca(market)) return null;
    const upper = debounced.trim().toUpperCase();
    if (!IEX_TICKER.test(upper)) return null;
    const livePrice = apiQuotes[upper];
    if (livePrice === undefined) return null;
    const sym = iexSymbol(upper);
    if (equityRows.some((r) => r.symbol === sym)) return null;
    if (crypto.some((c) => c.base.toUpperCase() === upper && !c.canonicalBase)) return null;
    return {
      symbol: sym,
      base: upper,
      name: canonicalAssetDisplayName(upper) ?? `${upper} · US Equity`,
      venue: "IEX · Alpaca",
      quote: "USD",
      type: "stock",
      realTime: true,
      price: livePrice,
    };
  }, [includeAlpacaIex, alpaca, market, debounced, apiQuotes, equityRows, crypto]);
  const hideCryptoEquities =
    hideCryptoPref !== null
      ? hideCryptoPref
      : (market === "stock" || market === "etf") && connectedApiProviders.length > 0;
  const tokenizedEquityRows = useMemo<Row[]>(() => (
    crossStockSearch && !hideCryptoEquities
      ? [...crypto, ...krakenRows, ...perpRows, ...bybitRows].filter(r => Boolean(r.canonicalBase))
      : []
  ), [crossStockSearch, hideCryptoEquities, crypto, krakenRows, perpRows, bybitRows]);
  const allMarketRows = useMemo<Row[]>(() => {
    const base = [...crypto, ...krakenRows, ...perpRows, ...bybitRows, ...listings, ...equityRows, ...(liveDirectRow ? [liveDirectRow] : [])];
    return hideCryptoEquities ? base.filter((row) => !isCryptoBrokerEquity(row)) : base;
  }, [crypto, krakenRows, perpRows, bybitRows, listings, equityRows, liveDirectRow, hideCryptoEquities]);
  const results = useMemo(() => rankedSearchRows(
    market === "all" ? allMarketRows :
    market === "crypto" ? [...crypto, ...krakenRows, ...bybitRows, ...listings] :
    market === "perps" ? [...perpRows, ...bybitRows] :
    alpaca(market) ? [...(direct ? [direct] : []), ...equityRows] :
    crossStockSearch ? [...equityRows, ...(liveDirectRow ? [liveDirectRow] : []), ...tokenizedEquityRows, ...listings] : [...equityRows, ...listings],
    term,
    150,
    { ...searchPreferences, enabledExchanges: sources },
    crossTickers,
    connectedApiProviders,
  ), [market, allMarketRows, crypto, krakenRows, perpRows, bybitRows, listings, equityRows, alpaca, direct, liveDirectRow, crossStockSearch, tokenizedEquityRows, term, sources, searchPreferences, crossTickers, connectedApiProviders]);

  const apiQuoteTickers = useMemo(() => {
    if (!alpacaEnabled && !twelveDataEnabled) return [] as string[];
    // Twelve Data Free (Basic) allows only 8 API credits/minute (1 credit per quoted symbol).
    // Never burn credits on an empty browse list when only Twelve Data is connected; cap search quotes to 3.
    if (!alpacaEnabled && !debounced.trim()) return [] as string[];
    const maxTickers = alpacaEnabled ? 12 : 3;
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (ticker: string) => {
      const clean = ticker.trim().toUpperCase();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      out.push(clean);
    };
    for (const row of results) {
      const prov = providerOf(row.symbol);
      if (prov !== "alpaca" && prov !== "yahoo") continue;
      if (prov === "alpaca" && !alpacaEnabled) continue;
      if (prov === "yahoo" && !twelveDataEnabled && !(alpacaEnabled && IEX_TICKER.test(tickerOf(row.symbol)))) continue;
      add(tickerOf(row.symbol));
      if (out.length >= maxTickers) break;
    }
    const upper = debounced.trim().toUpperCase();
    if (
      alpacaEnabled &&
      market !== "crypto" &&
      market !== "perps" &&
      IEX_TICKER.test(upper) &&
      !crypto.some((c) => c.base.toUpperCase() === upper && !c.canonicalBase)
    ) {
      add(upper);
    }
    return out.slice(0, maxTickers);
  }, [alpacaEnabled, twelveDataEnabled, results, debounced, market, crypto]);
  const apiQuoteKey = apiQuoteTickers.join(",");
  useEffect(() => {
    if ((!alpacaEnabled && !twelveDataEnabled) || !apiQuoteKey) return;
    const tickers = apiQuoteKey.split(",");
    const abort = new AbortController();
    const abortableFetch: typeof fetch = (input, init) =>
      fetch(input, {
        ...init,
        signal: init?.signal ? AbortSignal.any([init.signal, abort.signal]) : abort.signal,
      });
    const timer = setTimeout(() => {
      void yahooQuotes(tickers, abortableFetch)
        .then((quotes) => {
          if (abort.signal.aborted) return;
          const entries = Object.entries(quotes).filter(
            ([, q]) => typeof q?.price === "number" && Number.isFinite(q.price) && q.price > 0,
          );
          if (!entries.length) return;
          setApiQuotes((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const [ticker, q] of entries) {
              if (next[ticker] !== q.price) {
                next[ticker] = q.price;
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        })
        .catch(() => {});
    }, 80);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [alpacaEnabled, twelveDataEnabled, apiQuoteKey]);

  useEffect(() => {
    setActiveSymbol(undefined);
    if (resultsRef.current) resultsRef.current.scrollTop = 0;
  }, [query, market, category, exchange, dex, feed, searchPreferences]);

  // Preserve an explicit keyboard selection while late quotes re-sort the list.
  const selectable = useMemo(() => watchFull ? [] : results.flatMap((row, index) =>
    watchMembers?.has(row.symbol) ? [] : [index]), [results, watchFull, watchMembers]);
  const cursor = activeSymbol ? Math.max(0, selectable.findIndex(index => results[index].symbol === activeSymbol)) : 0;
  const clampedIndex = selectable[cursor] ?? -1;
  const selectedSymbol = results[clampedIndex]?.symbol;

  const scrollResultIntoView = useCallback((index: number) => {
    const el = resultsRef.current?.children[index] as HTMLElement | undefined;
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest" });
  }, []);

  useEffect(() => {
    if (activeSymbol && selectedSymbol === activeSymbol) scrollResultIntoView(clampedIndex);
  }, [activeSymbol, clampedIndex, selectedSymbol, scrollResultIntoView]);

  const allExchangesEnabled = searchPreferences.enabledExchanges.length === SEARCH_EXCHANGES.length;
  const activePriorityPreview = searchPreferences.exchangePriority
    .filter((id) => enabledExchanges.has(id))
    .slice(0, 3)
    .map((id) => searchExchangeLabel(id, true))
    .join(" → ");
  const isDefaultPriority = DEFAULT_SEARCH_EXCHANGE_PRIORITY.every(
    (id, index) => searchPreferences.exchangePriority[index] === id,
  );
  const searching = term !== debounced || (searchYahoo && debounced !== "" && remote.query !== debounced)
    || (needsPerps && perpsLoading) || (needsBybit && bybitLoading)
    || (needsSnapshots && sources.includes("binance") && loading)
    || (needsSnapshots && sources.includes("kraken") && quotesLoading && !results.length);
  const choose = (row: Row, add = target === "watchlist") => {
    if (add && (listFull || members.has(row.symbol))) return;
    if ((row.symbol.startsWith("IEX:") || row.symbol.startsWith("SIP:")) && row.name !== direct?.name) registerSymbolInfo({ symbol: row.symbol, name: row.name, exchange: row.venue, currency: "USD", type: row.type ?? "stock", delayed: row.symbol.startsWith("SIP:"), timezone: "America/New_York" });
    if (row.symbol.startsWith("YF:") && !symbolInfo(row.symbol)) {
      const wanted = row.type ?? "stock";
      registerSymbolInfo({
        symbol: row.symbol,
        name: row.name,
        exchange: row.venue,
        currency: row.quote || "USD",
        type: wanted,
        delayed: !row.realTime,
      });
    }
    if (row.symbol.startsWith("HL:") && !symbolInfo(row.symbol))
      registerSymbolInfo({
        symbol: row.symbol,
        name: row.name,
        exchange: row.venue,
        currency: "USD",
        type: "future",
        delayed: false,
      });
    setRecents(recordRecentSymbol(row.symbol));
    if (add) {
      const count = useWatchlistStore.getState().addSymbols([row.symbol], activeList?.id, addSectionIndex);
      if (count && target === "chart") {
        useChartStore.getState().toast("Zur Watchlist hinzugefügt", row.base + " · " + activeList?.name, "success");
      }
    } else {
      useChartStore.getState().set({ symbol: row.symbol });
      close();
    }
  };
  // A fast Enter should use the same turnover ranking as the settled list.
  // A manual selection, connected API real-time top hit, explicit venue or custom priority wins immediately.
  const selectedIsConnectedApi = Boolean(selectedSymbol && connectedApiProviders.includes(providerOf(selectedSymbol)));
  const beforeCatalogs = !hasQuery && market === "all" &&
    (sources.includes("hyperliquid") || sources.includes("bybit"));
  const waitingForTurnover = !venue && isDefaultPriority && !activeSymbol && !selectedIsConnectedApi && (
    beforeCatalogs || (needsPerps && perpsLoading) || (needsBybit && bybitLoading) ||
    (needsSnapshots && selectedSymbol && (
      (sources.includes("binance") && loading && providerOf(selectedSymbol) !== "binance") ||
      (quotesLoading && selectable.some(index => {
        const symbol = results[index].symbol;
        if (symbol === selectedSymbol) return false;
        const provider = providerOf(symbol);
        return (provider === "binance" || provider === "kraken") && !snapshots?.[provider].size;
      }))
    ))
  );
  // Never queue a watchlist addition when no selectable result is visible.
  const waitingForResult = term !== "" &&
    (selectedSymbol ? waitingForTurnover : target === "chart" && searching);
  const chooseHighlighted = () => {
    if (!results[clampedIndex]) return;
    if (target === "watchlist") {
      const next = selectable[cursor + 1] ?? selectable[cursor - 1];
      setActiveSymbol(results[next]?.symbol);
    }
    choose(results[clampedIndex]);
  };
  const finishEnter = useEffectEvent(() => {
    setPendingEnter(false);
    if (target === "watchlist") {
      // A different device may have updated the list while quotes loaded.
      const pending = pendingList.current;
      pendingList.current = null;
      const { activeId, lists } = useWatchlistStore.getState();
      if (!pending || pending.id !== activeId || pending.symbols !== lists.find(list => list.id === activeId)?.symbols) return;
    }
    chooseHighlighted();
  });
  useEffect(() => {
    if (!pendingEnter) return;
    if (!waitingForResult) {
      finishEnter();
      return;
    }
    const timer = setTimeout(finishEnter, 450);
    return () => clearTimeout(timer);
  }, [pendingEnter, waitingForResult]);
  const isTouchDevice =
    typeof window !== "undefined" &&
    (Boolean(window.matchMedia?.("(pointer: coarse)")?.matches) ||
      (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024));
  const shouldAutoFocusInput = Boolean(seed) || !isTouchDevice;
  const filtersChanged = !allExchangesEnabled || !isDefaultPriority;
  const resetFilters = () => {
    setPendingEnter(false);
    setVenueControlsOpen(false);
    setMarket("all");
    setCategory("All");
    setExchange("all");
    setDex("all");
    if (venue) setQuery(term);
    inputRef.current?.focus();
  };
  return (
    <Modal
      title={
        target === "watchlist"
          ? addSectionName
            ? `Zu „${addSectionName}“ hinzufügen`
            : "Zur Watchlist hinzufügen"
          : "Symbolsuche"
      }
      onClose={close}
      className="search-modal symbol-picker"
      headerAction={
        <button
          type="button"
          className="search-api-keys"
          aria-haspopup="dialog"
          aria-label="API-Keys verwalten"
          title="API-Keys für Alpaca und Twelve Data verwalten"
          onClick={() => {
            close();
            useAlpacaStore.getState().openModal((market === "stock" || market === "etf") ? (feed === "yahoo" ? "twelvedata" : "alpaca") : twelveDataEnabled && !alpacaEnabled ? "twelvedata" : "alpaca");
          }}
        >
          <KeyRound size={15} aria-hidden="true" />
          API-Keys
        </button>
      }
      initialFocusSelector={shouldAutoFocusInput ? 'input[aria-label="Symbole suchen"]' : undefined}
    >
      <div className="search-field">
        <Search size={19} />
        <input
          ref={inputRef}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          aria-label="Symbole suchen"
          aria-controls="symbol-search-results"
          aria-activedescendant={clampedIndex >= 0 ? `symbol-result-${clampedIndex}` : undefined}
          placeholder="Name oder Symbol, z. B. Apple"
          value={query}
          onBlur={() => setPendingEnter(false)}
          onChange={(e) => { setPendingEnter(false); setVenueControlsOpen(false); setQuery(e.target.value); }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if ((e.key === "ArrowDown" || e.key === "ArrowUp") && selectable.length) {
              e.preventDefault();
              setPendingEnter(false);
              const step = e.key === "ArrowDown" ? 1 : -1;
              const next = (cursor + step + selectable.length) % selectable.length;
              setActiveSymbol(results[selectable[next]].symbol);
            } else if (e.key === "Enter" && (results[clampedIndex] || waitingForResult)) {
              e.preventDefault();
              if (e.repeat || (target === "watchlist" && pendingEnter)) return;
              if (waitingForResult && !pendingEnter) {
                if (target === "watchlist" && watchSymbols) {
                  pendingList.current = { id: useWatchlistStore.getState().activeId, symbols: watchSymbols };
                }
                setPendingEnter(true);
                return;
              }
              setPendingEnter(false);
              chooseHighlighted();
            }
          }}
        />
        {query ? (
          <button
            type="button"
            className="icon-button"
            aria-label="Suche leeren"
            onMouseDown={event => event.preventDefault()}
            onClick={() => {
              inputRef.current?.focus();
              setPendingEnter(false);
              setQuery("");
              setDebounced("");
            }}
          >
            <X size={14} />
          </button>
        ) : null}
        <kbd>{pendingEnter ? "…" : "↵"}</kbd>
      </div>
      <div className="filter-tabs market-tabs" role="tablist" aria-label="Markt">
        {SEARCH_TABS.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={market === m.id}
            className={market === m.id ? "active" : ""}
            onClick={() => {
              setPendingEnter(false);
              setVenueControlsOpen(false);
              setMarket(m.id);
              if (!isTouchDevice) inputRef.current?.focus();
            }}
          >
            {m.label}
          </button>
        ))}
      </div>
      <div className="search-venue-bar">
        <button
          type="button"
          className={`search-venue-toggle${venueControlsOpen || !allExchangesEnabled || !isDefaultPriority ? " active" : ""}`}
          aria-expanded={venueControlsOpen}
          title={filtersChanged ? "Börsenpriorität: " + activePriorityPreview : "Börsen & Priorität"}
          onClick={() => setVenueControlsOpen((v) => !v)}
        >
          <SlidersHorizontal size={13} />
          <span className="search-venue-summary">
            {venueControlsOpen ? "Fertig" : allExchangesEnabled ? "Alle Börsen" : `Börsen (${enabledExchanges.size})`}
          </span>
        </button>
        {market === "all" || market === "stock" || market === "etf" ? (
          <button
            type="button"
            className={`search-venue-toggle search-venue-pill${hideCryptoEquities ? " active" : ""}`}
            aria-pressed={hideCryptoEquities}
            title="Tokenisierte Aktien & Aktien-Perps von Krypto-Brokern (Binance, Hyperliquid, Bybit, Kraken) ausblenden"
            onClick={() => {
              const next = !hideCryptoEquities;
              setHideCryptoPref(next);
              writeHideCryptoStocks(next);
            }}
          >
            {hideCryptoEquities && <Check size={14} aria-hidden="true" />}
            <span>Ohne Krypto-Aktien</span>
          </button>
        ) : null}
        {(!allExchangesEnabled || !isDefaultPriority) ? (
          <button
            type="button"
            className="search-venue-reset"
            aria-label="Börsenfilter und Priorität zurücksetzen"
            onClick={() => useWorkspaceStore.getState().resetSearchPreferences()}
          >
            <RotateCcw size={13} />
            <span>Zurücksetzen</span>
          </button>
        ) : null}
      </div>
      {!term && !venueControlsOpen && market === "all" && recents.length > 0 ? (
        <div className="search-recents" role="region" aria-label="Zuletzt gesucht">
          <span className="search-recents-label">
            <Clock size={12} aria-hidden="true" />
            <span>Zuletzt</span>
          </span>
          <div className="search-recents-chips">
            {recents.map((sym) => (
              <button
                key={sym}
                type="button"
                className="search-recent-chip"
                disabled={watchFull || watchMembers?.has(sym)}
                title={symbolInfo(sym)?.exchange ?? providerOf(sym)}
                onClick={() => {
                  setRecents(recordRecentSymbol(sym));
                  if (target === "watchlist") {
                    if (!watchFull && !watchMembers?.has(sym)) {
                      useWatchlistStore.getState().addSymbols([sym], undefined, addSectionIndex);
                    }
                  } else {
                    useChartStore.getState().set({ symbol: sym });
                    close();
                  }
                }}
              >
                <AssetBadge symbol={sym} size="xs" />
                <span>{symbolLabel(sym)}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="icon-button search-recents-clear"
            aria-label="Verlauf leeren"
            title="Verlauf leeren"
            onClick={() => {
              clearRecentSymbols();
              setRecents([]);
            }}
          >
            <X size={12} />
          </button>
        </div>
      ) : null}
      {venueControlsOpen ? (
        <div className="search-venue-panel" role="region" aria-label="Börsenfilter und Priorität">
          <div className="search-venue-section">
            <div className="search-venue-heading">
              <span>Angezeigte Börsen</span>
              {!allExchangesEnabled ? (
                <button
                  type="button"
                  className="link-button"
                  onClick={() =>
                    useWorkspaceStore.getState().setSearchPreferences({
                      enabledExchanges: [...DEFAULT_SEARCH_EXCHANGE_PRIORITY],
                    })
                  }
                >
                  Alle aktivieren
                </button>
              ) : null}
            </div>
            <div className="search-exchange-chips" role="group" aria-label="Börsen filtern">
              {SEARCH_EXCHANGES.map((ex) => {
                const active = enabledExchanges.has(ex.id);
                return (
                  <button
                    key={ex.id}
                    type="button"
                    aria-pressed={active}
                    className={`search-exchange-chip${active ? " active" : ""}`}
                    onClick={() => useWorkspaceStore.getState().toggleSearchExchange(ex.id)}
                  >
                    {ex.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="search-venue-section">
            <div className="search-venue-heading">
              <span>Priorität in Suchergebnissen</span>
              <span className="muted">{isDefaultPriority ? "Bei gleichem Umsatz" : "1 = zuerst"}</span>
            </div>
            <ol className="search-priority-list" aria-label="Börsen-Priorität">
              {searchPreferences.exchangePriority.map((id, index) => {
                const active = enabledExchanges.has(id);
                const label = searchExchangeLabel(id);
                return (
                  <li key={id} className={`search-priority-item${active ? "" : " disabled"}`}>
                    <span className="search-priority-rank mono">{index + 1}.</span>
                    <span className="search-priority-name">{label}</span>
                    <div className="search-priority-actions">
                      <button
                        type="button"
                        aria-label={`${label} nach oben`}
                        disabled={index === 0}
                        onClick={() => useWorkspaceStore.getState().moveSearchExchange(id, "up")}
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label={`${label} nach unten`}
                        disabled={index === searchPreferences.exchangePriority.length - 1}
                        onClick={() => useWorkspaceStore.getState().moveSearchExchange(id, "down")}
                      >
                        <ArrowDown size={14} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
          {target === "chart" && !term && market === "all" ? (
            <CurrentAssetVenuesStrip
              onSelect={(sym) => {
                setRecents(recordRecentSymbol(sym));
                close();
              }}
            />
          ) : null}
        </div>
      ) : null}
      {market === "perps" ? (
        <div className="filter-tabs" role="group" aria-label="Perpetual-Börsen">
          {([["all", "Alle Börsen"], [BYBIT_PERPS, "Bybit"], ["main", "Hyperliquid"], ...dexes] as [string, string][]).map(([id, label]) => (
            <button key={id} type="button" className={dex === id ? "active" : ""} onClick={() => setDex(id)}>
              {label}
            </button>
          ))}
        </div>
      ) : null}
      {(market === "stock" || market === "etf") && !noEquitySource ? (
        <div className="exchange-select">
          <label>
            <span className="exchange-select-label">Quelle</span>
            <select aria-label="Kursquelle" value={feed}
              onChange={event => { setEquityFeed(event.target.value as typeof equityFeed); setExchange("all"); }}>
              <option value="yahoo" disabled={!yahooAvailable}>Twelve Data</option>
              <option value="iex" disabled={!alpacaAvailable}>Alpaca · IEX</option>
              {target === "chart" && <option value="sip" disabled={!alpacaAvailable}>Alpaca · SIP</option>}
            </select>
          </label>
          {!alpaca(market) && (
              <label>
                <span className="exchange-select-label">Börse</span>
                <select aria-label="Börse" value={exchange} onChange={(e) => setExchange(e.target.value)}>
                  <option value="all">Alle Börsen</option>
                  {STOCK_EXCHANGES.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.label} {ex.suffix ? `(${ex.suffix})` : ""}
                    </option>
                  ))}
                </select>
              </label>
          )}
        </div>
      ) : null}
      {market === "crypto" ? (
        <div className="filter-tabs">
          {(
            [
              "All",
              "Layer 1",
              "DeFi",
              "Meme",
              "Infrastructure",
            ] as AssetCategory[]
          ).map((c) => (
            <button
              key={c}
              type="button"
              className={category === c ? "active" : ""}
              onClick={() => setCategory(c)}
            >
              {c === "All" ? "Alle Kategorien" : c}
            </button>
          ))}
        </div>
      ) : null}
      <div className="search-caption">
        <span aria-live="polite">{term ? `Treffer (${results.length})` : "Symbol / Name"}</span>
        <span className="search-market-heading">Instrument / Börse</span>
        <span>Kurs</span>
        <span aria-hidden="true" />
      </div>
      <div id="symbol-search-results" aria-busy={searching || pendingEnter} className="search-results" ref={resultsRef}>
        {results.map((s, idx) => {
          const prov = providerOf(s.symbol);
          const liveSnapshot = s.price ?? (prov === "alpaca" || prov === "yahoo" ? apiQuotes[tickerOf(s.symbol)] : undefined);
          const listed = members.has(s.symbol);
          const action = listed ? "Bereits in" : listFull ? "Watchlist voll" : "Hinzufügen zu";
          const actionLabel = `${s.base} · ${s.venue} · ${action} ${activeList?.name ?? "Watchlist"}`;
          const icon = listed ? <Check size={16} className="positive" /> : listFull ? null : <Plus size={16} />;
          const source = searchVenue(s);
          return (
            <div className="search-hit" data-target={target} key={s.symbol}>
              <button
                type="button"
                className={`symbol-result${idx === clampedIndex ? " highlighted" : ""}`}
                data-active={idx === clampedIndex ? "true" : undefined}
                id={`symbol-result-${idx}`}
                disabled={watchFull || watchMembers?.has(s.symbol)}
                onMouseMove={() => { setPendingEnter(false); setActiveSymbol(s.symbol); }}
                onClick={() => choose(s)}
              >
                <AssetBadge symbol={s.symbol} queuedIcon eager={idx < 16} />
                <span className="asset-copy">
                  <strong title={s.base}>{s.base}{s.quote && !s.base.endsWith("-" + s.quote) && <span className="muted">{s.quote}</span>}</strong>
                  {s.name !== s.base && <small title={s.name}>{s.name}</small>}
                </span>
                <span className="search-source">
                  <span className="search-kind">{instrumentLabel(s)}</span>
                  <span className="result-exchange" title={source}>{source}</span>
                </span>
                <SearchQuote symbol={s.symbol} snapshot={liveSnapshot} />
                {target === "watchlist" && <span className="search-add-icon" title={actionLabel}>{icon}</span>}
              </button>
              {target === "chart" && icon && (
                <button type="button" className="search-add-icon" title={actionLabel} aria-label={actionLabel}
                  disabled={listed || listFull}
                  onClick={() => { setPendingEnter(false); choose(s, true); }}>
                  {icon}
                </button>
              )}
            </div>
          );
        })}
        {!results.length ? (
          <div className="empty-state">
            {searchPreferences.enabledExchanges.length === 0 ? (
              <>
                <p>Keine Börsen im Filter aktiv.</p>
                <button
                  type="button"
                  className="button small"
                  onClick={() =>
                    useWorkspaceStore.getState().setSearchPreferences({
                      enabledExchanges: [...DEFAULT_SEARCH_EXCHANGE_PRIORITY],
                    })
                  }
                >
                  Alle Börsen aktivieren
                </button>
              </>
            ) : needsPerps && perpsError && market === "perps" ? (
              <>
                <span>{perpsError}</span>{" "}
                <button type="button" className="link-button" onClick={() => setPerpsRetry((n) => n + 1)}>
                  Erneut versuchen
                </button>
              </>
            ) : venue && !enabledExchanges.has(venue) ? `${searchExchangeLabel(venue)} ist im Börsenfilter deaktiviert.`
            : noEquitySource ? venue ? "Dieses Börsenpräfix passt nicht zu Aktien oder ETFs." : "Twelve Data oder Alpaca im Börsenfilter aktivieren."
            : searching ? "Suche läuft …" : `Keine Treffer für „${query.trim()}“.`}
            {!searching && enabledExchanges.size > 0 && (
              market !== "all" || venue
                ? <button className="button small" type="button" onClick={resetFilters}>Alle Märkte durchsuchen</button>
                : <button className="button small" type="button" onClick={() => { setQuery(""); inputRef.current?.focus(); }}>Neue Suche</button>
            )}
          </div>
        ) : null}
      </div>
      <div className="modal-footnote">
        {watchFull ? (
          <span role="status" className="watchlist-full">Watchlist voll. Einträge entfernen oder Liste wechseln.</span>
        ) : searching ? <span role="status">Suche läuft …</span> : (
          <>
            <span className="search-key-hint"><kbd>↑</kbd><kbd>↓</kbd> Auswählen <kbd>↵</kbd> {target === "watchlist" ? "Hinzufügen" : "Chart öffnen"}</span>
            <span className="search-list-hint">{target === "chart" ? "+ Watchlist" : "Ziel"} · {activeList?.name}</span>
          </>
        )}
        {needsBybit && bybitUnavailable && (venue === "bybit" || market === "perps" || dex === BYBIT_PERPS || !results.length) ? (
          <span role="status">
            {" "}Bybit ist vorübergehend nicht verfügbar.{" "}
            <button type="button" className="link-button" onClick={() => setBybitRetry((n) => n + 1)}>
              Erneut versuchen
            </button>
          </span>
        ) : null}
        {market === "all" && needsPerps && perpsError ? (
          <span role="status">
            {" "}{perpsError}{" "}
            <button type="button" className="link-button" onClick={() => setPerpsRetry((n) => n + 1)}>
              Erneut versuchen
            </button>
          </span>
        ) : null}
      </div>
    </Modal>
  );
}

function SearchQuote({ symbol, snapshot }: { symbol: string; snapshot?: number }) {
  const price = useChartStore((state) => {
    const quote = state.quotes[symbol];
    return quote?.simulated ? undefined : quote?.price;
  }) ?? snapshot;
  return <span className="mono">{price === undefined ? "—" : formatPrice(price)}</span>;
}
