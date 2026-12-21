"use client";
import { useState } from "react";
import { BellPlus, Check, Layers, ExternalLink, EyeOff, RefreshCw } from "lucide-react";
import { useDismiss } from "./WorkspaceMenus";
import { useChartStore } from "@/stores/useChartStore";
import { useLinkStore } from "@/stores/useLinkStore";
import { useOptionsChain } from "@/hooks/useOptionsChain";
import { PRIMARY_CELL } from "@/hooks/useOverlays";
import { setOverlay } from "@/lib/chart/overlays";
import { createQuickLevelAlert } from "@/lib/alerts/quickLevelAlert";
import {
  computeOptionsPriceScale,
  formatCompactCount,
  formatCompactUsd,
  resolveOptionsTarget,
  type OptionsWallsOverlayConfig,
} from "@/lib/market/optionsAnalytics";
import { openAffenTerminalWindow } from "@/lib/windowScope";

const QUICK_SYMBOLS = [
  { label: "SPY", symbol: "YF:SPY" },
  { label: "QQQ", symbol: "YF:QQQ" },
  { label: "NVDA", symbol: "YF:NVDA" },
  { label: "AAPL", symbol: "YF:AAPL" },
  { label: "BTC", symbol: "BTCUSDT" },
];

function fmtStrike(price: number): string {
  return price >= 1000 ? `$${Math.round(price).toLocaleString("en-US")}` : `$${price.toFixed(price % 1 === 0 ? 0 : 2)}`;
}

