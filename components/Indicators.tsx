"use client";
import { useCallback, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Search,
  Activity,
  Plus,
  Check,
  Code2,
  Eye,
  EyeOff,
  SlidersHorizontal,
  Trash2,
  ChevronDown,
  ChevronUp,
  Ellipsis,
  X,
  Layers,
  Sparkles,
  ScanSearch,
  ArrowLeft,
  BellPlus,
  ExternalLink,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { useChartStore } from "@/stores/useChartStore";
import { useLinkStore } from "@/stores/useLinkStore";
import { INDICATORS } from "@/lib/indicators/catalog";
import { indicatorHandles } from "@/hooks/useVelaChart";
import { useOptionsChain } from "@/hooks/useOptionsChain";
import { PRIMARY_CELL } from "@/hooks/useOverlays";
import { setOverlay } from "@/lib/chart/overlays";
import {
  computeOptionsPriceScale,
  formatCompactCount,
  formatCompactUsd,
  resolveOptionsTarget,
  type OptionsWallsOverlayConfig,
} from "@/lib/market/optionsAnalytics";
import {
  analyzeChart,
  buildAiAnalysisOverlays,
  type AiAnalysisLayerConfig,
} from "@/lib/analysis/aiChartAnalysis";
import { backtestAiChartAnalysis } from "@/lib/analysis/aiBacktest";
import { stageAiTradeTicket } from "@/lib/analysis/stageAiTradeTicket";
import { allPatternIds, DEFAULT_PATTERN_OPTIONS, type PatternOptions } from "@/lib/patterns";
import { openAffenTerminalWindow } from "@/lib/windowScope";
import { useIndicatorLegendRows } from "@/hooks/useChartReadout";
import { statusLinePreferences, studyArguments } from "@/lib/chart/statusLine";
import { showsIndicatorValues } from "@/lib/indicators/presentation";
import { CVD_CANDLE_COLORS } from "@/lib/orderflow/cvdSettings";
import { tpoOverlayInputVisible } from "@/lib/orderflow/tpoOverlay";
import { footprintOverlayInputVisible } from "@/lib/orderflow/footprintOverlay";
import { validChartColor } from "@/lib/chart/appearance";
import { visibleProfileInputs } from "@/lib/orderflow/visibleProfileInputs";
import { volumeProfileInputVisible } from "@/lib/orderflow/volumeProfileSettings";
import { tailsInputVisible } from "@/lib/orderflow/volumeTails";
import type {
  DrawingTool,
  IndicatorDefinition,
  IndicatorInstance,
} from "@/types/trading";
import { IconButton, Modal } from "./ui";
export function addStudy(def: IndicatorDefinition) {
  const store = useChartStore.getState();
  if (def.id === "tpo") {
    store.set({ chartType: def.id, indicatorsOpen: false });
    return;
  }
  if (def.id === "derived") {
    store.set({ derivedOpen: true, indicatorsOpen: false });
    return;
  }
  if (def.id === "anchored-vwap" || def.id === "fixed-profile" || def.id === "fixed-tails") {
    store.set({ drawing: def.id as DrawingTool, indicatorsOpen: false });
    store.toast(
      def.name,
      def.id === "anchored-vwap"
        ? "Click a candle to anchor the VWAP."
        : def.id === "fixed-tails" ? "Click start and end candles. Enter after the start leaves the end open."
        : "Click the starting and ending candles to define the profile.",
    );
    return;
  }
  if (
    ["volume", "cvd", "depth-heatmap", "liquidation-heatmap"].includes(def.id) &&
    store.indicators.some((i) => i.definitionId === def.id)
  ) {
    store.toast("Study already added", `${def.name} is already on this chart.`);
    return;
  }
  store.addIndicator({
    id: crypto.randomUUID(),
    definitionId: def.id,
    name: def.shortName,
    visible: true,
    inputs: { ...def.defaults },
    color: ["#8e91ff", "#32b99b", "#f7b955", "#ed6675"][
      store.indicators.length % 4
    ],
    lineWidth: 2,
    source: "close",
    script: def.script,
  });
}
const AI_LAYER_LABELS: Array<{ key: keyof AiAnalysisLayerConfig; label: string }> = [
  { key: "structure", label: "Struktur & Trend" },
  { key: "elliott", label: "Elliott Wave" },
  { key: "zones", label: "OB & FVG" },
  { key: "levels", label: "S/R, Liq & POC" },
  { key: "fib", label: "Fib Pocket" },
  { key: "tradePlan", label: "Setup (SL/TP)" },
];

function fmtAiPrice(p: number): string {
  const abs = Math.abs(p);
  if (abs >= 1000) return `$${p.toLocaleString("en-US", { maximumFractionDigits: 1 })}`;
  if (abs >= 10) return `$${p.toFixed(2)}`;
  if (abs >= 1) return `$${p.toFixed(3)}`;
  return `$${p.toFixed(5)}`;
}

export function IndicatorPicker() {
  const open = useChartStore((s) => s.indicatorsOpen);
  if (!open) return null;
  return <IndicatorPickerModal />;
}

function IndicatorPickerModal() {
  const smartTab = useChartStore((s) => s.indicatorsSmartTab),
    symbol = useChartStore((s) => s.symbol),
    timeframe = useChartStore((s) => s.timeframe),
    barCount = useChartStore((s) => s.candles.length),
    lastClosedTime = useChartStore((s) => s.candles[s.candles.length - 2]?.time ?? 0),
    extras = useChartStore((s) => s.nativeCatalog),
    active = useChartStore((s) => s.indicators),
    optionsWallsOn = useChartStore((s) => s.optionsWallsOn),
    optionsWallsConfig = useChartStore((s) => s.optionsWallsConfig),
    aiAnalysisOn = useChartStore((s) => s.aiAnalysisOn),
    aiAnalysisLayers = useChartStore((s) => s.aiAnalysisLayers),
    aiAnalysisReport = useChartStore((s) => s.aiAnalysisReport),
    patternsOn = useChartStore((s) => s.patternsOn),
    patternOptions = useChartStore((s) => s.patternOptions),
    patternHits = useChartStore((s) => s.patternHits);
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState("All studies");
  const patternList = useMemo(() => allPatternIds(), []);
  const smartAiBacktest = useMemo(() => {
    if (smartTab !== "ai" || barCount < 75 || lastClosedTime < 0) return null;
    const candles = useChartStore.getState().candles;
    const windowBars = candles.length > 360 ? candles.slice(-360) : candles;
    return backtestAiChartAnalysis({
      symbol,
      timeframe,
      bars: windowBars,
      warmupBars: 60,
      stepBars: 1,
      minConfidence: 64,
      maxEntryWaitBars: 4,
      maxHoldBars: 36,
      roundTripCostBps: 10,
    });
  }, [smartTab, barCount, lastClosedTime, symbol, timeframe]);
  const optionsExpiry = optionsWallsConfig.expiryMode === "nearest" ? "nearest" : "near";
  const optionsChain = useOptionsChain(symbol, optionsExpiry, smartTab === "options");
  const close = useCallback(
    () => useChartStore.getState().set({ indicatorsOpen: false, indicatorsSmartTab: null }),
    [],
  );

  const setSmartTab = (tab: "options" | "ai" | "patterns" | null) =>
    useChartStore.getState().set({ indicatorsSmartTab: smartTab === tab ? null : tab });

  const patchOptionsConfig = (patch: Partial<OptionsWallsOverlayConfig>) =>
    useChartStore.getState().set({ optionsWallsConfig: { ...optionsWallsConfig, ...patch } });

  const patchPatternOptions = (patch: Partial<PatternOptions>) =>
    useChartStore.getState().set({ patternOptions: { ...patternOptions, ...patch } });

  const togglePatternId = (id: string) =>
    patchPatternOptions({
      disabled: patternOptions.disabled.includes(id)
        ? patternOptions.disabled.filter((d) => d !== id)
        : [...patternOptions.disabled, id],
    });

  const toggleAiLayer = (key: keyof AiAnalysisLayerConfig) => {
    const current = aiAnalysisLayers[key] ?? true;
    const nextLayers = { ...aiAnalysisLayers, [key]: !current };
    useChartStore.getState().set({ aiAnalysisLayers: nextLayers });
    if (aiAnalysisReport) {
      setOverlay(PRIMARY_CELL, "ai-analysis", buildAiAnalysisOverlays(aiAnalysisReport, nextLayers));
    }
  };

  const reanalyzeAi = () => {
    const state = useChartStore.getState();
    if (state.candles.length < 20) return;
    const report = analyzeChart({
      symbol: state.symbol,
      timeframe: state.timeframe,
      bars: state.candles,
    });
    state.set({ aiAnalysisOn: true, aiAnalysisReport: report });
    setOverlay(PRIMARY_CELL, "ai-analysis", buildAiAnalysisOverlays(report, state.aiAnalysisLayers));
  };

  const openOptionsDashboard = () => {
    const target = resolveOptionsTarget(symbol);
    const link = useLinkStore.getState();
    const group = link.group === "off" ? "red" : link.group;
    if (link.group === "off") link.setGroup("red");
    openAffenTerminalWindow("optionsflow", target?.ticker || "SPY", group);
    close();
  };

  const toggleOptionsWalls = () => {
    const state = useChartStore.getState();
    const next = !state.optionsWallsOn;
    state.set({ optionsWallsOn: next, ...(next ? { indicatorsOpen: false, indicatorsSmartTab: null } : {}) });
    if (!next) setOverlay(PRIMARY_CELL, "options", []);
  };

  const toggleAiAnalysis = () => {
    const state = useChartStore.getState();
    const next = !state.aiAnalysisOn;
    if (!next) {
      state.set({ aiAnalysisOn: false, aiAnalysisReport: null });
      setOverlay(PRIMARY_CELL, "ai-analysis", []);
      return;
    }
    if (state.candles.length >= 20) {
      const report = analyzeChart({
        symbol: state.symbol,
        timeframe: state.timeframe,
        bars: state.candles,
      });
      state.set({ aiAnalysisOn: true, aiAnalysisReport: report, indicatorsOpen: false, indicatorsSmartTab: null });
      setOverlay(PRIMARY_CELL, "ai-analysis", buildAiAnalysisOverlays(report, state.aiAnalysisLayers));
      state.toast(`AI Analyse · ${report.setupQuality}`, report.headline);
    } else {
      state.set({ aiAnalysisOn: true, indicatorsOpen: false, indicatorsSmartTab: null });
    }
  };

  const togglePatterns = () => {
    const state = useChartStore.getState();
    const next = !state.patternsOn;
    state.set({ patternsOn: next, ...(next ? { indicatorsOpen: false, indicatorsSmartTab: null } : {}) });
    if (!next) setOverlay(PRIMARY_CELL, "patterns", []);
  };

  const optionsTarget = resolveOptionsTarget(symbol);
  const catalog = [...INDICATORS, ...extras],
    results = catalog.filter(
      (d) =>
        (category === "All studies" || d.category === category) &&
        `${d.name} ${d.shortName}`.toLowerCase().includes(query.toLowerCase()),
    );

  return (
    <Modal
      title="Indicators & strategies"
      onClose={close}
      className="indicator-modal"
    >
      <div className="search-field">
        <Search size={18} />
        <input
          aria-label="Search indicators"
          placeholder="Search indicators, strategies & flow"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim() && smartTab) {
              useChartStore.getState().set({ indicatorsSmartTab: null });
            }
          }}
        />
      </div>
      {!query.trim() ? (
        <section className="indicator-smart-tools" aria-label="Smart-Analyse & Overlays">
          <div className="indicator-smart-tools-head">
            <span>Pro-Overlays</span>
            <span>Tippen: An/Aus · ⚙ Config</span>
          </div>
          <div className="indicator-smart-grid">
            <div className={`indicator-smart-item${optionsWallsOn ? " active" : ""}${smartTab === "options" ? " configuring" : ""}`}>
              <button
                type="button"
                className={`indicator-smart-card${optionsWallsOn ? " active" : ""}`}
                aria-pressed={optionsWallsOn}
                onClick={toggleOptionsWalls}
              >
                <span className="indicator-smart-icon" aria-hidden="true">
                  <Layers size={16} />
                </span>
                <span className="indicator-smart-copy">
                  <strong>Optionsflow</strong>
                  <small>Put/Call Walls &amp; GEX</small>
                </span>
                <span className="indicator-smart-state">
                  {optionsWallsOn ? "Aktiv" : "Aus"}
                </span>
              </button>
              <button
                type="button"
                className={`indicator-smart-gear${smartTab === "options" ? " open" : ""}`}
                aria-label="Optionsflow Einstellungen"
                title="Optionsflow Einstellungen"
                aria-expanded={smartTab === "options"}
                onClick={() => setSmartTab("options")}
              >
                <SlidersHorizontal size={15} />
              </button>
            </div>
            <div className={`indicator-smart-item${aiAnalysisOn ? " active" : ""}${smartTab === "ai" ? " configuring" : ""}`}>
              <button
                type="button"
                className={`indicator-smart-card${aiAnalysisOn ? " active" : ""}`}
                aria-pressed={aiAnalysisOn}
                onClick={toggleAiAnalysis}
              >
                <span className="indicator-smart-icon" aria-hidden="true">
                  <Sparkles size={16} />
                </span>
                <span className="indicator-smart-copy">
                  <strong>AI Chartanalyse</strong>
                  <small>Struktur, OB/FVG &amp; Setup</small>
                </span>
                <span className="indicator-smart-state">
                  {aiAnalysisOn ? (aiAnalysisReport?.setupQuality ?? "Aktiv") : "Aus"}
                </span>
              </button>
              <button
                type="button"
                className={`indicator-smart-gear${smartTab === "ai" ? " open" : ""}`}
                aria-label="AI Chartanalyse Einstellungen"
                title="AI Chartanalyse Einstellungen"
                aria-expanded={smartTab === "ai"}
                onClick={() => setSmartTab("ai")}
              >
                <SlidersHorizontal size={15} />
              </button>
            </div>
            <div className={`indicator-smart-item patterns${patternsOn ? " active" : ""}${smartTab === "patterns" ? " configuring" : ""}`}>
              <button
                type="button"
                className={`indicator-smart-card patterns${patternsOn ? " active" : ""}`}
                aria-pressed={patternsOn}
                onClick={togglePatterns}
              >
                <span className="indicator-smart-icon" aria-hidden="true">
                  <ScanSearch size={16} />
                </span>
                <span className="indicator-smart-copy">
                  <strong>Pattern Recognition</strong>
                  <small>Candle- &amp; Chart-Muster</small>
                </span>
                <span className="indicator-smart-state">
                  {patternsOn ? (patternHits.length ? `${patternHits.length} aktiv` : "Aktiv") : "Aus"}
                </span>
              </button>
              <button
                type="button"
                className={`indicator-smart-gear${smartTab === "patterns" ? " open" : ""}`}
                aria-label="Pattern Recognition Einstellungen"
                title="Pattern Recognition Einstellungen"
                aria-expanded={smartTab === "patterns"}
                onClick={() => setSmartTab("patterns")}
              >
                <SlidersHorizontal size={15} />
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {smartTab && !query.trim() ? (
        <div className="indicator-smart-settings" role="region" aria-label="Pro-Overlay Einstellungen">
          <div className="indicator-smart-settings-head">
            <button
              type="button"
              className="button small"
              onClick={() => useChartStore.getState().set({ indicatorsSmartTab: null })}
            >
              <ArrowLeft size={14} />
              <span>Indikatoren</span>
            </button>
            <strong>
              {smartTab === "options"
                ? "Optionsflow · Put/Call Walls & GEX"
                : smartTab === "ai"
                  ? "AI Chartanalyse v2 · Ebenen & Analyse"
                  : "Pattern Recognition · Einstellungen"}
            </strong>
            <button type="button" className="button primary small" onClick={close}>
              Fertig
            </button>
          </div>

          {smartTab === "options" ? (
            <div className="indicator-smart-settings-body">
              {optionsTarget?.mappedFrom ? (
                <p className="form-help" style={{ margin: 0 }}>
                  Tokenisiert erkannt: US-Options-Levels von <strong>{optionsTarget.display}</strong>
                  {optionsTarget.scaleToChartPrice ? " (auf Chart-Preis skaliert)" : " (1:1 übernommen)"}
                </p>
              ) : null}
              <label className="sync-option">
                <span>Levels direkt im Chart anzeigen</span>
                <input
                  type="checkbox"
                  checked={optionsWallsOn}
                  onChange={(e) => {
                    useChartStore.getState().set({ optionsWallsOn: e.target.checked });
                    if (!e.target.checked) setOverlay(PRIMARY_CELL, "options", []);
                  }}
                />
              </label>
              <label className="sync-option">
                <span>Call Wall &amp; Put Wall (OI)</span>
                <input
                  type="checkbox"
                  checked={optionsWallsConfig.showWalls}
                  onChange={(e) => patchOptionsConfig({ showWalls: e.target.checked })}
                />
              </label>
              <label className="sync-option">
                <span>Gamma Flip (Zero Gamma)</span>
                <input
                  type="checkbox"
                  checked={optionsWallsConfig.showGammaFlip}
                  onChange={(e) => patchOptionsConfig({ showGammaFlip: e.target.checked })}
                />
              </label>
              <label className="sync-option">
                <span>Max Pain</span>
                <input
                  type="checkbox"
                  checked={optionsWallsConfig.showMaxPain}
                  onChange={(e) => patchOptionsConfig({ showMaxPain: e.target.checked })}
                />
              </label>
              <label className="sync-option">
                <span>Expected Move (±1σ)</span>
                <input
                  type="checkbox"
                  checked={optionsWallsConfig.showExpectedMove}
                  onChange={(e) => patchOptionsConfig({ showExpectedMove: e.target.checked })}
                />
              </label>
              <label className="sync-option">
                <span>Verfalls-Fenster</span>
                <select
                  value={optionsWallsConfig.expiryMode}
                  onChange={(e) =>
                    patchOptionsConfig({ expiryMode: e.target.value === "nearest" ? "nearest" : "near" })
                  }
                >
                  <option value="near">Nahe Verfälle (3×)</option>
                  <option value="nearest">Nächster Verfall</option>
                </select>
              </label>
              {optionsChain.data ? (() => {
                const d = optionsChain.data;
                const state = useChartStore.getState();
                const qPrice = state.quotes[symbol]?.price;
                const cPrice = state.candles[state.candles.length - 1]?.close;
                const refPrice = qPrice && qPrice > 0 ? qPrice : cPrice;
                const scale = computeOptionsPriceScale(d.spot, refPrice, Boolean(optionsTarget?.scaleToChartPrice));
                const createWallAlert = (label: string, level: number) => {
                  useChartStore.getState().set({
                    alertDraft: {
                      symbol,
                      name: `${d.display} ${label} (${fmtAiPrice(level)})`,
                      price: level,
                      source: "manual",
                    },
                  });
                  close();
                };
                return (
                  <div className="options-popover-summary">
                    <div className="options-popover-meta">
                      <span>
                        {d.display} · {d.includedExpirations.length} Verfall{d.includedExpirations.length === 1 ? "" : "e"}
                      </span>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Optionsdaten aktualisieren"
                        onClick={optionsChain.refresh}
                      >
                        <RefreshCw size={13} />
                      </button>
                    </div>
                    <div className="options-mini-grid">
                      <div className="options-mini-row call">
                        <span>Call Wall</span>
                        <span className="options-mini-val">
                          <strong className="mono">
                            {d.callWall
                              ? `${fmtAiPrice(d.callWall.strike * scale)} (${formatCompactCount(d.callWall.openInterest)})`
                              : "—"}
                          </strong>
                          {d.callWall ? (
                            <button
                              type="button"
                              className="icon-button options-mini-alert"
                              aria-label="Alarm auf Call Wall"
                              onClick={() => createWallAlert("Call Wall", d.callWall!.strike * scale)}
                            >
                              <BellPlus size={12} />
                            </button>
                          ) : null}
                        </span>
                      </div>
                      <div className="options-mini-row put">
                        <span>Put Wall</span>
                        <span className="options-mini-val">
                          <strong className="mono">
                            {d.putWall
                              ? `${fmtAiPrice(d.putWall.strike * scale)} (${formatCompactCount(d.putWall.openInterest)})`
                              : "—"}
                          </strong>
                          {d.putWall ? (
                            <button
                              type="button"
                              className="icon-button options-mini-alert"
                              aria-label="Alarm auf Put Wall"
                              onClick={() => createWallAlert("Put Wall", d.putWall!.strike * scale)}
                            >
                              <BellPlus size={12} />
                            </button>
                          ) : null}
                        </span>
                      </div>
                      <div className="options-mini-row gamma">
                        <span>Gamma Flip</span>
                        <span className="options-mini-val">
                          <strong className="mono">{d.gammaFlip !== null ? fmtAiPrice(d.gammaFlip * scale) : "—"}</strong>
                          {d.gammaFlip !== null ? (
                            <button
                              type="button"
                              className="icon-button options-mini-alert"
                              aria-label="Alarm auf Gamma Flip"
                              onClick={() => createWallAlert("Gamma Flip", d.gammaFlip! * scale)}
                            >
                              <BellPlus size={12} />
                            </button>
                          ) : null}
                        </span>
                      </div>
                      <div className="options-mini-row pain">
                        <span>Max Pain</span>
                        <span className="options-mini-val">
                          <strong className="mono">{d.maxPain !== null ? fmtAiPrice(d.maxPain * scale) : "—"}</strong>
                          {d.maxPain !== null ? (
                            <button
                              type="button"
                              className="icon-button options-mini-alert"
                              aria-label="Alarm auf Max Pain"
                              onClick={() => createWallAlert("Max Pain", d.maxPain! * scale)}
                            >
                              <BellPlus size={12} />
                            </button>
                          ) : null}
                        </span>
                      </div>
                      <div className="options-mini-row">
                        <span>Net GEX / P/C</span>
                        <strong className="mono">
                          {formatCompactUsd(d.netGexUsd)} · {d.pcRatioOi !== null ? d.pcRatioOi.toFixed(2) : "—"}
                        </strong>
                      </div>
                    </div>
                  </div>
                );
              })() : optionsChain.loading ? (
                <p className="form-help" style={{ margin: 0 }}>Lade Live-Options-Levels…</p>
              ) : null}
              <div className="indicator-smart-settings-actions">
                <button type="button" className="button primary" onClick={openOptionsDashboard}>
                  <ExternalLink size={14} />
                  <span>Vollständige Options-Analyse</span>
                </button>
              </div>
            </div>
          ) : null}

          {smartTab === "ai" ? (
            <div className="indicator-smart-settings-body">
              <label className="sync-option">
                <span>AI Chartanalyse im Chart anzeigen</span>
                <input
                  type="checkbox"
                  checked={aiAnalysisOn}
                  onChange={(e) => {
                    if (e.target.checked) {
                      reanalyzeAi();
                    } else {
                      useChartStore.getState().set({ aiAnalysisOn: false, aiAnalysisReport: null });
                      setOverlay(PRIMARY_CELL, "ai-analysis", []);
                    }
                  }}
                />
              </label>
              <div className="indicator-smart-sublabel">Eingezeichnete Ebenen</div>
              <div className="ai-layers-bar" role="group" aria-label="AI Chartanalyse Ebenen">
                {AI_LAYER_LABELS.map((item) => {
                  const active = aiAnalysisLayers[item.key] ?? true;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      className={`ai-layer-chip${active ? " active" : ""}`}
                      aria-pressed={active}
                      onClick={() => toggleAiLayer(item.key)}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              {aiAnalysisReport ? (
                <div className="indicator-smart-ai-summary">
                  <div className="indicator-smart-ai-badges">
                    <span className={`ai-quality-pill ${aiAnalysisReport.setupQuality === "A+" ? "aplus" : aiAnalysisReport.setupQuality === "B" ? "bsetup" : "wait"}`}>
                      {aiAnalysisReport.setupQuality}
                    </span>
                    <span className={`ai-bias-pill ${aiAnalysisReport.bias}`}>
                      {aiAnalysisReport.bias === "bullish"
                        ? "BULLISCH"
                        : aiAnalysisReport.bias === "bearish"
                          ? "BÄRISCH"
                          : "NEUTRAL"}{" "}
                      · {aiAnalysisReport.confidence}%
                    </span>
                    <span className="mono">
                      ADX {aiAnalysisReport.adx14.toFixed(0)} · RSI {aiAnalysisReport.rsi14 !== null ? aiAnalysisReport.rsi14.toFixed(0) : "—"} · Vol {aiAnalysisReport.relativeVolume.toFixed(1)}×
                    </span>
                  </div>
                  <p className="ai-analysis-headline">{aiAnalysisReport.headline}</p>
                </div>
              ) : null}
              {aiAnalysisReport?.tradePlan ? (
                <div className={`ai-plan-card ${aiAnalysisReport.tradePlan.direction}`}>
                  <header>
                    <strong>
                      <TrendingUp size={13} />{" "}
                      {aiAnalysisReport.setupQuality} {aiAnalysisReport.tradePlan.direction === "long" ? "Long" : "Short"}
                    </strong>
                    <span className="mono">
                      R:R {aiAnalysisReport.tradePlan.riskReward1.toFixed(1)} / {aiAnalysisReport.tradePlan.riskReward2.toFixed(1)}
                    </span>
                  </header>
                  <div className="ai-plan-grid mono">
                    <div>
                      <span>Entry</span>
                      <strong>
                        {fmtAiPrice(aiAnalysisReport.tradePlan.entryLow)}–{fmtAiPrice(aiAnalysisReport.tradePlan.entryHigh)}
                      </strong>
                    </div>
                    <div>
                      <span>Stop (2× ATR)</span>
                      <strong className="sl">{fmtAiPrice(aiAnalysisReport.tradePlan.stopLoss)}</strong>
                    </div>
                    <div>
                      <span>TP 1 (50%)</span>
                      <strong className="tp">{fmtAiPrice(aiAnalysisReport.tradePlan.target1)}</strong>
                    </div>
                    <div>
                      <span>Runner / TP 2</span>
                      <strong className="tp">{fmtAiPrice(aiAnalysisReport.tradePlan.target2)}</strong>
                    </div>
                  </div>
                  <div className="ai-plan-actions">
                    <button
                      type="button"
                      className="button"
                      onClick={() => {
                        const plan = aiAnalysisReport.tradePlan!;
                        useChartStore.getState().set({
                          alertDraft: {
                            symbol,
                            name: `AI ${aiAnalysisReport.setupQuality} ${plan.direction === "long" ? "Long" : "Short"} (${fmtAiPrice(plan.entryMid)})`,
                            price: plan.entryMid,
                            source: "manual",
                          },
                        });
                        close();
                      }}
                    >
                      <BellPlus size={13} />
                      <span>Alarm auf Entry</span>
                    </button>
                    <button
                      type="button"
                      className="button primary"
                      onClick={() => {
                        stageAiTradeTicket(aiAnalysisReport);
                        close();
                      }}
                    >
                      <span>Ticket vorbefüllen (1%)</span>
                    </button>
                  </div>
                </div>
              ) : null}
              {smartAiBacktest ? (
                <div className="ai-bt-strip" aria-label="Walk-Forward Backtest auf Chart-Historie">
                  <div className="ai-bt-head">
                    <strong>
                      <Activity size={12} /> Chart-Backtest ({Math.min(barCount, 360)} Kerzen)
                    </strong>
                    <span className="mono">
                      {smartAiBacktest.trades > 0
                        ? `${smartAiBacktest.trades} Trades · Zero-Look-Ahead`
                        : "Kein Signal im Fenster"}
                    </span>
                  </div>
                  {smartAiBacktest.trades > 0 ? (
                    <div className="ai-bt-grid mono">
                      <div>
                        <span>Winrate</span>
                        <strong>{smartAiBacktest.winRatePct.toFixed(0)}%</strong>
                      </div>
                      <div>
                        <span>Profit Factor</span>
                        <strong className={smartAiBacktest.profitFactor >= 1.1 ? "pos" : smartAiBacktest.profitFactor < 0.9 ? "neg" : ""}>
                          {smartAiBacktest.profitFactor >= 99 ? "∞" : smartAiBacktest.profitFactor.toFixed(2)}
                        </strong>
                      </div>
                      <div>
                        <span>Gesamt-R</span>
                        <strong className={smartAiBacktest.totalR >= 0 ? "pos" : "neg"}>
                          {smartAiBacktest.totalR >= 0 ? "+" : ""}
                          {smartAiBacktest.totalR.toFixed(1)}R
                        </strong>
                      </div>
                      <div>
                        <span>Max DD</span>
                        <strong>{smartAiBacktest.maxDrawdownR.toFixed(1)}R</strong>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div className="indicator-smart-settings-actions">
                <button type="button" className="button" onClick={reanalyzeAi}>
                  <RefreshCw size={14} />
                  <span>Jetzt neu analysieren</span>
                </button>
              </div>
            </div>
          ) : null}

          {smartTab === "patterns" ? (
            <div className="indicator-smart-settings-body">
              <label className="sync-option">
                <span>Muster im Chart erkennen ({patternHits.length} gefunden)</span>
                <input
                  type="checkbox"
                  checked={patternsOn}
                  onChange={(e) => {
                    useChartStore.getState().set({ patternsOn: e.target.checked });
                    if (!e.target.checked) setOverlay(PRIMARY_CELL, "patterns", []);
                  }}
                />
              </label>
              <label className="sync-option">
                <span>Candlestick-Muster</span>
                <input
                  type="checkbox"
                  checked={patternOptions.candlestick}
                  onChange={(e) => patchPatternOptions({ candlestick: e.target.checked })}
                />
              </label>
              <label className="sync-option">
                <span>Elliott Waves (1–5 &amp; A-B-C)</span>
                <input
                  type="checkbox"
                  checked={patternOptions.elliott ?? true}
                  onChange={(e) => patchPatternOptions({ elliott: e.target.checked })}
                />
              </label>
              <label className="sync-option">
                <span>Chart-Muster</span>
                <input
                  type="checkbox"
                  checked={patternOptions.chart}
                  onChange={(e) => patchPatternOptions({ chart: e.target.checked })}
                />
              </label>
              <label className="sync-option">
                <span>Mindest-Konfidenz</span>
                <select
                  value={patternOptions.minConfidence}
                  onChange={(e) => patchPatternOptions({ minConfidence: Number(e.target.value) })}
                >
                  {[0.4, 0.5, 0.6, 0.7].map((v) => (
                    <option key={v} value={v}>
                      {Math.round(v * 100)}%
                    </option>
                  ))}
                </select>
              </label>
              <label className="sync-option">
                <span>Scan-Tiefe (Kerzen)</span>
                <select
                  value={patternOptions.lookback}
                  onChange={(e) => patchPatternOptions({ lookback: Number(e.target.value) })}
                >
                  {[200, 400, 600, 1000, 2000].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <div className="indicator-smart-sublabel">Muster-Katalog</div>
              <div className="pattern-catalog indicator-smart-pattern-grid">
                {patternList.map((p) => (
                  <label key={p.id}>
                    <input
                      type="checkbox"
                      checked={!patternOptions.disabled.includes(p.id)}
                      onChange={() => togglePatternId(p.id)}
                    />
                    <span>{p.name}</span>
                    <small className={p.bias === "bullish" ? "positive" : p.bias === "bearish" ? "negative" : "muted"}>
                      {p.kind === "elliott" ? "EW" : p.kind === "chart" ? "chart" : "candle"}
                    </small>
                  </label>
                ))}
              </div>
              <div className="indicator-smart-settings-actions">
                <button
                  type="button"
                  className="button"
                  onClick={() => useChartStore.getState().set({ patternOptions: DEFAULT_PATTERN_OPTIONS })}
                >
                  Standard wiederherstellen
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="indicator-browser">
          <nav>
            {[
              "All studies",
              "Trend",
              "Momentum",
              "Volatility",
              "Volume",
              "Order flow",
              "Pine Script",
              "Derived",
            ].map((c) => (
              <button
                key={c}
                className={category === c ? "active" : ""}
                onClick={() => setCategory(c)}
              >
                {c === "Pine Script" ? (
                  <Code2 size={16} />
                ) : (
                  <Activity size={16} />
                )}
                <span>{c}</span>
                {c === "All studies" ? <small>{catalog.length}</small> : null}
              </button>
            ))}
          </nav>
          <div className="indicator-results">
            <div className="search-caption">
              <span>STUDY NAME</span>
              <span>ENGINE</span>
            </div>
            {results.map((d) => (
              <button
                key={d.id}
                className="indicator-result"
                onClick={() => addStudy(d)}
              >
                <span>
                  <strong>{d.name}</strong>
                  <small>{d.description}</small>
                </span>
                <span className={`engine-badge ${d.kind}`}>
                  {d.kind === "pine"
                    ? "PineTS"
                    : d.kind === "orderflow"
                      ? "Order flow"
                      : "Native"}
                </span>
                {active.some((i) => i.definitionId === d.id) ? (
                  <Check size={16} className="positive" />
                ) : (
                  <Plus size={16} />
                )}
              </button>
            ))}
            {!results.length ? (
              <div className="empty-state">No matching studies.</div>
            ) : null}
          </div>
        </div>
      )}
      <div className="modal-footnote">
        <Code2 size={14} />
        Have a LuxAlgo script? Paste or import it in the Pine editor. Included
        structure studies are original AffenTerminal implementations.
      </div>
    </Modal>
  );
}
function IndicatorChipValues({ id, label }: { id: string; label: string }) {
  const rows = useIndicatorLegendRows(id);
  if (!rows?.length) return null;
  return <span className="chip-values" aria-label={label}>
    {rows.map((row, index) => <span key={`${index}-${row.label}`} style={{ color: row.color }} title={row.label} aria-label={`${row.label}: ${row.value}`}>{row.value}</span>)}
  </span>;
}

export function IndicatorChips() {
  const indicators = useChartStore((s) => s.indicators);
  const optionsWallsOn = useChartStore((s) => s.optionsWallsOn);
  const aiAnalysisOn = useChartStore((s) => s.aiAnalysisOn);
  const aiAnalysisReport = useChartStore((s) => s.aiAnalysisReport);
  const patternsOn = useChartStore((s) => s.patternsOn);
  const patternHits = useChartStore((s) => s.patternHits);
  const symbol = useChartStore((s) => s.symbol);
  const collapsed = useChartStore(state => state.legendCollapsed);
  const preferences = statusLinePreferences(useChartStore(state => state.statusLine));
  const folded = collapsed || !preferences.indicatorTitles;
  const [actionsId, setActionsId] = useState<string | null>(null);
  const listId = useId();
  const actions = indicators.find(indicator => indicator.id === actionsId);
  const totalActive =
    indicators.length + (optionsWallsOn ? 1 : 0) + (aiAnalysisOn ? 1 : 0) + (patternsOn ? 1 : 0);
  const wallsTarget = optionsWallsOn ? resolveOptionsTarget(symbol) : null;

  const openToolbarOrIndicators = (selector: string, tab: "options" | "ai" | "patterns") => {
    const btn = document.querySelector<HTMLButtonElement>(selector);
    if (btn && btn.offsetParent !== null) {
      btn.click();
    } else {
      useChartStore.getState().set({ indicatorsOpen: true, indicatorsSmartTab: tab });
    }
  };
  const disableWalls = () => {
    useChartStore.getState().set({ optionsWallsOn: false });
    setOverlay(PRIMARY_CELL, "options", []);
  };
  const openWallsPopover = () => openToolbarOrIndicators('[aria-label="Options Walls & GEX"]', "options");
  const disableAi = () => {
    useChartStore.getState().set({ aiAnalysisOn: false, aiAnalysisReport: null });
    setOverlay(PRIMARY_CELL, "ai-analysis", []);
  };
  const openAiPopover = () => openToolbarOrIndicators('[aria-label="AI Chartanalyse"]', "ai");
  const disablePatterns = () => {
    useChartStore.getState().set({ patternsOn: false });
    setOverlay(PRIMARY_CELL, "patterns", []);
  };
  const openPatternsPopover = () => openToolbarOrIndicators('[aria-label="Pattern analysis"]', "patterns");

  const removeFromActions = () => {
    if (!actions) return;
    useChartStore.getState().removeIndicator(actions.id);
    setActionsId(null);
    queueMicrotask(() => {
      const state = useChartStore.getState();
      const hasAny = state.indicators.length > 0 || state.optionsWallsOn || state.aiAnalysisOn || state.patternsOn;
      const selector = hasAny ? ".legend-fold" : ':is(.workspace-toolbar, .phone-chart-actions) [aria-label="Indicators"]';
      document.querySelector<HTMLButtonElement>(selector)?.focus();
    });
  };
  if (totalActive === 0) return null;
  return (
    <div className="study-legend">
    <div className="indicator-chips" id={listId} hidden={folded}>
      {indicators.map((i) => (
        <div
          className={`indicator-chip${i.error ? " has-error" : ""}${!i.visible ? " is-hidden" : ""}`}
          key={i.id}
          data-indicator-id={i.id}
        >
          <span className="study-dot" style={{ background: i.color }} />
          <button
            className="chip-name"
            onClick={() => useChartStore.getState().set({ settingsId: i.id })}
          >
            {i.name}
            {preferences.indicatorArguments && studyArguments(i.inputs, i.definitionId) ? ` ${studyArguments(i.inputs, i.definitionId)}` : ""}
          </button>
          {!folded && showsIndicatorValues(i, preferences.indicatorValues) ? <IndicatorChipValues id={i.id}
            label={`${i.name}${typeof i.inputs.length === "number" ? ` ${i.inputs.length}` : ""} values`} /> : null}
          {i.error ? (
            <span title={i.error} className="negative">
              !
            </span>
          ) : null}
          <span className="chip-actions"><IconButton
            label={`${i.visible ? "Hide" : "Show"} ${i.name}`}
            onClick={() =>
              useChartStore
                .getState()
                .updateIndicator(i.id, { visible: !i.visible })
            }
          >
            {i.visible ? <Eye size={12} /> : <EyeOff size={12} />}
          </IconButton>
          <IconButton
            label={`Settings for ${i.name}`}
            onClick={() => useChartStore.getState().set({ settingsId: i.id })}
          >
            <SlidersHorizontal size={12} />
          </IconButton>
          <IconButton
            label={`Remove ${i.name}`}
            onClick={() => useChartStore.getState().removeIndicator(i.id)}
          >
            <Trash2 size={12} />
          </IconButton></span>
          <IconButton className="chip-more" label={`Actions for ${i.name}${typeof i.inputs.length === "number" ? ` ${i.inputs.length}` : ""}`} onClick={() => setActionsId(i.id)}><Ellipsis size={15}/></IconButton>
        </div>
      ))}
      {optionsWallsOn ? (
        <div className="indicator-chip overlay-legend-chip" data-overlay-id="options-walls">
          <span className="study-dot" style={{ background: "#f59e0b" }} />
          <button
            type="button"
            className="chip-name"
            title="Optionsflow / Put & Call Walls öffnen"
            onClick={openWallsPopover}
          >
            Optionsflow{wallsTarget ? ` · ${wallsTarget.display}` : ""}
          </button>
          <button
            type="button"
            className="icon-button chip-quick-off"
            aria-label="Put/Call Walls deaktivieren"
            title="Put/Call Walls deaktivieren"
            onClick={disableWalls}
          >
            <X size={13} />
          </button>
        </div>
      ) : null}
      {aiAnalysisOn ? (
        <div className="indicator-chip overlay-legend-chip" data-overlay-id="ai-analysis">
          <span className="study-dot" style={{ background: "#ff9e00" }} />
          <button
            type="button"
            className="chip-name"
            title="AI Chartanalyse öffnen"
            onClick={openAiPopover}
          >
            AI Analyse{aiAnalysisReport ? ` · ${aiAnalysisReport.setupQuality} (${aiAnalysisReport.confidence}%)` : ""}
          </button>
          <button
            type="button"
            className="icon-button chip-quick-off"
            aria-label="AI Chartanalyse deaktivieren"
            title="AI Chartanalyse deaktivieren"
            onClick={disableAi}
          >
            <X size={13} />
          </button>
        </div>
      ) : null}
      {patternsOn ? (
        <div className="indicator-chip overlay-legend-chip" data-overlay-id="patterns">
          <span className="study-dot" style={{ background: "#38bdf8" }} />
          <button
            type="button"
            className="chip-name"
            title="Pattern Recognition öffnen"
            onClick={openPatternsPopover}
          >
            Patterns{patternHits.length ? ` (${patternHits.length})` : ""}
          </button>
          <button
            type="button"
            className="icon-button chip-quick-off"
            aria-label="Pattern Recognition deaktivieren"
            title="Pattern Recognition deaktivieren"
            onClick={disablePatterns}
          >
            <X size={13} />
          </button>
        </div>
      ) : null}
    </div>
    <button type="button" className="legend-fold" aria-label={folded ? "Show indicator legend" : "Hide indicator legend"} title={folded ? "Show indicator legend" : "Hide indicator legend"}
      aria-expanded={!folded} aria-controls={listId} onClick={() => useChartStore.getState().set({ legendCollapsed: !folded, ...(folded ? { statusLine: { ...preferences, indicatorTitles: true } } : {}) })}>
      {folded ? <ChevronDown size={13}/> : <ChevronUp size={13}/>}{folded ? <span>{totalActive}</span> : null}
    </button>
    {actions ? createPortal(<Modal title={`${actions.name}${typeof actions.inputs.length === "number" ? ` ${actions.inputs.length}` : ""} · Actions`} className="indicator-actions-modal" onClose={() => setActionsId(null)}>
      <div className="indicator-action-list">
        <button type="button" onClick={() => { useChartStore.getState().updateIndicator(actions.id, { visible: !actions.visible }); setActionsId(null); }}>{actions.visible ? <EyeOff size={16}/> : <Eye size={16}/>} {actions.visible ? "Hide indicator" : "Show indicator"}</button>
        <button type="button" onClick={() => { setActionsId(null); useChartStore.getState().set({ settingsId: actions.id }); }}><SlidersHorizontal size={16}/> Settings</button>
        <button type="button" className="negative" onClick={removeFromActions}><Trash2 size={16}/> Remove indicator</button>
      </div>
    </Modal>, document.querySelector(".trading-app") ?? document.body) : null}
    </div>
  );
}
export function IndicatorSettings() {
  const id = useChartStore((s) => s.settingsId),
    indicator = useChartStore((s) =>
      s.indicators.find((i) => i.id === s.settingsId),
    );
  const close = useCallback(
    () => useChartStore.getState().set({ settingsId: null }),
    [],
  );
  if (!id || !indicator || indicator.definitionId === "derived") return null;
  return (
    <IndicatorSettingsForm key={id} indicator={indicator} onClose={close} />
  );
}
function IndicatorSettingsForm({
  indicator,
  onClose,
}: {
  indicator: IndicatorInstance;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"inputs" | "style">("inputs");
  const [validationError, setValidationError] = useState("");
  const tabsId = useId();
  const [draft, setDraft] = useState({
    ...indicator,
    inputs: { ...indicator.inputs },
  });
  const handle = indicatorHandles.get(indicator.id);
  const countTotal = indicator.definitionId === "trade-count";
  const volumeTails = ["visible-tails", "rolling-tails", "session-tails"].includes(indicator.definitionId);
  const countDelta = indicator.definitionId === "trade-count-delta" || indicator.definitionId === "volume-delta";
  const candleFamily = indicator.definitionId === "cvd" || indicator.definitionId === "ctcd";
  const candlePlot = candleFamily && (draft.inputs.plot ?? "Candles") === "Candles";
  const signedCvdColumns = indicator.definitionId === "cvd" && draft.inputs.calculation === "Bar delta" && draft.inputs.plot === "Histogram";
  const schema = handle?.inputs?.length ? handle.inputs
    : indicator.definitionId === "vpvr" ? visibleProfileInputs() : [];
  const inputs = schema.length
    ? schema.map((s) => ({
        key: s.key,
        title: s.title ?? s.key,
        type: s.type,
        min: s.min,
        max: s.max,
        step: s.step,
        options: s.options,
        defval: s.defval,
        tab: s.tab,
      }))
    : Object.entries(indicator.inputs).map(([key, value]) => ({
        key,
        title: key,
        type:
          typeof value === "boolean"
            ? "bool"
            : typeof value === "number"
              ? "float"
              : "string",
        defval: value,
        tab: undefined,
        min: undefined,
        max: undefined,
        step: undefined,
        options: undefined,
      }));
  return (
    <Modal
      title={`${indicator.name} · Settings`}
      onClose={onClose}
      className="small-modal indicator-settings-modal"
    >
      <form
        onChangeCapture={() => setValidationError("")}
        onInvalidCapture={event => {
          event.preventDefault();
          const target = event.target as HTMLInputElement;
          setTab(target.closest('[role="tabpanel"]')?.id === `${tabsId}-style-panel` ? "style" : "inputs");
          setValidationError(target.validationMessage);
          queueMicrotask(() => target.focus());
        }}
        onSubmit={(e) => {
          e.preventDefault();
          useChartStore.getState().updateIndicator(indicator.id, draft);
          onClose();
        }}
      >
        <div className="indicator-settings-tabs" role="tablist" aria-label="Indicator settings sections">
          {(["inputs", "style"] as const).map((section, index) => <button key={section} type="button" role="tab"
            id={`${tabsId}-${section}-tab`} aria-controls={`${tabsId}-${section}-panel`} aria-selected={tab === section}
            tabIndex={tab === section ? 0 : -1} onClick={() => setTab(section)}
            onKeyDown={event => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === "Home" ? "inputs" : event.key === "End" ? "style" : index === 0 ? "style" : "inputs";
              setTab(next); document.getElementById(`${tabsId}-${next}-tab`)?.focus();
            }}>{section === "inputs" ? "Inputs" : "Style"}</button>)}
        </div>
        {validationError ? <p className="error-message" role="alert">{validationError}</p> : null}
        <div className="form-body settings-form indicator-settings-panel" role="tabpanel" id={`${tabsId}-inputs-panel`}
          aria-labelledby={`${tabsId}-inputs-tab`} hidden={tab !== "inputs"}>
          <p className="form-section-label">INPUTS</p>
          {indicator.definitionId === "session-profile" || indicator.definitionId === "rolling-profile" ? <p className="form-help">Built from retained classified trades, with partial coverage. Rolling profiles use the newest N loaded bars, including the forming live bar. Replay uses explicitly loaded archived observations through completed candles only; gaps remain unknown.</p> : null}
          {indicator.definitionId === "vpvr" ? <p className="form-help">Choose an OHLCV estimate or classified executions. The estimate distributes candle volume across high/low rows by candle direction. Classified mode places observed buy/sell quantities at execution prices and can include a loaded archive. Coverage may have gaps; no OHLCV fallback is used when trades are missing. Replay uses archived observations through completed candles only.</p> : null}
          {indicator.definitionId === "depth-heatmap" ? <p className="form-help">Collects the last received top-of-book snapshot per sample interval in this running study, up to 600 columns. Colors show resting bid/ask quantities, not trades or cancellations. Gaps longer than three seconds stay empty. Live history starts when the study is enabled. To use observed snapshots in Replay, turn on Capture depth for Replay in the Order flow panel before the period you want to inspect. Simulation and IEX/Yahoo do not supply depth. Auto rows use observed price spacing.</p> : null}
          {indicator.definitionId === "liquidation-heatmap" ? <p className="form-help">Estimates isolated perpetual liquidation levels from completed crypto candle closes under the selected leverage and maintenance margin assumptions. Brighter rows carry more modeled candle volume. Rows end at a subsequent close with a crossed price level or missing data. Spot charts use hypothetical perpetual positions. Position sizes, exchange margin tiers, funding and fees are unknown.</p> : null}
          {indicator.definitionId === "volume-bubbles" ? <p className="form-help">Price tick override 0 uses public venue precision for Binance, Kraken and Hyperliquid. Manual rows multiply that tick by Ticks per row; Auto rows adapt to the view on the same grid. A positive override keeps its explicit value. Missing metadata does not create a guessed exchange tick. Replay uses current precision metadata unless overridden; historical rule changes are not reconstructed.</p> : null}
          {indicator.definitionId === "cvd" || indicator.definitionId === "volume-delta" ? <p className="form-help">Total uses classified buy minus sell quantity. Average compares mean trade size per side and needs explicit print counts. Coverage starts with retained observations; gaps remain unknown. Replay uses only an explicitly loaded archive through completed candles.</p> : null}
          {volumeTails ? <p className="form-help">Supply accumulates sells from the observed high; demand accumulates buys from the observed low. Each targets Threshold % of combined volume and includes the crossing price bin. Means use zone midpoints; weighted means use side volume at bin centers. Partial classified executions only; no candle-direction estimate. Week/month sessions are UTC. Day windows use source-calendar RTH/ETH, the chart session, named UTC hours or custom UTC HHMM times. Without a source calendar, Full day/RTH/ETH use the configured day clock.</p> : null}
          {indicator.definitionId === "tpo-overlay" ? <p className="form-help">Time/price opportunities from loaded candles, with the same calculation as the TPO chart type. Choose a chart interval that divides the block length. Missing history remains incomplete. Replay uses the revealed candle prefix. The optional volume ladder estimates candle volume uniformly across its high/low range; it is not classified buy/sell volume. Session merge/context actions belong to the chart type.</p> : null}
          {indicator.definitionId === "cvd" ? <p className="form-help">Candles track ordered intrabar delta extremes. Trades use timestamp, venue sequence, then ID order when sequence data is unavailable.</p> : null}
          {["footprint", "visible-footprint"].includes(indicator.definitionId) ? <p className="form-help">Only collected classified executions are shown; missing history remains unknown. Trade-count values require underlying counts. Average sizing changes shapes while numeric volume labels stay raw. The range profile sums selected candles and has no per-candle projections.</p> : null}
          {inputs
            .filter(input => indicator.definitionId !== "tpo-overlay" || tpoOverlayInputVisible(input.key, draft.inputs))
            .filter(input => !["footprint", "visible-footprint"].includes(indicator.definitionId) || footprintOverlayInputVisible(indicator.definitionId === "footprint" ? "bar" : "visible", input.key, draft.inputs))
            .filter(input => input.tab !== "Style" && !["color", "lineWidth"].includes(input.key) && (input.key !== "source" || indicator.definitionId === "vwap"))
            .filter(input => indicator.definitionId !== "cvd" || draft.inputs.anchor === "Session" || !["sessionZone", "sessionStartMinutes", "sessionMinutes", "weekdaysOnly"].includes(input.key))
            .filter(input => indicator.definitionId !== "session-profile" || volumeProfileInputVisible(input.key, draft.inputs))
            .filter(input => indicator.definitionId !== "session-tails" || tailsInputVisible(input.key, draft.inputs))
            .map(input => <IndicatorInputControl key={input.key} input={input} value={draft.inputs[input.key] ?? input.defval}
              onChange={value => setDraft({ ...draft, inputs: { ...draft.inputs, [input.key]: value } })} />)}
          {!indicator.script && !volumeTails && !["vwap", "tpo-overlay", "footprint", "visible-footprint", "session-profile", "rolling-profile", "cvd", "volume-delta", "vpvr", "depth-heatmap", "liquidation-heatmap", "trade-count", "trade-count-delta", "ctcd", "volume-bubbles", "bar-stats"].includes(indicator.definitionId) ? <label>
            Price source
            <select value={draft.source} onChange={event => setDraft({ ...draft, source: event.target.value as IndicatorInstance["source"] })}>
              {["close", "open", "high", "low", "hl2", "hlc3"].map(source => <option key={source}>{source}</option>)}
            </select>
          </label> : null}
        </div>
        <div className="form-body settings-form indicator-settings-panel" role="tabpanel" id={`${tabsId}-style-panel`}
          aria-labelledby={`${tabsId}-style-tab`} hidden={tab !== "style"}>
          {inputs.filter(input => input.tab === "Style" && !["color", "lineWidth"].includes(input.key) &&
            (!["footprint", "visible-footprint"].includes(indicator.definitionId) || footprintOverlayInputVisible(indicator.definitionId === "footprint" ? "bar" : "visible", input.key, draft.inputs)) &&
            (indicator.definitionId !== "session-profile" || volumeProfileInputVisible(input.key, draft.inputs)) &&
            !(candleFamily && !candlePlot && (CVD_CANDLE_COLORS as readonly string[]).includes(input.key) &&
              !(signedCvdColumns && ["upColor", "downColor"].includes(input.key)))).map(input => <IndicatorInputControl key={input.key} input={input} value={draft.inputs[input.key] ?? input.defval}
            exactColor={candleFamily} alphaColor={["footprint", "visible-footprint"].includes(indicator.definitionId)}
            onChange={value => setDraft({ ...draft, inputs: { ...draft.inputs, [input.key]: value } })} />)}
          {!indicator.script && !volumeTails && !["vwap", "tpo-overlay", "footprint", "visible-footprint", "session-profile", "rolling-profile", "vpvr", "depth-heatmap", "liquidation-heatmap", "bar-stats"].includes(indicator.definitionId) && !candlePlot && !countDelta && !signedCvdColumns ? (
            <>
              <p className="form-section-label">STYLE</p>
              <label>
                {countTotal ? "Column color" : "Line color"}
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(draft.color) ? draft.color : indicator.color}
                  onChange={(e) =>
                    setDraft({ ...draft, color: e.target.value })
                  }
                />
              </label>
              <label>
                {countTotal ? "Column color hex" : "Line color hex"}
                <input type="text" value={draft.color} pattern="#[0-9a-fA-F]{6}" required maxLength={7}
                  spellCheck={false} title="Enter a six-digit hex color, for example #2962ff."
                  onChange={event => setDraft({ ...draft, color: event.target.value })} />
              </label>
              {!countTotal && <label>
                Line width
                <input
                  type="number"
                  min={1}
                  max={indicator.definitionId === "cvd" ? 10 : 6}
                  value={draft.lineWidth}
                  onChange={(e) =>
                    setDraft({ ...draft, lineWidth: Number(e.target.value) })
                  }
                />
              </label>}
            </>
          ) : indicator.script ? (
            <p className="form-help">
              Pine styles follow the script’s plot and input.color declarations.
              Edit the source in the Pine editor to customize additional plots.
            </p>
          ) : null}
          {!["tpo-overlay", "footprint", "visible-footprint", "session-profile", "rolling-profile", "depth-heatmap", "liquidation-heatmap", "bar-stats"].includes(indicator.definitionId) ? <label>
            Values in the status line
            <input type="checkbox" checked={draft.valuesInStatusLine !== false}
              onChange={event => setDraft({ ...draft, valuesInStatusLine: event.target.checked })} />
          </label> : null}
          {!["tpo-overlay", "footprint", "visible-footprint", "session-profile", "rolling-profile", "volume", "vpvr", "depth-heatmap", "liquidation-heatmap", "bar-stats"].includes(indicator.definitionId) && <label>
            Values on the price scale
            <input type="checkbox" checked={draft.valuesOnPriceScale !== false}
              onChange={event => setDraft({ ...draft, valuesOnPriceScale: event.target.checked })} />
          </label>}
          {!["tpo-overlay", "footprint", "visible-footprint", "session-profile", "rolling-profile", "volume", "vpvr", "depth-heatmap", "liquidation-heatmap", "bar-stats"].includes(indicator.definitionId) && <p className="form-help">Shows current numeric plots on their own scale. Plot display restrictions and hidden axes take precedence. Crowded labels can be omitted; Data window values remain available.</p>}
          {!["tpo-overlay", "footprint", "visible-footprint", "session-profile", "rolling-profile", "bar-stats"].includes(indicator.definitionId) && !statusLinePreferences(useChartStore.getState().statusLine).indicatorValues ? <p className="form-help">Indicator values are hidden in Chart settings → Status line. Enable them there to show values for this study.</p> : null}
          <label>
            Visible
            <input
              type="checkbox"
              checked={draft.visible}
              onChange={(e) =>
                setDraft({ ...draft, visible: e.target.checked })
              }
            />
          </label>
          {indicator.error ? (
            <p className="error-message">{indicator.error}</p>
          ) : null}
        </div>
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button className="button primary">Apply settings</button>
        </div>
      </form>
    </Modal>
  );
}

function IndicatorInputControl({ input, value, onChange, exactColor = false, alphaColor = false }: {
  input: { key: string; title: string; type: string; min?: number; max?: number; step?: number; options?: readonly unknown[] };
  value: unknown; onChange: (value: string | number | boolean) => void; exactColor?: boolean; alphaColor?: boolean;
}) {
  if (alphaColor && input.type === "color") return <label>{input.title}<input type="text" required maxLength={128} spellCheck={false}
    value={String(value ?? "")} title="Hex, RGB(A), or HSL(A) color; alpha is preserved."
    onChange={event => { event.currentTarget.setCustomValidity(validChartColor(event.target.value) ? "" : "Enter a valid hex, RGB(A), or HSL(A) color."); onChange(event.target.value); }} /></label>;
  if (exactColor && input.type === "color") return <>
    <label>{input.title}<input type="color" value={/^#[0-9a-f]{6}$/i.test(String(value)) ? String(value) : "#000000"}
      onChange={event => onChange(event.target.value)} /></label>
    <label>{input.title} hex<input type="text" value={String(value ?? "")} pattern="#[0-9a-fA-F]{6}" maxLength={7} required spellCheck={false}
      title="Enter a six-digit hex color, for example #2962ff." onChange={event => onChange(event.target.value)} /></label>
  </>;
  return <label>{input.title}
    {input.type === "bool" ? <input type="checkbox" checked={Boolean(value)} onChange={event => onChange(event.target.checked)} /> :
      input.options?.length ? <select value={String(value)} onChange={event => onChange(event.target.value)}>
        {input.options.map(option => <option key={String(option)} value={String(option)}>{String(option)}</option>)}
      </select> : ["int", "float"].includes(input.type) ? (
        <input required type="number" min={input.min} max={input.max} step={input.step ?? "any"}
          defaultValue={String(value ?? "")}
          onChange={event => {
            // Let the browser retain partial numbers. Only valid edits belong in the draft.
            const field = event.currentTarget;
            if (field.validity.valid) onChange(field.valueAsNumber);
          }} />
      ) : <input required type={input.type === "color" ? "color" : "text"} value={String(value ?? "")}
        onChange={event => onChange(event.target.value)} />}
  </label>;
}


