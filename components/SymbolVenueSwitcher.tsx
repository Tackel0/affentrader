"use client";
import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, Link2, RefreshCw } from "lucide-react";
import { useDismiss } from "./WorkspaceMenus";
import { AssetBadge } from "./ui";
import { useChartStore } from "@/stores/useChartStore";
import { useAlpacaStore } from "@/stores/useAlpacaStore";
import { loadSymbolCatalog } from "@/hooks/useSymbolCatalog";
import { hyperliquidCatalog } from "@/hooks/useHyperliquidCatalog";
import { loadBybitCatalog } from "@/lib/market/bybitClient";
import { searchMarketSnapshots } from "@/lib/market/searchMarketSnapshots";
import { yahooSearch } from "@/lib/market/yahooClient";
import { resolveAssetIconKey, resolveTokenizedEquityTicker } from "@/lib/assetIcon";
import { canonicalAssetDisplayName, expandSearchAliases } from "@/lib/market/symbolAliases";
import { symbolToBookmarkPath } from "@/lib/market/symbolRoute";
import { formatPrice } from "@/lib/symbols";
import {
  bybitSymbol,
  iexSymbol,
  IEX_TICKER,
  providerOf,
  registerSymbolInfo,
  symbolInfo,
  symbolLabel,
  tickerOf,
  yahooSymbol,
} from "@/lib/symbolId";

export interface VenueOption {
  symbol: string;
  ticker: string;
  venue: string;
  badge: "Live" | "Delayed";
  price?: number;
  turnover?: number;
}

const DEFAULT_KRAKEN_BASES = new Map<string, string>([
  ["BTC", "KRK:BTC/USD"],
  ["ETH", "KRK:ETH/USD"],
  ["SOL", "KRK:SOL/USD"],
]);

/** Resolve short venue tag shown directly in the compact toolbar pill (e.g. "Binance", "HL · XYZ", "Yahoo", "Bybit"). */
export function compactVenueLabel(symbol: string): string {
  const provider = providerOf(symbol);
  if (provider === "hyperliquid") {
    const raw = tickerOf(symbol);
    const colon = raw.indexOf(":");
    if (colon >= 0) return `HL · ${raw.slice(0, colon).toUpperCase()}`;
    return "Hyperliquid";
  }
  if (provider === "binance") {
    const base = symbol.replace(/(?:USDT|USDC|FDUSD|USD)$/i, "");
    return resolveTokenizedEquityTicker(base, "binance") ? "Binance · Token" : "Binance";
  }
  if (provider === "bybit") return "Bybit";
  if (provider === "kraken") return "Kraken";
  if (provider === "alpaca") return symbol.startsWith("SIP:") ? "Alpaca · SIP" : "Alpaca · IEX";
  const ex = symbolInfo(symbol)?.exchange?.split("·")[0]?.trim();
  return ex && ex.length <= 12 ? ex : "Yahoo";
}

/** Resolve the canonical asset identity for cross-venue discovery (e.g. NVDABUSDT / HL:xyz:NVDA / YF:NVD.DE -> { category: "equity", code: "NVDA" }). */
export function resolveCanonicalAssetForSwitch(symbol: string): { category: string; code: string } {
  const icon = resolveAssetIconKey(symbol);
  let code = icon.code.toUpperCase();
  // Map regional Yahoo tickers like NVD.DE back to primary US canonical ticker NVDA via alias registry
  if (icon.category === "equity" && icon.suffix) {
    const expanded = expandSearchAliases(code);
    if (expanded.canonicalTickers.length > 0) {
      code = expanded.canonicalTickers[0];
    }
  }
  return { category: icon.category, code };
}