function fmtDistPct(level: number, spot: number | undefined): string {
  if (!spot || !(spot > 0)) return "";
  const pct = ((level - spot) / spot) * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

export function OptionsWallsButton() {
  const on = useChartStore((s) => s.optionsWallsOn);
  const config = useChartStore((s) => s.optionsWallsConfig);
  const symbol = useChartStore((s) => s.symbol);
  const liveQuotePrice = useChartStore((s) => s.quotes[s.symbol]?.price);
  const lastCandleClose = useChartStore((s) => s.candles[s.candles.length - 1]?.close);
  const [open, setOpen] = useState(false);
  const [alertedKey, setAlertedKey] = useState<string | null>(null);
  const ref = useDismiss(open, () => setOpen(false));
  const target = resolveOptionsTarget(symbol);
  const expiry = config.expiryMode === "nearest" ? "nearest" : "near";
  const { data, loading, error, refresh } = useOptionsChain(symbol, expiry, open || on);

  const chartPrice = liveQuotePrice && liveQuotePrice > 0 ? liveQuotePrice : lastCandleClose;
  const scale = data
    ? computeOptionsPriceScale(data.spot, chartPrice, Boolean(target?.scaleToChartPrice))
    : 1;
  const spotRef = chartPrice && chartPrice > 0 ? chartPrice : data ? data.spot * scale : undefined;

  const patchConfig = (patch: Partial<OptionsWallsOverlayConfig>) =>
    useChartStore.getState().set({ optionsWallsConfig: { ...config, ...patch } });

  const createWallAlert = (label: string, level: number) => {
    const res = createQuickLevelAlert({
      symbol,
      price: level,
      currentPrice: spotRef,
      label,
    });
    if (res.alert) {
      setAlertedKey(label);
      setTimeout(() => setAlertedKey((prev) => (prev === label ? null : prev)), 2000);
    }
  };

  const openDashboard = () => {
    setOpen(false);
    const link = useLinkStore.getState();
    const group = link.group === "off" ? "red" : link.group;
    const t = target?.ticker ?? "SPY";
    // Open embedded terminal panel first on mobile/compact, or dedicated window on desktop
    useChartStore.getState().set({ bottomOpen: true, bottomTab: "terminal" });
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("affentrader:terminal-view", { detail: { view: "optionsflow", ticker: t } }));
    }
    if (typeof window !== "undefined" && window.innerWidth >= 1024) {
      if (link.group === "off") link.setGroup("red");
      openAffenTerminalWindow("optionsflow", t, group);
    }
  };

  return (
    <div ref={ref} className="toolbar-popover-host">
      <button
        type="button"
        className={`toolbar-button options-walls-toolbar-button ${on ? "active" : ""}`}
        aria-label="Optionsflow"
        title="Put/Call Walls, Gamma Flip, Max Pain & Expected Move (inkl. tokenisierte Aktien auf Hyperliquid, Bybit & Binance)"
        aria-pressed={on}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Layers size={18} />
        <span>Optionsflow{on && data?.callWall && data?.putWall ? <span aria-hidden="true"> ●</span> : null}</span>
      </button>
      {open ? (
        <div className="tv-popover options-walls-popover" role="dialog" aria-label="Options Walls Einstellungen">
          <div className="options-popover-head">
            <strong>Put/Call Walls &amp; GEX</strong>
            <span className="options-free-badge">Kein API-Key</span>
          </div>
          {target?.mappedFrom && (
            <p className="form-help" style={{ margin: 0 }}>
              Tokenisiert erkannt: US-Options-Levels von <strong>{target.display}</strong>
              {target.scaleToChartPrice ? " (auf Chart-Preis skaliert)" : " (1:1 übernommen)"}
            </p>
          )}
          <label className="sync-option">
            <span>Levels direkt im Chart anzeigen</span>
            <input
              type="checkbox"
              checked={on}
              onChange={(e) => useChartStore.getState().set({ optionsWallsOn: e.target.checked })}
            />
          </label>
          <label className="sync-option">
            <span>Call Wall &amp; Put Wall (OI)</span>
            <input
              type="checkbox"
              checked={config.showWalls}
              onChange={(e) => patchConfig({ showWalls: e.target.checked })}
            />
          </label>
          <label className="sync-option">
            <span>Gamma Flip (Zero Gamma)</span>
            <input
              type="checkbox"
              checked={config.showGammaFlip}
              onChange={(e) => patchConfig({ showGammaFlip: e.target.checked })}
            />
          </label>
          <label className="sync-option">
            <span>Max Pain</span>
            <input
              type="checkbox"
              checked={config.showMaxPain}
              onChange={(e) => patchConfig({ showMaxPain: e.target.checked })}
            />
          </label>
          <label className="sync-option">
            <span>Expected Move (±1σ)</span>
            <input
              type="checkbox"
              checked={config.showExpectedMove}
              onChange={(e) => patchConfig({ showExpectedMove: e.target.checked })}
            />
          </label>
          <label className="sync-option">
            <span>Verfalls-Fenster</span>
            <select
              value={config.expiryMode}
              onChange={(e) => patchConfig({ expiryMode: e.target.value === "nearest" ? "nearest" : "near" })}
            >
              <option value="near">Nahe Verfälle (3×)</option>
              <option value="nearest">Nächster Verfall</option>
            </select>
          </label>
          <hr />
          {!target ? (
            <div className="options-popover-empty">
              <p className="form-help">
                Für das aktuelle Symbol ist keine kostenlose Optionskette verfügbar. Unterstützt werden US-Aktien/ETFs, tokenisierte Werte (Hyperliquid, Bybit, Binance, Kraken) sowie BTC/ETH/SOL:
              </p>
              <div className="options-quick-chips">
                {QUICK_SYMBOLS.map((q) => (
                  <button
                    key={q.symbol}
                    type="button"
                    className="options-chip"
                    onClick={() => useChartStore.getState().set({ symbol: q.symbol, optionsWallsOn: true })}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>
          ) : loading && !data ? (
            <p className="form-help">Lade Optionskette für {target.display}…</p>
          ) : error && !data ? (
            <p className="form-help">{error}</p>
          ) : data ? (
            <div className="options-popover-summary">
              <div className="options-popover-meta">
                <span>
                  {data.display} · {data.includedExpirations.length} Verfall{data.includedExpirations.length === 1 ? "" : "e"}
                </span>
                <button type="button" className="icon-button" aria-label="Optionsdaten aktualisieren" onClick={refresh}>
                  <RefreshCw size={13} />
                </button>
              </div>
              <div className="options-mini-grid">
                <div className="options-mini-row call">
                  <span>Call Wall</span>
                  <span className="options-mini-val">
                    <strong className="mono">
                      {data.callWall
                        ? `${fmtStrike(data.callWall.strike * scale)} (${formatCompactCount(data.callWall.openInterest)})`
                        : "—"}
                    </strong>
                    {data.callWall ? (
                      <>
                        <small className="mono options-mini-dist">
                          {fmtDistPct(data.callWall.strike * scale, spotRef)}
                        </small>
                        <button
                          type="button"
                          className={`icon-button options-mini-alert${alertedKey === "Call Wall" ? " alerted" : ""}`}
                          aria-label="1-Klick-Alarm auf Call Wall"
                          title="1-Klick Preis-Alarm auf Call Wall"
                          onClick={() => createWallAlert("Call Wall", data.callWall!.strike * scale)}
                        >
                          {alertedKey === "Call Wall" ? <Check size={12} /> : <BellPlus size={12} />}
                        </button>
                      </>
                    ) : null}
                  </span>
                </div>
                <div className="options-mini-row put">
                  <span>Put Wall</span>
                  <span className="options-mini-val">
                    <strong className="mono">
                      {data.putWall
                        ? `${fmtStrike(data.putWall.strike * scale)} (${formatCompactCount(data.putWall.openInterest)})`
                        : "—"}
                    </strong>
                    {data.putWall ? (
                      <>
                        <small className="mono options-mini-dist">
                          {fmtDistPct(data.putWall.strike * scale, spotRef)}
                        </small>
                        <button
                          type="button"
                          className={`icon-button options-mini-alert${alertedKey === "Put Wall" ? " alerted" : ""}`}
                          aria-label="1-Klick-Alarm auf Put Wall"
                          title="1-Klick Preis-Alarm auf Put Wall"
                          onClick={() => createWallAlert("Put Wall", data.putWall!.strike * scale)}
                        >
                          {alertedKey === "Put Wall" ? <Check size={12} /> : <BellPlus size={12} />}
                        </button>
                      </>
                    ) : null}
                  </span>
                </div>
                <div className="options-mini-row gamma">
                  <span>Gamma Flip</span>
                  <span className="options-mini-val">
                    <strong className="mono">{data.gammaFlip !== null ? fmtStrike(data.gammaFlip * scale) : "—"}</strong>
                    {data.gammaFlip !== null ? (
                      <>
                        <small className="mono options-mini-dist">
                          {fmtDistPct(data.gammaFlip * scale, spotRef)}
                        </small>
                        <button
                          type="button"
                          className={`icon-button options-mini-alert${alertedKey === "Gamma Flip" ? " alerted" : ""}`}
                          aria-label="1-Klick-Alarm auf Gamma Flip"
                          title="1-Klick Preis-Alarm auf Gamma Flip"
                          onClick={() => createWallAlert("Gamma Flip", data.gammaFlip! * scale)}
                        >
                          {alertedKey === "Gamma Flip" ? <Check size={12} /> : <BellPlus size={12} />}
                        </button>
                      </>
                    ) : null}
                  </span>
                </div>
                <div className="options-mini-row pain">
                  <span>Max Pain</span>
                  <span className="options-mini-val">
                    <strong className="mono">{data.maxPain !== null ? fmtStrike(data.maxPain * scale) : "—"}</strong>
                    {data.maxPain !== null ? (
                      <>
                        <small className="mono options-mini-dist">
                          {fmtDistPct(data.maxPain * scale, spotRef)}
                        </small>
                        <button
                          type="button"
                          className={`icon-button options-mini-alert${alertedKey === "Max Pain" ? " alerted" : ""}`}
                          aria-label="1-Klick-Alarm auf Max Pain"
                          title="1-Klick Preis-Alarm auf Max Pain"
                          onClick={() => createWallAlert("Max Pain", data.maxPain! * scale)}
                        >
                          {alertedKey === "Max Pain" ? <Check size={12} /> : <BellPlus size={12} />}
                        </button>
                      </>
                    ) : null}
                  </span>
                </div>
                <div className="options-mini-row em">
                  <span>Expected Move</span>
                  <strong className="mono">
                    {data.expectedMovePct !== null && data.expectedMoveUsd !== null
                      ? `±${data.expectedMovePct.toFixed(1)}% (±$${(data.expectedMoveUsd * scale).toFixed(data.expectedMoveUsd * scale >= 100 ? 0 : 2)})`
                      : "—"}
                  </strong>
                </div>
                <div className="options-mini-row">
                  <span>Net GEX / P/C</span>
                  <strong className="mono">
                    {formatCompactUsd(data.netGexUsd)} · {data.pcRatioOi !== null ? data.pcRatioOi.toFixed(2) : "—"}
                  </strong>
                </div>
              </div>
            </div>
          ) : null}
          <div className="options-popover-actions">
            <button type="button" className="button primary options-popover-cta" onClick={openDashboard}>
              <ExternalLink size={14} />
              <span>Vollständige Options-Analyse</span>
            </button>
            {on ? (
              <button
                type="button"
                className="button options-popover-disable"
                onClick={() => {
                  useChartStore.getState().set({ optionsWallsOn: false });
                  setOverlay(PRIMARY_CELL, "options", []);
                  setOpen(false);
                }}
              >
                <EyeOff size={14} />
                <span>Walls ausblenden</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
