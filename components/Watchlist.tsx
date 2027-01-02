"use client";
import {currentPriceAlertDraft} from "@/lib/alerts/priceDraft";
import { SymbolPriceTrend } from "./SymbolPriceTrend";
import { ToolbarNotice } from "./ToolbarNotice";
import type { ToolbarNoticeConfig } from "@/lib/server/toolbarNotice";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useShallow } from "zustand/react/shallow";
import {
  ChevronDown,
  ChevronUp,
  Plus,
  MoreHorizontal,
  X,
  ArrowUpRight,
  ArrowDownRight,
  Pencil,
  Trash2,
  ListPlus,
  Flag,
  Copy,
  Upload,
  Download,
  Columns3,
  Search,
  ArrowDownUp,
  Heading,
  Activity,
  RefreshCw,
} from "lucide-react";
import { useWatchlistStore } from "@/stores/useWatchlistStore";
import { useChartStore } from "@/stores/useChartStore";
import { useAlpacaStore } from "@/stores/useAlpacaStore";
import { getSymbol, formatPrice, formatVolume, describeSymbol } from "@/lib/symbols";
import { quotePriceLabel } from "@/lib/market/hyperliquidQuotes";
import {
  COLUMN_LABELS,
  FLAG_COLORS,
  FLAG_ORDER,
  isSection,
  MAX_LISTS,
  MAX_LIST_SYMBOLS,
  sectionName,
  serializeWatchlist,
  sortEntries,
  watchlistCsv,
  type SortSpec,
  type WatchColumn,
} from "@/lib/watchlist";
import { useTwelveDataStore } from "@/stores/useTwelveDataStore";
import { LIQUID_MARKETS_ID, LIQUID_MARKETS_NAME, LIQUID_MARKETS_SIZE, liquidMarketListing } from "@/lib/watchlistPresets";
import { loadSymbolCatalog } from "@/hooks/useSymbolCatalog";
import { hyperliquidCatalog } from "@/hooks/useHyperliquidCatalog";
import { loadBybitCatalog } from "@/lib/market/bybitClient";
import { binanceEquity } from "@/lib/market/binanceEquities";
import { registerSymbolInfo, symbolInfo } from "@/lib/symbolId";
import { downloadFile } from "@/lib/files";
import type { Quote, WatchFlag } from "@/types/trading";
import { AssetBadge, IconButton, Modal, Sparkline } from "./ui";
import { useDismiss } from "./WorkspaceMenus";
import { baseVolume, notionalVolume, periodLabel, quoteRange, rangeDescription } from "@/lib/market/quoteMetrics";
import { useQuoteRanges } from "@/hooks/useQuoteRanges";
import { useOptionsFlow } from "@/hooks/useOptionsFlow";
import { useUsCloseReference } from "@/hooks/useUsCloseReference";
import { changeSinceUsClose, formatUsCloseAnchor } from "@/lib/market/usMarketClose";
import { optionsBiasLabels, optionsFlowTicker, type OptionsFlowSummary } from "@/lib/market/optionsFlow";

const DESKTOP_ROW = 30;
const TOUCH_ROW = 40;
const MAX_VIEW = 396;
const EMPTY_FLAGS: Record<string, WatchFlag> = {};
const EMPTY_QUOTES: Record<string, Quote> = {};
const openSymbol = (symbol: string) => {
  const listing = liquidMarketListing(symbol);
  if (listing && !symbolInfo(symbol)) registerSymbolInfo(listing);
  useChartStore.getState().set({ symbol });
};
const COLUMN_WIDTH: Record<WatchColumn, number> = {
  last: 68,
  change: 57,
  changePercent: 55,
  usClosePercent: 68,
  high: 78,
  low: 78,
  volume: 70,
  quoteVolume: 76,
  range: 64,
  trend: 54,
};

function formatCompactDelta(change: number): string {
  const abs = Math.abs(change);
  const sign = change >= 0 ? "+" : "-";
  if (abs > 0 && abs < 0.01) {
    return `${sign}${abs.toFixed(abs < 0.001 ? 5 : 4)}`;
  }
  return `${change >= 0 ? "+" : ""}${formatPrice(change)}`;
}

function Cell({
  column,
  quote,
  usClosePrice,
  usCloseAnchor,
}: {
  column: WatchColumn;
  quote?: Quote;
  usClosePrice?: number;
  usCloseAnchor?: string;
}) {
  if (!quote) return <span className="watch-cell muted">—</span>;
  const range = quoteRange(quote), volume = baseVolume(quote), notional = notionalVolume(quote);
  switch (column) {
    case "last":
      return (
        <span
          className={`watch-cell mono ${quote.price !== quote.previous ? (quote.price > quote.previous ? "pulse-up" : "pulse-down") : ""}`}
        >
          {formatPrice(quote.price)}
          {quote.priceBasis === "mid" || quote.priceBasis === "mark" ? <small className="quote-price-basis">{quote.priceBasis}</small> : null}
        </span>
      );
    case "change":
      if (!Number.isFinite(quote.change)) return <span className="watch-cell muted">—</span>;
      return (
        <span className={`watch-cell mono ${quote.change >= 0 ? "positive" : "negative"}`}>
          {formatCompactDelta(quote.change)}
        </span>
      );
    case "changePercent":
      if (!Number.isFinite(quote.changePercent)) return <span className="watch-cell muted">—</span>;
      return (
        <span className={`watch-cell mono ${quote.changePercent >= 0 ? "positive" : "negative"}`}>
          {quote.changePercent >= 0 ? "+" : ""}
          {quote.changePercent.toFixed(2)}%
        </span>
      );
    case "usClosePercent": {
      const moved = changeSinceUsClose(quote.price, usClosePrice);
      if (!moved) return <span className="watch-cell muted" title={usCloseAnchor ? `Warte auf ${usCloseAnchor}` : undefined}>—</span>;
      return (
        <span
          className={`watch-cell mono ${moved.changePercent >= 0 ? "positive" : "negative"}`}
          title={`${usCloseAnchor ?? "US-Close"}: ${formatPrice(usClosePrice!)}`}
        >
          {moved.changePercent >= 0 ? "+" : ""}
          {moved.changePercent.toFixed(2)}%
        </span>
      );
    }
    case "high":
      return <span className="watch-cell mono" title={rangeDescription(quote)}>{range.high === null ? "—" : formatPrice(range.high)}</span>;
    case "low":
      return <span className="watch-cell mono" title={rangeDescription(quote)}>{range.low === null ? "—" : formatPrice(range.low)}</span>;
    case "volume":
      return <span className="watch-cell mono" title={`${periodLabel(quote.metrics?.volume.period)} base volume`}>{volume === null ? "—" : formatVolume(volume)}</span>;
    case "quoteVolume":
      return <span className="watch-cell mono" title={`${periodLabel(quote.metrics?.volume.period)} turnover (${quote.metrics?.volume.currency ?? ""})`}>{notional === null ? "—" : formatVolume(notional)}</span>;
    case "range": {
      if (range.high === null || range.low === null) return <span className="watch-cell muted" title={rangeDescription(quote)}>—</span>;
      const pct = range.high > range.low ? ((quote.price - range.low) / (range.high - range.low)) * 100 : 50;
      return (
        <span className="watch-cell range-cell" title={`${pct.toFixed(0)}% · ${rangeDescription(quote)}`}>
          <i style={{ left: `${Math.max(0, Math.min(100, pct))}%` }} />
        </span>
      );
    }
    case "trend":
      return (
        <span className="watch-cell">
          <Sparkline values={quote.history} positive={quote.changePercent >= 0} width={46} height={17} />
        </span>
      );
  }
}

