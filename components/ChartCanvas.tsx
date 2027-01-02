"use client";
import {currentPriceAlertDraft} from "@/lib/alerts/priceDraft";
import {WorkingOrderControls} from "./OrderModification";
import {ChartOrderEditor} from "./ChartOrderEditor";
import {ChartPositionBar} from "./PositionActions";
import {ChartTrading} from "./ChartTrading";
import { memo, useMemo, useRef } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { Maximize2, RotateCcw, LoaderCircle, Plus, Pin } from "lucide-react";
import { seriesPreferencesHost } from "@/lib/chart/seriesBinding";
import { readSeriesPreferences } from "@/lib/chart/seriesPreferences";
import { resolveFootprintChart } from "@/lib/orderflow/footprint";
import { useVelaChart } from "@/hooks/useVelaChart";
import { useOverlays } from "@/hooks/useOverlays";
import { useChartStore } from "@/stores/useChartStore";
import { formatPrice, getSymbol, formatVolume, describeSymbol } from "@/lib/symbols";
import { AssetBadge, IconButton } from "./ui";
import { IndicatorChips } from "./Indicators";
import { CandleRecoveryStatus } from "./CandleRecoveryStatus";
import { DerivedChartIssue } from "./DerivedChartIssue";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { statusLinePreferences } from "@/lib/chart/statusLine";
import { barChange, formatBarChange } from "@/lib/chart/barChange";
import { useAlpacaStore } from "@/stores/useAlpacaStore";
import { useTwelveDataStore } from "@/stores/useTwelveDataStore";
import { ChartCoverage } from "./ChartCoverage";
import { ChartContextMenu } from "./ChartContextMenu";
import { ChartCurrencyButton } from "./ChartCurrencyButton";
import { providerOf, tickerOf } from "@/lib/symbolId";
import { useFxRates } from "@/hooks/useFxRates";
import { formatConvertedPrice, resolveCurrencyConversion } from "@/lib/market/displayCurrency";

const TOKENIZED_FALLBACKS: Record<string, string> = {
  NVDA: "HL:xyz:NVDA",
  AAPL: "HL:xyz:AAPL",
  TSLA: "HL:xyz:TSLA",
  AMZN: "HL:xyz:AMZN",
  META: "HL:xyz:META",
  MSFT: "HL:xyz:MSFT",
  GOOGL: "HL:xyz:GOOGL",
  GOOG: "HL:xyz:GOOGL",
  AMD: "HL:xyz:AMD",
  PLTR: "HL:xyz:PLTR",
  COIN: "HL:xyz:COIN",
  HOOD: "HL:xyz:HOOD",
  NFLX: "HL:xyz:NFLX",
  MSTR: "HL:xyz:MSTR",
  SPY: "HL:xyz:US500",
  "^GSPC": "HL:xyz:US500",
  QQQ: "HL:xyz:XYZ100",
  "^NDX": "HL:xyz:XYZ100",
  GLD: "HL:xyz:GOLD",
  "GC=F": "HL:xyz:GOLD",
  SLV: "HL:xyz:SILVER",
  "SI=F": "HL:xyz:SILVER",
};
interface OhlcReadoutProps {
  readout: ReturnType<typeof useVelaChart>["readout"];
  loading: boolean;
  interrupted: boolean;
  unavailable: boolean;
  replay: boolean;
}

const OhlcReadout = memo(function OhlcReadout({ readout, loading, interrupted, unavailable, replay }: OhlcReadoutProps) {
  const symbol = useChartStore((s) => s.symbol);
  const displayCurrency = useChartStore((s) => s.displayCurrency);
  const fx = useFxRates();
  const conv = useMemo(
    () => resolveCurrencyConversion(symbol, displayCurrency, fx.rates),
    [symbol, displayCurrency, fx.rates],
  );
  const savedPreferences = useChartStore((s) => s.statusLine);
  const preferences = useMemo(() => statusLinePreferences(savedPreferences), [savedPreferences]);
  const hidden = !preferences.ohlc && !preferences.volume && !preferences.barChange;
  const ready = !hidden && !loading && !interrupted && !unavailable;
  const observedBar = useStore(readout, useShallow(state => ready ? state.hovered ?? (replay ? state.replayBar : null) : null));
  const liveBar = useChartStore(useShallow(state => ready && !observedBar && !replay ? state.candles.at(-1) : undefined));
  const bar = observedBar ?? liveBar;
  const replayCursor = useWorkspaceStore(s => replay && bar && preferences.barChange ? s.replay.cursorTime : null);
  const change = useChartStore(useShallow(state => bar && preferences.barChange
    ? barChange(state.candles, bar, replay ? replayCursor ?? -Infinity : Infinity) : null));
  const positive = !bar || bar.close >= bar.open;
  const showPrice = (value: number) =>
    conv.converted
      ? formatConvertedPrice(value, conv.rate, undefined, conv.activeCurrency, false)
      : formatPrice(value);
  return (
    <div
      className={`ohlc-strip mono ${positive ? "positive" : "negative"}`}
      hidden={hidden}
    >
      {bar ? (
        <>
          {preferences.ohlc ? (["open", "high", "low", "close"] as const).map((key, index) => (
            <span key={key} className={`ohlc-${key}`}>
              <small>{["O", "H", "L", "C"][index]}</small>
              {showPrice(bar[key])}
            </span>
          )) : null}
          {conv.converted && conv.activeCurrency ? (
            <span className="ohlc-currency-pill" title={`Umgerechnet von ${conv.nativeCurrency} nach ${conv.activeCurrency}`}>
              {conv.activeCurrency}
            </span>
          ) : null}
          {preferences.barChange && change ? <span className={`bar-change ${change.difference > 0 ? "positive" : change.difference < 0 ? "negative" : "muted"}`}
            aria-label="Bar change" title={`Previous close: ${showPrice(change.previousClose)} (${new Date(change.previousTime).toISOString()})`}>
            {formatBarChange(conv.converted ? { ...change, difference: change.difference * conv.rate } : change)}
          </span> : null}
          {preferences.volume ? <span className="ohlc-volume">
            <small>Vol</small>
            {formatVolume(bar.volume ?? 0)}
          </span> : null}
        </>
      ) : (
        <span className="muted">
          {interrupted ? "Candle history interrupted" : loading
            ? "Loading market history…"
            : "Waiting for exchange trades"}
        </span>
      )}
    </div>
  );
});