export function useAssetVenues(symbol: string, enabled: boolean) {
  const alpacaEnabled = useAlpacaStore((s) => s.enabled);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<VenueOption[]>([]);

  const canonical = useMemo(() => resolveCanonicalAssetForSwitch(symbol), [symbol]);
  const displayName = canonicalAssetDisplayName(canonical.code) ?? canonical.code;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setLoading(true);
    const { category, code } = canonical;

    const loadAll = async () => {
      const found = new Map<string, VenueOption>();
      const addOption = (opt: VenueOption) => {
        const prev = found.get(opt.symbol);
        if (!prev || (opt.price !== undefined && prev.price === undefined)) {
          found.set(opt.symbol, opt);
        }
      };

      // Always include the currently active symbol so the user has clear orientation
      const currentQuote = useChartStore.getState().quotes[symbol];
      addOption({
        symbol,
        ticker: symbolLabel(symbol),
        venue: compactVenueLabel(symbol),
        badge: providerOf(symbol) === "yahoo" ? "Delayed" : "Live",
        price: currentQuote && !currentQuote.simulated ? currentQuote.price : undefined,
      });

      const queryYahoo = category === "equity" || category === "forex" || category === "commodity";
      const [binanceList, hlList, bybitList, snaps, yahooHits] = await Promise.all([
        loadSymbolCatalog().catch(() => []),
        hyperliquidCatalog().catch(() => []),
        loadBybitCatalog().catch(() => []),
        searchMarketSnapshots().catch(() => undefined),
        queryYahoo
          ? yahooSearch(displayName !== code ? displayName : code).catch(() => [])
          : Promise.resolve([]),
      ]);
      if (cancelled) return;

      // 1. Binance Spot & Tokenized Stocks (*B/*X/*ON)
      for (const item of binanceList) {
        const key = resolveAssetIconKey(item.symbol);
        if (key.category === category && key.code === code) {
          const isTokenized = Boolean(resolveTokenizedEquityTicker(item.base, "binance"));
          const snap = snaps?.binance.get(item.symbol);
          addOption({
            symbol: item.symbol,
            ticker: `${item.base}/USDT`,
            venue: isTokenized ? "Binance · Tokenized" : "Binance · Spot",
            badge: "Live",
            price: snap?.price,
            turnover: snap?.turnover,
          });
        }
      }

      // 2. Hyperliquid Main & Builder DEX Perpetuals
      for (const a of hlList) {
        const key = resolveAssetIconKey(a.symbol);
        if (key.category === category && key.code === code) {
          addOption({
            symbol: a.symbol,
            ticker: `${a.name} · USD`,
            venue: a.dex ? `Hyperliquid · ${a.dexName}` : "Hyperliquid · Perp",
            badge: "Live",
            price: a.mark,
            turnover: a.volume,
          });
        }
      }

      // 3. Bybit Linear Perp & Spot / Tokenized (*X)
      for (const entry of bybitList) {
        const sym = bybitSymbol(entry.category, entry.ticker.pair);
        const key = resolveAssetIconKey(sym);
        if (key.category === category && key.code === code) {
          const base = entry.ticker.pair.replace(/(?:USDT|USDC)$/i, "");
          const isTok = Boolean(resolveTokenizedEquityTicker(base, "bybit"));
          addOption({
            symbol: sym,
            ticker: entry.ticker.pair,
            venue: entry.category === "linear" ? "Bybit · Perp" : isTok ? "Bybit · Tokenized" : "Bybit · Spot",
            badge: "Live",
            price: entry.ticker.price,
            turnover: entry.ticker.turnover,
          });
        }
      }

      // 4. Kraken Spot & Tokenized (*X)
      const krakenPairs = new Set<string>(snaps?.kraken.keys() ?? []);
      const defaultKrk = DEFAULT_KRAKEN_BASES.get(code);
      if (defaultKrk) krakenPairs.add(defaultKrk.slice(4));
      for (const pair of krakenPairs) {
        const sym = `KRK:${pair}`;
        const key = resolveAssetIconKey(sym);
        if (key.category === category && key.code === code) {
          const base = pair.split("/")[0] ?? pair;
          const isTok = Boolean(resolveTokenizedEquityTicker(base, "kraken"));
          const snap = snaps?.kraken.get(pair);
          addOption({
            symbol: sym,
            ticker: pair,
            venue: isTok ? "Kraken · Tokenized" : "Kraken · Spot",
            badge: "Live",
            price: snap?.price,
            turnover: snap?.turnover,
          });
        }
      }

      // 5. Yahoo Finance primary + regional listings (e.g. NASDAQ NVDA, XETRA NVD.DE)
      if (category === "equity") {
        const primaryYf = yahooSymbol(code.replace(/\./g, "-"));
        addOption({
          symbol: primaryYf,
          ticker: code,
          venue: "Yahoo Finance · US",
          badge: "Delayed",
        });
        for (const hit of yahooHits) {
          if (hit.type !== "stock" && hit.type !== "etf") continue;
          const sym = yahooSymbol(hit.symbol);
          const stem = hit.symbol.replace(/\.[A-Z]{1,4}$/i, "").toUpperCase();
          const hitMatches =
            stem === code ||
            hit.name.toLowerCase().includes(displayName.toLowerCase());
          if (!hitMatches) continue;
          addOption({
            symbol: sym,
            ticker: hit.symbol,
            venue: `${hit.exchange || "Yahoo"} · Yahoo`,
            badge: "Delayed",
          });
        }
        if (alpacaEnabled && IEX_TICKER.test(code)) {
          addOption({
            symbol: iexSymbol(code),
            ticker: code,
            venue: "Alpaca · IEX",
            badge: "Live",
          });
        }
      } else if (queryYahoo) {
        for (const hit of yahooHits.slice(0, 6)) {
          const sym = yahooSymbol(hit.symbol);
          addOption({
            symbol: sym,
            ticker: hit.symbol,
            venue: `${hit.exchange || "Yahoo"} · Yahoo`,
            badge: "Delayed",
          });
        }
      }

      const sorted = [...found.values()].sort((a, b) => {
        if (a.symbol === symbol) return -1;
        if (b.symbol === symbol) return 1;
        if (a.badge !== b.badge) return a.badge === "Live" ? -1 : 1;
        return (b.turnover ?? -1) - (a.turnover ?? -1);
      });
      setOptions(sorted.slice(0, 12));
      setLoading(false);
    };

    void loadAll();
    return () => {
      cancelled = true;
    };
  }, [enabled, canonical, displayName, symbol, alpacaEnabled]);

  return { options, loading, displayName, canonical };
}