interface RowProps {
  symbol: string;
  optionsFlow?: OptionsFlowSummary;
  optionsStatus?: string;
  usClosePrice?: number;
  usCloseAnchor?: string;
  columns: WatchColumn[];
  rowHeight: number;
  flag?: WatchFlag;
  active: boolean;
  selected: boolean;
  showActions: boolean;
  editMode: boolean;
  draggable: boolean;
  onSelect: (symbol: string, event: React.MouseEvent) => void;
  onOpen: (symbol: string) => void;
  onFlag: (symbol: string, anchor: HTMLElement) => void;
  onRemove: (symbol: string) => void;
  onDrop: (from: string, to: string) => void;
  onDragEnd?: () => void;
}

const SymbolRow = memo(function SymbolRow({
  symbol,
  optionsFlow,
  optionsStatus,
  usClosePrice,
  usCloseAnchor,
  columns,
  rowHeight,
  flag,
  active,
  selected,
  showActions,
  editMode,
  draggable,
  onSelect,
  onOpen,
  onFlag,
  onRemove,
  onDrop,
  onDragEnd,
}: RowProps) {
  const quote = useChartStore((s) => s.quotes[symbol]);
  const asset = getSymbol(symbol);
  const listing = liquidMarketListing(symbol);
  const label = listing?.type === "future" ? listing.name : asset.base;
  const activate = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (editMode || event.ctrlKey || event.metaKey || event.shiftKey) onSelect(symbol, event);
    else onOpen(symbol);
  };
  const flowLabel = optionsFlow ? optionsBiasLabels[optionsFlow.bias] : optionsStatus;
  return (
    <div
      className={`watchlist-row dynamic ${active ? "selected" : ""} ${selected ? "multi" : ""}`}
      style={{ height: rowHeight,
        borderLeftColor: !showActions && flag ? FLAG_COLORS[flag] : undefined }}
      draggable={draggable}
      onDragStart={(e) => e.dataTransfer.setData("text/plain", symbol)}
      onDragEnd={onDragEnd}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onDrop(e.dataTransfer.getData("text/plain"), symbol);
      }}
    >
      <div className="watchlist-instrument">
        {showActions && <button
          type="button"
          className="watchlist-flag"
          aria-label={flag ? `Flag: ${flag}` : "Set flag"}
          onClick={(e) => onFlag(symbol, e.currentTarget)}
        ><span className="flag-dot" aria-hidden="true" style={flag ? { background: FLAG_COLORS[flag], borderColor: FLAG_COLORS[flag] } : undefined} /></button>}
        <button
          className="watchlist-asset"
          aria-keyshortcuts="ArrowUp ArrowDown PageUp PageDown Home End"
          aria-label={listing ? [label, listing.exchange, flowLabel].filter(Boolean).join(" · ") : undefined}
          title={listing ? `${listing.name} · ${listing.exchange} · ${listing.delayed ? "Twelve Data / Alpaca (BYOK)" : "Live-Feed"}` : undefined}
          onClick={activate}
        >
          <AssetBadge symbol={symbol} queuedIcon />
          <span>
            <strong>{label}</strong>
            <small className={optionsStatus || optionsFlow ? "watch-flow" : listing ? "watch-venue" : undefined} data-bias={optionsFlow?.bias}
              title={optionsFlow ? `${optionsBiasLabels[optionsFlow.bias]} · ${optionsFlow.classified} Ausführungen · OPRA · ${new Date(optionsFlow.asOf).toLocaleString("de-DE")}` : optionsStatus}>
              {optionsFlow?.bias === "bullish" ? "↑ Bullisch" :
                optionsFlow?.bias === "bearish" ? "↓ Bärisch" :
                optionsFlow?.bias === "balanced" ? "↔ Gemischt" :
                optionsStatus || optionsFlow ? "Flow —" : listing?.exchange ?? describeSymbol(symbol).quote}
            </small>
          </span>
        </button>
      </div>
      {columns.map((c) => (
        <button key={c} className="watch-cell-button" tabIndex={-1} title={c === "last" && quote ? `${formatPrice(quote.price)} · ${quotePriceLabel(quote)} · ${new Date(quote.time).toISOString()}` : undefined} onClick={activate}>
          <Cell column={c} quote={quote} usClosePrice={usClosePrice} usCloseAnchor={usCloseAnchor} />
        </button>
      ))}
      {showActions && <button className="row-remove" aria-label={`Remove ${asset.base}`} title="Remove symbol" onClick={() => onRemove(symbol)}>
        <X size={11} />
      </button>}
    </div>
  );
});