export function ChartCanvas({ compact = false, tradingControls = true }: { compact?: boolean; tradingControls?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { chart, loading, loadingHistory, readout } = useVelaChart(ref);
  useOverlays(chart);
  const replay = useWorkspaceStore((s) => s.replay.active);
  const iexEnabled = useAlpacaStore(s => s.enabled);
  const tdEnabled = useTwelveDataStore(s => s.enabled);
  const simulated = useChartStore(
    (s) => s.dataSources[`${s.symbol}:${s.timeframe}`] === "simulation",
  );
  const symbol = useChartStore((s) => s.symbol),
    timeframe = useChartStore((s) => s.timeframe),
    error = useChartStore((s) => s.chartError),
    recovery = useChartStore(s => s.candleRecoveries[`${s.symbol}:${s.timeframe}`]),
    status = useChartStore((s) => s.feedStatus),
    type = useChartStore((s) => s.chartType),
    pinnedFootprint = useChartStore((s) => Boolean(s.seriesPreferences?.footprint?.pinCurrentCandle));
  const tokenizedFallback = providerOf(symbol) === "yahoo" ? TOKENIZED_FALLBACKS[tickerOf(symbol).toUpperCase()] ?? null : null;
  const togglePinnedFootprint = () => {
    const owner = useWorkspaceStore.getState().activeId;
    const host = seriesPreferencesHost(owner);
    const base = host.read() ?? (chart ? readSeriesPreferences(chart.renderer.getConfig()) : null);
    if (!base) return;
    const currentFp = resolveFootprintChart(base.footprint);
    const nextPinned = !currentFp.pinCurrentCandle;
    host.write({
      ...base,
      footprint: { ...currentFp, pinCurrentCandle: nextPinned },
    });
  };
  const asset = getSymbol(symbol), about = describeSymbol(symbol);
  const unavailable = !!error || chart?.market.symbol !== symbol || chart?.market.timeframe !== timeframe;
  return (
    <section className="chart-section" aria-label="Interactive price chart">
      <div className="chart-heading">
        <div className="chart-market-title">
          <AssetBadge symbol={symbol} />
          <button
            onClick={() =>
              useChartStore
                .getState()
                .set({ searchOpen: true, searchTarget: "chart" })
            }
          >
            {compact ? about.short : about.title}
          </button>
          <span className="market-timeframe">{timeframe}</span>
          <span className="exchange-label">{about.venue}</span>
          {about.delayed ? <span className="delayed-badge" title="Quotes are delayed">DELAYED</span> : null}
          {about.crypto ? <span className="market-open-dot" title="24/7 crypto market" /> : null}
        </div>
        <OhlcReadout readout={readout} loading={loading} interrupted={!replay && !!recovery} unavailable={unavailable} replay={replay} />
        {tradingControls && <ChartTrading symbol={symbol} cellId={useWorkspaceStore.getState().activeId} />}
        <WorkingOrderControls symbol={symbol}/>
        <ChartPositionBar symbol={symbol} cellId={useWorkspaceStore.getState().activeId}/>
        <IndicatorChips />
      </div>
      {replay ? <div className="replay-chart-badge">REPLAY</div> : null}
      <div className="vela-container" ref={ref} tabIndex={-1} />
      <ChartContextMenu host={ref} chart={unavailable ? null : chart} symbol={symbol} timeframe={timeframe} active />
      <ChartCoverage cellId="primary" host={ref}/>
      <DerivedChartIssue layerId="primary" owner={useWorkspaceStore.getState().activeId} symbol={symbol} timeframe={timeframe} type={type}/>
      <CandleRecoveryStatus symbol={symbol} timeframe={timeframe} hidden={replay} />
      <ChartOrderEditor layerCellId="primary" cellId={useWorkspaceStore.getState().activeId} symbol={symbol}/>
      <div className="chart-watermark" aria-hidden="true">
        <strong>{about.watermark}</strong>
        <span>
          {type === "footprint"
            ? "FOOTPRINT"
            : type === "tpo"
              ? "TIME PRICE OPPORTUNITY"
              : about.caption}
        </span>
      </div>
      {loading ? (
        <div className="chart-loading">
          <LoaderCircle className="spin" size={18} />
          <span>Loading {asset.base} market…</span>
        </div>
      ) : loadingHistory ? (
        <div className="chart-history-pill" role="status" aria-live="polite">
          <LoaderCircle className="spin" size={13} aria-hidden="true" />
          <span>Lade ältere Kerzen…</span>
        </div>
      ) : null}
      {error ? (
        <div className="chart-error">
          {providerOf(symbol) === "alpaca" && !iexEnabled ? (
            <>
              <strong>Kostenloser Alpaca-Key erforderlich</strong>
              <p>Für US-Aktien &amp; ETFs (Echtzeit IEX / Delayed SIP) verbinde in 30 Sekunden deinen eigenen kostenlosen Alpaca-Key.</p>
              <div className="chart-error-actions">
                <button className="button primary" onClick={() => useAlpacaStore.getState().openModal("alpaca")}>
                  Alpaca verbinden (Anleitung)
                </button>
                <button className="button" onClick={() => useAlpacaStore.getState().openModal("twelvedata")}>
                  Twelve Data (US &amp; Forex)
                </button>
              </div>
            </>
          ) : providerOf(symbol) === "yahoo" && !tdEnabled && !iexEnabled ? (
            <>
              <strong>Eigener kostenloser API-Key erforderlich</strong>
              <p>
                Für klassische Börsen-Aktien &amp; Forex (rechtssichere Marktdaten) verbinde deinen kostenlosen{" "}
                <strong>Alpaca</strong>- (US-Echtzeit IEX) oder <strong>Twelve Data</strong>-Key (Free: US &amp; Forex;
                EU-Börsen erst ab Grow/Pro — unterstützte EU-Aktien wie <code>SAP.DE</code> oder <code>ASML.AS</code>{" "}
                öffnen automatisch das kostenlose US-Listing).
              </p>
              <div className="chart-error-actions">
                <button className="button primary" onClick={() => useAlpacaStore.getState().openModal("alpaca")}>
                  Alpaca verbinden (30 Sek.)
                </button>
                <button className="button" onClick={() => useAlpacaStore.getState().openModal("twelvedata")}>
                  Twelve Data verbinden
                </button>
                {tokenizedFallback ? (
                  <button
                    className="button"
                    onClick={() => useChartStore.getState().set({ symbol: tokenizedFallback })}
                  >
                    Ohne Key öffnen ({tokenizedFallback})
                  </button>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <strong>{/Grow\/Pro|Basic-Plan/i.test(error) ? "EU-Börse im Free-Plan nicht enthalten" : "Chart diagnostic"}</strong>
              <p>{error}</p>
              <div className="chart-error-actions">
                {/Grow\/Pro|Basic-Plan|API-Key/i.test(error) ? (
                  <button className="button primary" onClick={() => useAlpacaStore.getState().openModal("twelvedata")}>
                    API-Verbindungen öffnen
                  </button>
                ) : null}
                <button className="button" onClick={() => window.location.reload()}>
                  Reload chart
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}
      {simulated || status === "simulation" ? (
        <div className="simulation-tag">
          <span className="status-dot amber" />
          SIMULATED DATA
        </div>
      ) : null}
      <div className="chart-floating-controls">
        {type === "footprint" ? (
          <IconButton
            label={
              pinnedFootprint
                ? "Gepinnte Live-Footprint-Kerze ausblenden"
                : "Aktuelle Footprint-Kerze in fester Größe anpinnen"
            }
            aria-pressed={pinnedFootprint}
            className={`footprint-pin-toggle${pinnedFootprint ? " active" : ""}`}
            onClick={togglePinnedFootprint}
          >
            <Pin size={14} />
          </IconButton>
        ) : null}
        <IconButton
          label="Fit all loaded bars"
          onClick={() =>
            useChartStore
              .getState()
              .set({ command: { id: Date.now(), kind: "fit" } })
          }
        >
          <Maximize2 size={14} />
        </IconButton>
        <IconButton
          label="Reset to recent candles (Alt+R)"
          onClick={() =>
            useChartStore
              .getState()
              .set({ command: { id: Date.now(), kind: "recent" } })
          }
        >
          <RotateCcw size={14} />
        </IconButton>
      </div>
      <ChartCurrencyButton symbol={symbol} />
      <button
        className="price-alert-hint"
        title="Create an alert at the current price. Right-click the price scale for a custom price."
        aria-label="Create alert at current price"
        onClick={() =>
          useChartStore
            .getState()
            .set({ alertDraft: currentPriceAlertDraft() })
        }
      >
        <Plus size={13} />
      </button>
    </section>
  );
}