export function selectAssetVenue(opt: VenueOption, displayName: string) {
  if (opt.symbol.startsWith("YF:") && !symbolInfo(opt.symbol)) {
    registerSymbolInfo({
      symbol: opt.symbol,
      name: displayName,
      exchange: opt.venue,
      currency: "USD",
      type: "stock",
      delayed: true,
    });
  }
  if (opt.symbol.startsWith("HL:") && !symbolInfo(opt.symbol)) {
    registerSymbolInfo({
      symbol: opt.symbol,
      name: `${displayName} · Perpetual`,
      exchange: opt.venue,
      currency: "USD",
      type: "future",
      delayed: false,
    });
  }
  useChartStore.getState().set({ symbol: opt.symbol });
}

/**
 * Horizontal touch-friendly venue switcher for the currently active chart asset,
 * rendered inside SymbolSearch so mobile & tablet users get the exact same
 * cross-exchange venue switching as the desktop toolbar pill.
 */
export function CurrentAssetVenuesStrip({
  onSelect,
}: {
  onSelect?: (symbol: string) => void;
}) {
  const symbol = useChartStore((s) => s.symbol);
  const quotes = useChartStore((s) => s.quotes);
  const { options, loading, displayName } = useAssetVenues(symbol, true);

  if (!loading && options.length <= 1) return null;

  return (
    <div className="search-asset-venues" role="region" aria-label={`Börsen für ${displayName}`}>
      <div className="search-asset-venues-head">
        <span className="search-asset-venues-title">
          <AssetBadge symbol={symbol} size="xs" />
          <strong>Börsen für {displayName}</strong>
          <small className="muted">({options.length})</small>
        </span>
        {loading ? <RefreshCw size={12} className="spin muted" aria-hidden="true" /> : null}
      </div>
      <div className="search-asset-venues-strip" role="listbox" aria-label={`Verfügbare Börsen für ${displayName}`}>
        {options.map((opt) => {
          const active = opt.symbol === symbol;
          const liveQuote = quotes[opt.symbol];
          const price = liveQuote && !liveQuote.simulated ? liveQuote.price : opt.price;
          return (
            <button
              key={opt.symbol}
              type="button"
              role="option"
              aria-selected={active}
              className={`search-asset-venue-chip${active ? " active" : ""}`}
              onClick={() => {
                selectAssetVenue(opt, displayName);
                onSelect?.(opt.symbol);
              }}
            >
              <span className="search-asset-venue-top">
                <strong>{opt.venue}</strong>
                {active ? <Check size={12} className="positive" aria-hidden="true" /> : null}
              </span>
              <span className="search-asset-venue-sub mono">
                <span>{opt.ticker}</span>
                {price !== undefined ? <span>· {formatPrice(price)}</span> : null}
                <span className={`venue-badge ${opt.badge === "Live" ? "live" : "delayed"}`}>{opt.badge}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function SymbolVenueSwitcher() {
  const symbol = useChartStore((s) => s.symbol);
  const quotes = useChartStore((s) => s.quotes);
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));

  const { options, loading, displayName } = useAssetVenues(symbol, open);

  const selectVenue = (opt: VenueOption) => {
    selectAssetVenue(opt, displayName);
    setOpen(false);
  };

  const pillLabel = compactVenueLabel(symbol);

  return (
    <div ref={ref} className="toolbar-popover-host venue-switcher-host">
      <button
        type="button"
        className={`toolbar-button venue-switcher-button${open ? " active" : ""}`}
        aria-label={`Quelle wechseln (${pillLabel})`}
        title={`Gleiches Asset auf anderer Börse öffnen (${displayName})`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{pillLabel}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open ? (
        <div className="tv-popover venue-switcher-popover" role="dialog" aria-label={`Quellen für ${displayName}`}>
          <div className="venue-switcher-head">
            <div>
              <strong>{displayName}</strong>
              <span className="muted"> · Quelle wechseln</span>
            </div>
            {loading ? <RefreshCw size={12} className="spin" aria-hidden="true" /> : null}
          </div>
          <div className="venue-switcher-list" role="listbox" aria-label="Verfügbare Börsen">
            {options.map((opt) => {
              const active = opt.symbol === symbol;
              const liveQuote = quotes[opt.symbol];
              const price = liveQuote && !liveQuote.simulated ? liveQuote.price : opt.price;
              return (
                <button
                  key={opt.symbol}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`venue-switcher-item${active ? " active" : ""}`}
                  onClick={() => selectVenue(opt)}
                >
                  <AssetBadge symbol={opt.symbol} size="xs" />
                  <span className="venue-switcher-copy">
                    <strong>{opt.venue}</strong>
                    <small className="mono">{opt.ticker}</small>
                  </span>
                  <span className="venue-switcher-right">
                    {price !== undefined ? <span className="mono">{formatPrice(price)}</span> : null}
                    <span className={`venue-badge ${opt.badge === "Live" ? "live" : "delayed"}`}>{opt.badge}</span>
                    {active ? <Check size={14} className="positive" aria-hidden="true" /> : null}
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="venue-switcher-bookmark"
            onClick={() => {
              const path = symbolToBookmarkPath(symbol);
              const full = typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
              void navigator.clipboard?.writeText(full).then(
                () => useChartStore.getState().toast("Bookmark-URL kopiert", full, "success"),
                () => useChartStore.getState().toast("Bookmark-URL", full, "info"),
              );
              setOpen(false);
            }}
          >
            <Link2 size={13} aria-hidden="true" />
            <span>Bookmark-Link kopieren</span>
            <code className="mono">{symbolToBookmarkPath(symbol)}</code>
          </button>
        </div>
      ) : null}
    </div>
  );
}