// The resizable watchlist sheet clips absolute menus before the viewport edge.
function useWatchlistMenu(open: boolean, close: () => void) {
  const ref = useDismiss(open, close);
  useLayoutEffect(() => {
    const menu = ref.current?.querySelector<HTMLElement>(".dropdown");
    const sidebar = menu?.closest<HTMLElement>(".right-sidebar");
    if (!open || !menu || !sidebar) return;
    const fit = () => {
      const bottom = Math.min(window.innerHeight, sidebar.getBoundingClientRect().bottom);
      const available = Math.max(0, bottom - menu.getBoundingClientRect().top - 8);
      menu.style.setProperty("--watchlist-menu-space", `${available}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(sidebar);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [open, ref]);
  return ref;
}

function ListMenu({
  onImport,
  onRename,
  onCreate,
  onAddSection,
  onSyncVenues,
}: {
  onImport: () => void;
  onRename: () => void;
  onCreate: () => void;
  onAddSection: () => void;
  onSyncVenues: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useWatchlistMenu(open, () => setOpen(false));
  return (
    <div ref={ref} className="watchlist-more">
      <IconButton label="Watchlist options" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)}>
        <MoreHorizontal size={18} />
      </IconButton>
      {open ? (
        <ListMenuBody
          onClose={() => setOpen(false)}
          onImport={onImport}
          onRename={onRename}
          onCreate={onCreate}
          onAddSection={onAddSection}
          onSyncVenues={onSyncVenues}
        />
      ) : null}
    </div>
  );
}

function ListMenuBody({
  onClose,
  onImport,
  onRename,
  onCreate,
  onAddSection,
  onSyncVenues,
}: {
  onClose: () => void;
  onImport: () => void;
  onRename: () => void;
  onCreate: () => void;
  onAddSection: () => void;
  onSyncVenues: () => void;
}) {
  const store = useWatchlistStore();
  const [confirmAction, setConfirmAction] = useState<"delete" | "clear" | null>(null);
  const active = store.lists.find((l) => l.id === store.activeId) ?? store.lists[0];
  const full = store.lists.length >= MAX_LISTS;
  const limitHint = full ? `Watchlist limit reached (${MAX_LISTS})` : undefined;
  const slug = active.name.replace(/[^a-z0-9-]+/gi, "-").toLowerCase();
  const close = (fn: () => void) => () => {
    fn();
    onClose();
  };
  return (
    <div className="dropdown watchlist-more-menu" role="menu">
      <button type="button" disabled={full} title={limitHint} onClick={close(onCreate)}>
        <ListPlus size={14} />
        Create watchlist
      </button>
      <button type="button" onClick={close(onRename)}>
        <Pencil size={14} />
        Rename watchlist
      </button>
      <button type="button" disabled={full} title={limitHint} onClick={close(() => store.duplicate(active.id))}>
        <Copy size={14} />
        Make a copy
      </button>
      <button
        type="button"
        disabled={store.lists.length < 2}
        className={confirmAction === "delete" ? "negative" : undefined}
        onClick={() => {
          if (confirmAction !== "delete") {
            setConfirmAction("delete");
            return;
          }
          store.remove(active.id);
          onClose();
        }}
      >
        <Trash2 size={14} />
        {confirmAction === "delete" ? "Confirm delete?" : "Delete watchlist"}
      </button>
      <button
        type="button"
        className={confirmAction === "clear" ? "negative" : undefined}
        onClick={() => {
          if (confirmAction !== "clear") {
            setConfirmAction("clear");
            return;
          }
          store.clear(active.id);
          onClose();
        }}
      >
        <X size={14} />
        {confirmAction === "clear" ? "Confirm clear?" : "Clear list"}
      </button>
      <hr />
      <button type="button" onClick={close(onSyncVenues)}>
        <RefreshCw size={14} />
        Kurse abgleichen
      </button>
      <button type="button" onClick={close(onAddSection)}>
        <Heading size={14} />
        Add section
      </button>
      <button type="button" onClick={close(onImport)}>
        <Upload size={14} />
        Import list…
      </button>
      <button
        type="button"
        onClick={close(() =>
          downloadFile(`${slug}.txt`, serializeWatchlist(active.symbols), "text/plain"),
        )}
      >
        <Download size={14} />
        Export as text
      </button>
      <button
        type="button"
        onClick={close(() =>
          downloadFile(`${slug}.csv`, watchlistCsv(active.symbols, useChartStore.getState().quotes, active.flags), "text/csv"),
        )}
      >
        <Download size={14} />
        Export as CSV
      </button>
    </div>
  );
}

function ColumnMenu() {
  const sort = useWatchlistStore((s) => s.sort);
  const sortLabel = sort?.column === "symbol" ? "Symbol" : sort?.column === "flag" ? "Flag" : sort && COLUMN_LABELS[sort.column];
  const columns = useWatchlistStore((s) => s.columns);
  const [open, setOpen] = useState(false);
  const ref = useWatchlistMenu(open, () => setOpen(false));
  return (
    <div ref={ref} className="watchlist-more">
      <IconButton label="Choose columns" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Columns3 size={16} />
      </IconButton>
      {open ? (
        <div className="dropdown watchlist-more-menu">
          {sort && (
            <button type="button" onClick={() => useWatchlistStore.getState().setSort(null)}>
              <ArrowDownUp size={14} />
              Clear sort · {sortLabel} {sort.direction === "desc" ? "↓" : "↑"}
            </button>
          )}
          <div className="popover-label">Columns</div>
          {(Object.keys(COLUMN_LABELS) as WatchColumn[]).map((c) => (
            <label key={c} className="sync-option">
              <span>{COLUMN_LABELS[c]}</span>
              <input
                type="checkbox"
                checked={columns.includes(c)}
                onChange={(e) =>
                  useWatchlistStore
                    .getState()
                    .setColumns(
                      e.target.checked
                        ? (Object.keys(COLUMN_LABELS) as WatchColumn[]).filter((x) => x === c || columns.includes(x))
                        : columns.filter((x) => x !== c),
                    )
                }
              />
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"append" | "replace" | "new">("append");
  const [name, setName] = useState("Imported list");
  const [result, setResult] = useState("");
  const [reading, setReading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  return (
    <Modal title="Import watchlist" onClose={onClose} className="small-modal watchlist-import">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const outcome = useWatchlistStore.getState().importText(text, { mode, name });
          if (outcome.reason) {
            setResult({
              empty: "No symbols recognized. Check the input and try again.",
              duplicate: "All recognized symbols are already in this watchlist.",
              full: "No room for more entries. Try a new watchlist.",
              "list-limit": "Watchlist limit reached. Choose an existing list.",
            }[outcome.reason]);
            return;
          }
          const count = outcome.added;
          useChartStore.getState().toast(
            outcome.truncated ? "Watchlist partially imported" : "Watchlist imported",
            `${count} symbol${count === 1 ? "" : "s"}${outcome.rejected.length ? ` · ${outcome.rejected.length} not recognized` : ""}${outcome.truncated ? " · list full" : ""}`,
            "success",
          );
          onClose();
        }}
      >
        <div className="form-body">
          <label>
            Symbols (one per line, comma or space separated; a CSV with a symbol column also works)
            <textarea
              aria-label="Symbols to import"
              rows={8}
              value={text}
              placeholder={"BTCUSDT\nETHUSDT\n###Layer 1\nSOL, AVAX, DOT"}
              disabled={reading}
              onChange={(e) => { setResult(""); setText(e.target.value); }}
            />
          </label>
          <div className="import-actions">
            <button type="button" className="button small" disabled={reading} onClick={() => file.current?.click()}>
              <Upload size={12} /> Choose file
            </button>
            <input
              hidden
              ref={file}
              type="file"
              accept=".txt,.csv,text/plain,text/csv"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                setText("");
                if (f.size >= 2_000_000) {
                  setResult("Choose a file smaller than 2 MB.");
                  return;
                }
                setResult("");
                setReading(true);
                try {
                  setText(await f.text());
                } catch {
                  setResult("Could not read this file. Try another file or paste symbols.");
                } finally {
                  setReading(false);
                }
              }}
            />
          </div>
          <label>
            Add to
            <select value={mode} onChange={(e) => { setResult(""); setMode(e.target.value as typeof mode); }}>
              <option value="append">End of this watchlist</option>
              <option value="replace">Replace this watchlist</option>
              <option value="new">A new watchlist</option>
            </select>
          </label>
          {mode === "new" ? (
            <label>
              New watchlist name
              <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </label>
          ) : null}
          {result ? <p role="alert" className="error-message">{result}</p> : null}
        </div>
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" disabled={reading || !text.trim()}>
            Import
          </button>
        </div>
      </form>
    </Modal>
  );
}

const SymbolDetail = memo(function SymbolDetail({
  symbol,
  onOpenAlert,
}: {
  symbol: string;
  onOpenAlert?: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const quote = useChartStore((s) => s.quotes[symbol]);
  const usClose = useUsCloseReference([symbol], true);
  const usClosePrice = usClose.prices[symbol];
  const usCloseMove = changeSinceUsClose(quote?.price, usClosePrice);
  const usCloseLabel = formatUsCloseAnchor(usClose.closeMs);
  const asset = getSymbol(symbol), about = describeSymbol(symbol);
  const token = symbol === `${asset.base}USDT` ? binanceEquity(asset.base) : undefined;
  const up = (quote?.changePercent ?? 0) >= 0;
  const range = quoteRange(quote), volume = baseVolume(quote), notional = notionalVolume(quote);
  const rangePeriod = periodLabel(quote?.metrics?.range.period), volumePeriod = periodLabel(quote?.metrics?.volume.period);
  const position = quote && range.low !== null && range.high !== null && range.high > range.low
    && quote.price >= range.low && quote.price <= range.high
    ? (quote.price - range.low) / (range.high - range.low) * 100 : null;
  return (
    <div className="symbol-detail" data-collapsed={collapsed}>
      <header className="detail-title">
        <AssetBadge symbol={symbol} size="large" />
        <div>
          <h2>{token?.name ?? asset.name}</h2>
          <p>{about.crypto ? `${asset.base} / ${about.quote}` : asset.base} · {about.venue}{token && " · Token"}</p>
        </div>
        {!onOpenAlert && (
          <IconButton className="detail-toggle" aria-expanded={!collapsed}
            label={collapsed ? "Kursdetails anzeigen" : "Kursdetails einklappen"}
            onClick={() => setCollapsed(!collapsed)}>
            {collapsed ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </IconButton>
        )}
      </header>
      {!collapsed && <>
      <div className="detail-price mono">
        <span>{quote ? formatPrice(quote.price) : "—"}</span>
        {about.quote && <small>{about.quote}</small>}
      </div>
      {quote && Number.isFinite(quote.change) && Number.isFinite(quote.changePercent) ? (
        <div className={`detail-change ${quote.changePercent === 0 ? "muted" : up ? "positive" : "negative"}`}>
          {quote.changePercent !== 0 && (up ? <ArrowUpRight size={14} aria-hidden="true" /> : <ArrowDownRight size={14} aria-hidden="true" />)}
          <span className="mono">{up ? "+" : ""}{formatPrice(quote.change)} ({up ? "+" : ""}{quote.changePercent.toFixed(2)}%)</span>
          <small>{volumePeriod}</small>
        </div>
      ) : <p className="detail-change muted">{quote ? "Change unavailable" : "Waiting for quotes"}</p>}
      {usCloseMove ? (
        <div
          className={`detail-us-close ${usCloseMove.changePercent >= 0 ? "positive" : "negative"}`}
          title={`${usCloseLabel}: ${formatPrice(usClosePrice)}`}
        >
          <span className="mono">
            {usCloseMove.change >= 0 ? "+" : ""}
            {formatPrice(usCloseMove.change)} ({usCloseMove.changePercent >= 0 ? "+" : ""}
            {usCloseMove.changePercent.toFixed(2)}%)
          </span>
          <small>seit {usCloseLabel}</small>
        </div>
      ) : null}
      <SymbolPriceTrend symbol={symbol} />
      {position !== null && (
        <div className="detail-range" role="meter" aria-label={rangePeriod + " Kursspanne"}
          aria-valuemin={range.low ?? undefined} aria-valuemax={range.high ?? undefined}
          aria-valuenow={quote?.price} title={rangeDescription(quote)}>
          <span style={{ left: position + "%" }} />
        </div>
      )}
      <dl className="detail-metrics">
        <div>
          <dt>{rangePeriod} low</dt>
          <dd className="mono" title={rangeDescription(quote)}>{range.low === null ? "—" : formatPrice(range.low)}</dd>
        </div>
        <div>
          <dt>{rangePeriod} high</dt>
          <dd className="mono" title={rangeDescription(quote)}>{range.high === null ? "—" : formatPrice(range.high)}</dd>
        </div>
        <div>
          <dt>{volumePeriod} volume</dt>
          <dd className="mono">{volume !== null ? `${formatVolume(volume)} ${asset.base}` : "—"}</dd>
        </div>
        <div>
          <dt>{volumePeriod} turnover</dt>
          <dd className="mono" title={quote?.metrics ? `Reported as of ${new Date(quote.metrics.volume.asOf).toISOString()}` : "Unavailable"}>{notional === null ? "—" : `${formatVolume(notional)} ${quote?.metrics?.volume.currency ?? ""}`}</dd>
        </div>
      </dl>
      <button
        className="detail-alert"
        onClick={() => {
          onOpenAlert?.();
          useChartStore.getState().set({ alertDraft: currentPriceAlertDraft(undefined, symbol) });
        }}
      >
        Create price alert
        <Plus size={14} aria-hidden="true" />
      </button>
      <p className="detail-source" title={quote ? new Date(quote.time).toISOString() : undefined}>
        {quote?.simulated ? "Simulated market data" : about.delayed ? "Delayed public data" : "Public exchange data"}
        {quote?.priceBasis && !quote.simulated ? ` · ${quotePriceLabel(quote)}` : ""}
      </p>
      </>}
    </div>
  );
});

export function Watchlist({
  phone = false,
  tablet = false,
  onOpenChart,
  onClose,
  notice,
}: {
  phone?: boolean;
  tablet?: boolean;
  onOpenChart?: () => void;
  onClose?: () => void;
  notice?: ToolbarNoticeConfig | null;
} = {}) {
  const store = useWatchlistStore();
  const symbol = useChartStore((s) => s.symbol);
  const [menu, setMenu] = useState(false),
    [form, setForm] = useState<"create" | "rename" | "import" | "add-section" | "rename-section" | null>(null),
    [name, setName] = useState(""),
    [sectionTarget, setSectionTarget] = useState<{ index: number; heading: string } | null>(null),
    [dragSection, setDragSection] = useState<number | null>(null),
    [filter, setFilter] = useState(""),
    [flagFilter, setFlagFilter] = useState<WatchFlag | null>(null),
    [selected, setSelected] = useState<Set<string>>(new Set()),
    [scroll, setScroll] = useState(0),
    [rowHeight, setRowHeight] = useState(DESKTOP_ROW),
    [flagMenu, setFlagMenu] = useState<{ symbol: string; anchor: HTMLElement } | null>(null);
  const [editing, setEditing] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const [viewHeight, setViewHeight] = useState(MAX_VIEW);
  const filterRef = useRef<HTMLInputElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const alpacaEnabled = useAlpacaStore(s => s.enabled);
  const twelveEnabled = useTwelveDataStore(s => s.enabled);
  const apiEnabled = alpacaEnabled || twelveEnabled;
  const touch = phone || tablet;
  const editMode = touch && editing;
  const showActions = !touch || editMode;
  useLayoutEffect(() => {
    const rows = rowsRef.current;
    if (!rows || typeof ResizeObserver === "undefined") return;
    const header = headerRef.current;
    const measure = () => {
      if (rows.clientHeight) setViewHeight(Math.max(0, rows.clientHeight - (header?.offsetHeight ?? 0)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(rows);
    if (header) observer.observe(header);
    measure();
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(max-width: 768px), (pointer: coarse)");
    const syncRowHeight = () => setRowHeight(query.matches ? TOUCH_ROW : DESKTOP_ROW);
    syncRowHeight();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", syncRowHeight);
      return () => query.removeEventListener("change", syncRowHeight);
    }
    query.addListener(syncRowHeight);
    return () => query.removeListener(syncRowHeight);
  }, []);
  const flagRef = useDismiss(flagMenu !== null, () => setFlagMenu(null));
  const menuRef = useWatchlistMenu(menu, () => setMenu(false));
  const scrollFrameRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (scrollFrameRef.current !== null) cancelAnimationFrame(scrollFrameRef.current);
    },
    [],
  );
  const active = store.lists.find((l) => l.id === store.activeId) ?? store.lists[0];
  const syncListVenues = useCallback(async (listId: string, notify = false) => {
    const [binanceRes, hlRes, bybitRes] = await Promise.allSettled([
      loadSymbolCatalog(),
      hyperliquidCatalog(),
      loadBybitCatalog(),
    ]);
    const catalogs = {
      binance: binanceRes.status === "fulfilled" ? binanceRes.value : [],
      hyperliquid: hlRes.status === "fulfilled" ? hlRes.value : [],
      bybit: bybitRes.status === "fulfilled" ? bybitRes.value : [],
    };
    const changed = useWatchlistStore.getState().applyVenueResolution(listId, catalogs);
    if (notify) {
      useChartStore.getState().toast(
        "Watchlist-Kurse abgeglichen",
        changed > 0
          ? `${changed} Symbole auf die bevorzugte Datenquelle umgestellt.`
          : "Alle verfügbaren Symbole nutzen bereits die bevorzugte Datenquelle.",
        "success",
      );
    }
  }, []);
  useEffect(() => {
    if (active.id !== LIQUID_MARKETS_ID) return;
    if (apiEnabled) useWatchlistStore.getState().applyVenueResolution(active.id, {});
    void syncListVenues(active.id);
  }, [active.id, apiEnabled, syncListVenues]);
  const flags = active.flags ?? EMPTY_FLAGS;
  const columns = store.columns;
  const matched = useMemo(() => {
    const needle = filter.trim().toUpperCase();
    const filtering = needle || flagFilter;
    const base = filtering ? active.symbols.filter((e) => !isSection(e)) : active.symbols;
    return base.filter((entry) => {
      if (isSection(entry)) return true;
      if (flagFilter && flags[entry] !== flagFilter) return false;
      if (!needle || entry.includes(needle)) return true;
      const listing = liquidMarketListing(entry);
      const asset = getSymbol(entry);
      const token = entry === `${asset.base}USDT` ? binanceEquity(asset.base) : undefined;
      if (token && [token.name, ...token.aliases].some(name => name.toUpperCase().includes(needle))) return true;
      return (listing ? `${listing.name} ${listing.exchange}` : asset.name).toUpperCase().includes(needle);
    });
  }, [active.symbols, flags, filter, flagFilter]);
  useLayoutEffect(() => {
    setFilter("");
    setFlagFilter(null);
    setSelected(new Set());
    setEditing(false);
    setFlagMenu(null);
    setDragSection(null);
    setScroll(0);
    rowsRef.current?.scrollTo?.(0, 0);
  }, [active.id]);
  useLayoutEffect(() => {
    // Keep off-screen rows selected when scrolling, but never act on filtered-out symbols.
    setSelected(current => {
      if (!current.size) return current;
      const eligible = new Set(matched);
      const kept = [...current].filter(id => eligible.has(id));
      return kept.length === current.size ? current : new Set(kept);
    });
  }, [matched]);
  const sort = store.sort;
  const needsUsClose = columns.includes("usClosePercent") || sort?.column === "usClosePercent";
  const usCloseTargets = useMemo(
    () => (needsUsClose ? matched.filter((entry) => !isSection(entry)).slice(0, 120) : []),
    [needsUsClose, matched],
  );
  const usClose = useUsCloseReference(usCloseTargets, needsUsClose);
  const usCloseAnchor = formatUsCloseAnchor(usClose.closeMs);
  const selectEntries = useMemo(() => {
    if (!sort || sort.column === "symbol" || sort.column === "flag") {
      const entries = sortEntries(matched, EMPTY_QUOTES, sort, flags, usClose.prices);
      return () => entries;
    }
    let previousQuotes: Record<string, Quote> | undefined;
    let entries = matched;
    return ({ quotes }: { quotes: Record<string, Quote> }) => {
      if (quotes === previousQuotes) return entries;
      if (!previousQuotes || matched.some((entry) => quotes[entry] !== previousQuotes?.[entry])) {
        entries = sortEntries(matched, quotes, sort, flags, usClose.prices);
      }
      previousQuotes = quotes;
      return entries;
    };
  }, [matched, sort, flags, usClose.prices]);
  const entries = useChartStore(useShallow(selectEntries));
  const count = active.symbols.filter((e) => !isSection(e)).length;
  const flowEligible = useMemo(() => active.symbols.some(entry => optionsFlowTicker(entry)), [active.symbols]);
  const first = Math.max(0, Math.floor(scroll / rowHeight) - 4);
  const last = Math.min(entries.length, Math.ceil((scroll + viewHeight) / rowHeight) + 4);
  const visibleEntries = useMemo(() => entries.slice(first, last), [entries, first, last]);
  // A destination outside the virtual window only exists after the next render.
  const pendingFocus = useRef<number | null>(null);
  useLayoutEffect(() => {
    const index = pendingFocus.current;
    if (index === null) return;
    pendingFocus.current = null;
    rowsRef.current?.querySelector<HTMLButtonElement>(`[data-watch-index="${index}"] .watchlist-asset`)?.focus({ preventScroll: true });
  });
  const showFilter = filterOpen || count > 12 || !!filter || !!flagFilter;
  useEffect(() => {
    if (filterOpen) filterRef.current?.focus();
  }, [filterOpen]);
  const navigatePrices = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented ||
        event.nativeEvent.isComposing || !rowsRef.current) return;
    const fromFilter = event.target === filterRef.current;
    if (!fromFilter && (!(event.target instanceof HTMLButtonElement) || !event.target.matches(".watchlist-asset"))) return;
    if (event.key === "Escape" && filterRef.current && filter) {
      event.preventDefault();
      event.stopPropagation();
      if (fromFilter) {
        setFilter("");
        resetScroll();
      } else filterRef.current.focus();
      return;
    }
    // Leave page navigation and text cursor keys alone inside the filter.
    const page = event.key === "PageUp" || event.key === "PageDown";
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown" &&
        (fromFilter || (!page && event.key !== "Home" && event.key !== "End"))) return;
    const rows = rowsRef.current;
    const height = rows.clientHeight - (headerRef.current?.offsetHeight ?? 0);
    const step = event.key === "ArrowUp" || event.key === "PageUp" || event.key === "End" ? -1 : 1;
    const lastIndex = entries.length - 1;
    let next = step === 1 ? 0 : lastIndex;
    let current = next;
    if (!fromFilter && event.key !== "Home" && event.key !== "End") {
      current = Number((event.target as HTMLElement).closest<HTMLElement>("[data-watch-index]")?.dataset.watchIndex);
      if (!Number.isInteger(current)) return;
      const distance = page ? Math.max(1, Math.floor(height / rowHeight) - 1) : 1;
      next = Math.max(0, Math.min(lastIndex, current + step * distance));
    }
    event.preventDefault();
    event.stopPropagation();
    while (next >= 0 && next <= lastIndex && isSection(entries[next])) next += step;
    // When a page lands in trailing headings, stop at the last actual symbol.
    if (page && (next < 0 || next > lastIndex)) {
      next = step === 1 ? lastIndex : 0;
      while (next !== current && isSection(entries[next])) next -= step;
    }
    if (next < 0 || next > lastIndex) return;
    if (page) rows.scrollTop += (next - current) * rowHeight;
    const top = next * rowHeight;
    const bottom = top + rowHeight;
    if (top < rows.scrollTop) rows.scrollTop = top;
    else if (bottom > rows.scrollTop + height) rows.scrollTop = bottom - Math.max(rowHeight, height);
    rows.scrollLeft = 0;
    setScroll(rows.scrollTop);
    const button = rows.querySelector<HTMLButtonElement>(`[data-watch-index="${next}"] .watchlist-asset`);
    if (button) button.focus({ preventScroll: true });
    else pendingFocus.current = next;
  };

  const flow = useOptionsFlow(visibleEntries.flatMap(entry => {
    const ticker = optionsFlowTicker(entry);
    return ticker ? [ticker] : [];
  }));
  const visibleQuoteKey = visibleEntries.filter(entry => entry.startsWith("HL:")).join(",");
  useEffect(() => {
    const timer = setTimeout(() => {
      useChartStore.getState().set({ visibleWatchSymbols: visibleQuoteKey ? visibleQuoteKey.split(",") : [] });
    }, 250);
    return () => clearTimeout(timer);
  }, [visibleQuoteKey]);
  useEffect(() => () => useChartStore.getState().set({ visibleWatchSymbols: [] }), []);
  useQuoteRanges([symbol, ...(columns.some(c => ["high", "low", "range"].includes(c)) || ["high", "low", "range"].includes(store.sort?.column ?? "") ? visibleEntries.filter(e => !isSection(e)) : [])]);
  const minimumWidth = 76 + columns.reduce((width, column) => width + COLUMN_WIDTH[column], 0) + (editMode ? 56 : 36);
  const gridColumns = `minmax(76px,1fr) ${columns.map(c => `${COLUMN_WIDTH[c]}px`).join(" ")}`;
  const toggleSort = (column: SortSpec["column"]) => {
    const current = store.sort;
    if (!current || current.column !== column) return store.setSort({ column, direction: "desc" });
    if (current.direction === "desc") return store.setSort({ column, direction: "asc" });
    store.setSort(null);
  };
  const arrow = (column: SortSpec["column"]) =>
    store.sort?.column === column ? (store.sort.direction === "desc" ? " ▼" : " ▲") : "";
  const select = useCallback((target: string, event: React.MouseEvent) => {
    const { shiftKey } = event;
    setSelected((current) => {
      const next = new Set(current);
      if (shiftKey && current.size) {
        const symbols = entries.filter((e) => !isSection(e));
        const anchor = symbols.indexOf([...current].at(-1)!);
        const to = symbols.indexOf(target);
        for (const s of symbols.slice(Math.min(anchor, to), Math.max(anchor, to) + 1)) next.add(s);
      } else if (next.has(target)) next.delete(target);
      else next.add(target);
      return next;
    });
  }, [entries]);
  const showFlag = useCallback((symbol: string, anchor: HTMLElement) => {
    setFlagMenu({ symbol, anchor });
  }, []);
  const reorder = useCallback((from: string, to: string) => {
    setDragSection(null);
    if (from !== to) useWatchlistStore.getState().reorder(from, to);
  }, []);
  const clearDragSection = useCallback(() => setDragSection(null), []);
  const openWatchlistSearch = useCallback((sectionIndex?: number) => {
    useChartStore.getState().set({
      searchOpen: true,
      searchTarget: "watchlist",
      searchSectionIndex: sectionIndex,
    });
  }, []);
  const nextSectionSuggestion = (symbols: readonly string[]) => {
    const used = new Set(symbols.filter(isSection).map((entry) => sectionName(entry).toLowerCase()));
    let n = symbols.filter(isSection).length + 1;
    while (used.has(`section ${n}`)) n += 1;
    return `Section ${n}`;
  };
  const resetScroll = () => {
    setScroll(0);
    if (rowsRef.current) rowsRef.current.scrollTop = 0;
  };
  const closeListMenu = () => {
    setMenu(false);
    setSelected(new Set());
    resetScroll();
  };
  const viewSymbol = useCallback((entry: string) => {
    openSymbol(entry);
    onOpenChart?.();
  }, [onOpenChart]);
  const canSaveName = Boolean(name.trim()) && (form !== "create" || store.lists.length < MAX_LISTS);
  const others = store.lists.filter((l) => l.id !== active.id);
  // The blurred phone sheet establishes its own containing block for fixed children.
  useLayoutEffect(() => {
    const menu = flagRef.current;
    if (!flagMenu || !menu) return;
    const anchor = flagMenu.anchor.getBoundingClientRect();
    const { width, height } = menu.getBoundingClientRect();
    const below = anchor.bottom + 4;
    const top = below + height <= window.innerHeight - 8 ? below : anchor.top - height - 4;
    menu.style.left = `${Math.max(8, Math.min(anchor.left - 8, window.innerWidth - width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8))}px`;
    const close = () => setFlagMenu(null);
    const rows = rowsRef.current;
    rows?.addEventListener("scroll", close);
    window.addEventListener("resize", close);
    return () => {
      rows?.removeEventListener("scroll", close);
      window.removeEventListener("resize", close);
    };
  }, [flagMenu, flagRef]);
  return (
    <>
      <div className="panel-heading watchlist-heading">
        <div ref={menuRef} className="watchlist-select">
          <button type="button" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu(!menu)}>
            <span className="watchlist-name" title={active.name}>{active.name}</span>
            <ChevronDown size={14} />
          </button>
          {menu ? (
            <div className="dropdown watchlist-menu" role="menu">
              {!store.lists.some((list) => list.id === LIQUID_MARKETS_ID) && (
                <button
                  type="button"
                  disabled={store.lists.length >= MAX_LISTS}
                  title="Standard-Watchlist hinzufügen"
                  onClick={() => {
                    store.openLiquidMarkets();
                    closeListMenu();
                  }}
                >
                  {LIQUID_MARKETS_NAME}
                  <span>{LIQUID_MARKETS_SIZE}</span>
                </button>
              )}
              {store.lists.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className={l.id === active.id ? "selected" : ""}
                  onClick={() => {
                    store.select(l.id);
                    closeListMenu();
                  }}
                >
                  {l.name}
                  <span>{l.symbols.filter((e) => !isSection(e)).length}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex items-center">
          {flowEligible && !flow.enabled && <IconButton label="Optionsflow verbinden" onClick={() => useAlpacaStore.setState({ open: true })}>
            <Activity size={16} />
          </IconButton>}
          {tablet ? (
            <IconButton
              label={editing ? "Bearbeitung beenden" : "Watchlist bearbeiten"}
              aria-pressed={editing}
              className={editing ? "active" : ""}
              onClick={() => {
                setEditing(!editing);
                setSelected(new Set());
                setFlagMenu(null);
              }}
            >
              <Pencil size={15} />
            </IconButton>
          ) : null}
          {!touch && count <= 12 && (
            <IconButton label="Watchlist filtern" aria-expanded={showFilter}
              onClick={() => {
                if (showFilter) {
                  setFilter("");
                  setFlagFilter(null);
                  resetScroll();
                }
                setFilterOpen(!showFilter);
              }}>
              <Search size={16} />
            </IconButton>
          )}
          <IconButton
            label="Add symbol"
            onClick={() => openWatchlistSearch()}
          >
            <Plus size={18} />
          </IconButton>
          <ColumnMenu />
          <ListMenu
            onImport={() => setForm("import")}
            onRename={() => {
              setName(active.name);
              setForm("rename");
            }}
            onCreate={() => {
              setName("");
              setForm("create");
            }}
            onAddSection={() => {
              setSectionTarget(null);
              setName(nextSectionSuggestion(active.symbols));
              setForm("add-section");
            }}
            onSyncVenues={() => void syncListVenues(active.id, true)}
          />
          {onClose ? (
            <IconButton label="Watchlist schließen" onClick={onClose}>
              <X size={18} />
            </IconButton>
          ) : null}
        </div>
      </div>
      {showFilter ? (
        <div className="watchlist-filter">
          <Search size={13} />
          <input
            ref={filterRef}
            onKeyDown={navigatePrices}
            aria-keyshortcuts="ArrowUp ArrowDown Escape"
            aria-label="Filter watchlist"
            placeholder="Name oder Symbol"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              resetScroll();
            }}
          />
          {filter ? (
            <button
              type="button"
              className="icon-button"
              aria-label="Clear watchlist filter"
              onClick={() => {
                filterRef.current?.focus();
                setFilter("");
                resetScroll();
              }}
            >
              <X size={12} />
            </button>
          ) : null}
          {touch ? <select aria-label="Filter by flag" value={flagFilter ?? ""} onChange={event => {
            setFlagFilter(FLAG_ORDER.find(flag => flag === event.target.value) ?? null);
            resetScroll();
          }}>
            <option value="">Alle Marker</option>
            {FLAG_ORDER.map(flag => <option key={flag} value={flag}>{flag}</option>)}
          </select> : <div className="flag-filter" role="group" aria-label="Filter by flag">
            {FLAG_ORDER.map((f) => (
              <button
                key={f}
                type="button"
                aria-label={`Show ${f} flagged`}
                aria-pressed={flagFilter === f}
                className={flagFilter === f ? "active" : ""}
                style={{ background: FLAG_COLORS[f] }}
                title={`Show ${f} flagged`}
                onClick={() => {
                  setFlagFilter(flagFilter === f ? null : f);
                  resetScroll();
                }}
              />
            ))}
          </div>}
        </div>
      ) : null}
      {selected.size ? (
        <div className="selection-bar">
          <strong>{selected.size} selected</strong>
          {others.length ? (
            <select
              aria-label="Move or copy to list"
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                const [mode, ...parts] = e.target.value.split(":");
                const result = store.moveSymbols([...selected], parts.join(":"), mode === "copy");
                e.target.value = "";
                if (result === "ok") setSelected(new Set());
                else useChartStore.getState().toast(
                  "Watchlists unverändert",
                  result === "full"
                    ? "Die Auswahl passt nicht in die Zielliste. Wähle weniger Symbole oder eine andere Liste."
                    : "Auswahl oder Zielliste nicht mehr verfügbar.",
                  "error",
                );
              }}
            >
              <option value="">Move or copy to…</option>
              {others.map((l) => (
                <option key={`m${l.id}`} value={`move:${l.id}`}>
                  Move to {l.name}
                </option>
              ))}
              {others.map((l) => (
                <option key={`c${l.id}`} value={`copy:${l.id}`}>
                  Copy to {l.name}
                </option>
              ))}
            </select>
          ) : null}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              store.removeSymbols(selected);
              setSelected(new Set());
            }}
          >
            Remove
          </button>
          <button type="button" className="link-button" onClick={() => setSelected(new Set())}>
            Clear
          </button>
        </div>
      ) : null}
      <div
        className={`watchlist-rows virtual${editMode ? " editing" : ""}`}
        role="region"
        aria-label="Watchlist prices"
        onKeyDown={navigatePrices}
        tabIndex={0}
        ref={rowsRef}
        style={touch || !entries.length ? undefined : { maxHeight: `calc(${MAX_VIEW}px + var(--watchlist-header-height) + 12px)` }}
        onScroll={(e) => {
          const nextTop = e.currentTarget.scrollTop;
          if (scrollFrameRef.current !== null) return;
          scrollFrameRef.current = requestAnimationFrame(() => {
            scrollFrameRef.current = null;
            setScroll(rowsRef.current?.scrollTop ?? nextTop);
          });
        }}
      >
        <div className="watchlist-grid" style={{ minWidth: minimumWidth, "--watchlist-columns": gridColumns } as React.CSSProperties}>
          <div className="watchlist-columns dynamic" ref={headerRef}>
            <button type="button" data-sorted={store.sort?.column === "symbol"} onClick={() => toggleSort("symbol")}>
              Symbol{arrow("symbol")}
              <ArrowDownUp size={9} className="sort-hint" />
            </button>
            {columns.map(c => <button key={c} type="button" data-sorted={store.sort?.column === c} title={COLUMN_LABELS[c]} onClick={() => toggleSort(c)}>
              {COLUMN_LABELS[c]}{arrow(c)}
            </button>)}
          </div>
          <div style={{ height: entries.length * rowHeight, position: "relative" }}>
            {visibleEntries.map((entry, i) =>
              isSection(entry) ? (
                <div
                  key={`section-${first + i}-${entry}`}
                  className={`watchlist-section${dragSection === first + i ? " drag-over" : ""}`}
                  style={{ position: "absolute", top: (first + i) * rowHeight, height: rowHeight, left: 0, right: 0 }}
                  onDragOver={(e) => {
                    if (store.sort || filter || flagFilter) return;
                    e.preventDefault();
                    if (dragSection !== first + i) setDragSection(first + i);
                  }}
                  onDragLeave={(e) => {
                    if (dragSection === first + i && !e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setDragSection(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragSection(null);
                    if (store.sort || filter || flagFilter) return;
                    const dropped = e.dataTransfer.getData("text/plain");
                    if (dropped) store.moveSymbolToSection(dropped, first + i);
                  }}
                >
                  <span className="watchlist-section-label" title={sectionName(entry)}>{sectionName(entry)}</span>
                  {showActions && (
                    <span className="watchlist-section-actions">
                      <button
                        type="button"
                        aria-label={`Add symbol to section ${sectionName(entry)}`}
                        title="Add symbol to section"
                        onClick={() => openWatchlistSearch(first + i)}
                      >
                        <Plus size={12} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Rename section ${sectionName(entry)}`}
                        title="Rename section"
                        onClick={() => {
                          setSectionTarget({ index: first + i, heading: entry });
                          setName(sectionName(entry));
                          setForm("rename-section");
                        }}
                      >
                        <Pencil size={11} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove section ${sectionName(entry)}`}
                        title="Remove section"
                        onClick={() => store.removeSection(first + i, entry)}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  )}
                </div>
              ) : (
                <div key={entry} data-watch-index={first + i} style={{ position: "absolute", top: (first + i) * rowHeight, left: 0, right: 0 }}>
                  <SymbolRow
                    symbol={entry}
                    optionsFlow={flow.sample?.result[optionsFlowTicker(entry) ?? ""]}
                    optionsStatus={optionsFlowTicker(entry) && (flow.enabled || !liquidMarketListing(entry)) ? flow.sample?.unavailable[optionsFlowTicker(entry)!] ??
                      (flow.enabled ? "OPRA-Stichprobe · Fensterausschnitt" : "Alpaca-OPRA-Zugang für Optionsflow verbinden") : undefined}
                    usClosePrice={usClose.prices[entry]}
                    usCloseAnchor={usCloseAnchor}
                    columns={columns}
                    rowHeight={rowHeight}
                    flag={flags[entry]}
                    active={symbol === entry}
                    selected={selected.has(entry)}
                    showActions={showActions}
                    editMode={editMode}
                    draggable={!store.sort && !filter && !flagFilter}
                    onSelect={select}
                    onOpen={viewSymbol}
                    onFlag={showFlag}
                    onRemove={store.removeSymbol}
                    onDrop={reorder}
                    onDragEnd={clearDragSection}
                  />
                </div>
              ),
            )}
          </div>
        </div>
        {!entries.length ? (
          <div className="empty-state">
            <ListPlus size={28} />
            <p>{filter || flagFilter ? "No symbols match." : "Your next opportunity starts here."}</p>
            {filter || flagFilter ? (
              <button
                type="button"
                className="text-accent"
                onClick={() => {
                  filterRef.current?.focus();
                  setFilter("");
                  setFlagFilter(null);
                  resetScroll();
                }}
              >
                Filter zurücksetzen
              </button>
            ) : (
              <button
                type="button"
                className="text-accent"
                onClick={() => openWatchlistSearch()}
              >
                Add your first symbol
              </button>
            )}
          </div>
        ) : null}
      </div>
      {!phone && <button
        type="button"
        className="add-symbol-row"
        onClick={() => openWatchlistSearch()}
      >
        <Plus size={14} />
        Add symbol
        <small className="list-count">
          {count}/{MAX_LIST_SYMBOLS}
        </small>
      </button>}
      {phone && <div className="phone-watchlist-actions">
        <button type="button" aria-pressed={editing} onClick={() => {
          setEditing(!editing);
          setSelected(new Set());
          setFlagMenu(null);
        }}><Pencil size={16} /> {editing ? "Fertig" : "Bearbeiten"}</button>
        <button type="button" onClick={() => setDetails(true)}><Activity size={16} /> Symbol-Details</button>
      </div>}
      <ToolbarNotice notice={notice} />
      {flagMenu && createPortal(
        <div ref={flagRef} className="flag-menu">
          {FLAG_ORDER.map((f) => (
            <button
              key={f}
              type="button"
              aria-label={`Flag ${f}`}
              style={{ background: FLAG_COLORS[f] }}
              onClick={() => {
                store.setFlag(flagMenu.symbol, flags[flagMenu.symbol] === f ? null : f);
                setFlagMenu(null);
              }}
            />
          ))}
          <button
            type="button"
            aria-label="Remove flag"
            className="no-flag"
            onClick={() => {
              store.setFlag(flagMenu.symbol, null);
              setFlagMenu(null);
            }}
          >
            <Flag size={11} />
          </button>
        </div>,
        document.getElementById("native-chart-dialog-host") ?? document.body,
      )}
      {!phone && <SymbolDetail symbol={symbol} />}
      {phone && details && createPortal(
        <Modal title="Symbol-Details" className="phone-action-sheet symbol-detail-sheet" onClose={() => setDetails(false)}>
          <SymbolDetail symbol={symbol} onOpenAlert={() => setDetails(false)} />
        </Modal>,
        document.getElementById("native-chart-dialog-host") ?? document.body,
      )}
      {form === "import" ? createPortal(
        <ImportDialog onClose={() => setForm(null)} />,
        document.getElementById("native-chart-dialog-host") ?? document.body,
      ) : null}
      {form === "create" || form === "rename" || form === "add-section" || form === "rename-section" ? createPortal(
        <Modal
          title={
            form === "create"
              ? "Create watchlist"
              : form === "rename"
                ? "Rename watchlist"
                : form === "add-section"
                  ? "Add section"
                  : "Rename section"
          }
          onClose={() => {
            setForm(null);
            setSectionTarget(null);
          }}
          className="small-modal watchlist-name-dialog"
          initialFocusSelector="input"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!canSaveName) return;
              if (form === "create") store.create(name);
              else if (form === "rename") store.rename(active.id, name);
              else if (form === "add-section") store.addSection(name);
              else if (sectionTarget) store.renameSection(sectionTarget.index, sectionTarget.heading, name);
              setForm(null);
              setSectionTarget(null);
            }}
          >
            <div className="form-body">
              <label>
                {form === "add-section" || form === "rename-section" ? "Section name" : "Watchlist name"}
                <input
                  aria-label={form === "add-section" || form === "rename-section" ? "Section name" : "Watchlist name"}
                  value={name}
                  maxLength={40}
                  required
                  onFocus={e => e.currentTarget.select()}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="button"
                onClick={() => {
                  setForm(null);
                  setSectionTarget(null);
                }}
              >
                Cancel
              </button>
              <button className="button primary" disabled={!canSaveName}>
                {form === "create"
                  ? "Create watchlist"
                  : form === "add-section"
                    ? "Add section"
                    : "Save name"}
              </button>
            </div>
          </form>
        </Modal>,
        document.getElementById("native-chart-dialog-host") ?? document.body,
      ) : null}
    </>
  );
}
