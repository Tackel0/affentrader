"use client";
import { handleWorkspaceKeydown } from "@/lib/chart/workspaceShortcuts";
import { MarketConnections } from "./MarketConnections";
import { useTradeArchiveStore } from "@/stores/useTradeArchiveStore";
import { useAlpacaStore } from "@/stores/useAlpacaStore";
import { useTwelveDataStore } from "@/stores/useTwelveDataStore";
import {NativeChartDialogs} from "./NativeChartDialogs";
import {OrderPresetSync} from "./OrderPresets";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { bindSidebarChartBounds } from "@/lib/chart/sidebarBounds";
import { bindSidebarResize, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH } from "@/lib/chart/sidebarResize";
import { bindBottomPanelResize, COMPACT_WORKSPACE_QUERY, TABLET_WORKSPACE_QUERY } from "@/lib/chart/bottomPanelResize";
import {
  Bell,
  Newspaper,
  CalendarDays,
  Bookmark,
  List,
  Layers,
  Rows3,
  SquareTerminal,
  Terminal,
  ChartCandlestick,
  X,
  ListTree,
} from "lucide-react";
import { AffenMark } from "./BrandMark";
import { createWorkspaceBackup, restoreWorkspaceText } from "@/lib/workspaceBackup";
import { useMarketData } from "@/hooks/useMarketData";
import { getPrimaryChart } from "@/hooks/useVelaChart";
import { useChartStore } from "@/stores/useChartStore";

import { useAlertStore } from "@/stores/useAlertStore";
import { describeSymbol } from "@/lib/symbols";
import { IconButton } from "./ui";
import { ChartGrid } from "./ChartGrid";
import { PhoneChartActions, WorkspaceToolbar } from "./WorkspaceToolbar";
import { PhoneTradingQuickBar } from "./PhoneTradingQuickBar";
import { bindTouchViewportLock } from "@/lib/ui/touchViewportLock";
import { MainMenu } from "./WorkspaceMenus";
import { PhoneWorkspacePanels } from "./WorkspacePanelTabs";
import { ReplayBar } from "./ReplayBar";
import { DrawingRail } from "./DrawingRail";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { workspaceProfile } from "@/lib/accountScope";
import { useChallengeStore } from "@/stores/useChallengeStore";
import { Watchlist } from "./Watchlist";
import {RangeToolbar} from "./RangeToolbar";
import { useSync } from "@/hooks/useSync";
import { useWindowLink } from "@/hooks/useWindowLink";
import { BottomPanel } from "./BottomPanel";
import { ModuleErrorBoundary } from "./ModuleErrorBoundary";
import { downloadFile } from "@/lib/files";
import { useSetupJournal } from "@/stores/useSetupJournal";
import { CHANGELOG_RELEASES } from "@/lib/changelog";
import { isValidSymbolRoutePath, symbolToBookmarkPath } from "@/lib/market/symbolRoute";
import { formatChartTabTitle } from "@/lib/chart/tabTitle";
import { useFxRates } from "@/hooks/useFxRates";
import { IosInstallPrompt } from "./IosInstallPrompt";
import type { BottomTab, SidebarTab, Timeframe } from "@/types/trading";

const LazyTradeArchive = lazy(() => import("./TradeArchive").then(({ TradeArchive }) => ({ default: TradeArchive })));
const LazyChartSnapshotDialog = lazy(() => import("./ChartSnapshotDialog").then(({ ChartSnapshotDialog }) => ({ default: ChartSnapshotDialog })));
const LazyDrawingFavoritesPicker = lazy(() => import("./DrawingFavorites").then(({ DrawingFavoritesPicker }) => ({ default: DrawingFavoritesPicker })));
const LazyChartDataExportDialog = lazy(() => import("./ChartDataExportDialog").then(({ ChartDataExportDialog }) => ({ default: ChartDataExportDialog })));
const LazyCompareDialog = lazy(() => import("./ChartTools").then(({ CompareDialog }) => ({ default: CompareDialog })));
const LazyDerivedDialog = lazy(() => import("./ChartTools").then(({ DerivedDialog }) => ({ default: DerivedDialog })));
const LazySyncDialog = lazy(() => import("./SyncDialog").then(({ SyncDialog }) => ({ default: SyncDialog })));
const LazyAlertDialog = lazy(() => import("./Alerts").then(({ AlertDialog }) => ({ default: AlertDialog })));
const LazyAlertsPanel = lazy(() => import("./Alerts").then(({ AlertsPanel }) => ({ default: AlertsPanel })));
const LazyObjectSidebar = lazy(() => import("./ObjectSidebar").then(({ ObjectSidebar }) => ({ default: ObjectSidebar })));
const LazyOrderFlowPanel = lazy(() => import("./OrderFlowPanel").then(({ OrderFlowPanel }) => ({ default: OrderFlowPanel })));
const LazyDomPanel = lazy(() => import("./DomPanel").then(({ DomPanel }) => ({ default: DomPanel })));
const LazyIndicatorPicker = lazy(() => import("./Indicators").then(({ IndicatorPicker }) => ({ default: IndicatorPicker })));
const LazyIndicatorSettings = lazy(() => import("./Indicators").then(({ IndicatorSettings }) => ({ default: IndicatorSettings })));
const LazySymbolSearch = lazy(() => import("./SymbolSearch").then(({ SymbolSearch }) => ({ default: SymbolSearch })));
const LazyChangelogDialog = lazy(() => import("./ChangelogDialog").then(({ ChangelogDialog }) => ({ default: ChangelogDialog })));
const LazyCommandPalette = lazy(() => import("./CommandPalette").then(({ CommandPalette }) => ({ default: CommandPalette })));
const LazyIntervalQuickModal = lazy(() => import("./IntervalQuickModal").then(({ IntervalQuickModal }) => ({ default: IntervalQuickModal })));
const LazyFeedbackModal = lazy(() => import("./FeedbackModal").then(({ FeedbackModal }) => ({ default: FeedbackModal })));
const LazyKeyboardShortcutsModal = lazy(() =>
  import("./KeyboardShortcutsModal").then(({ KeyboardShortcutsModal }) => ({
    default: KeyboardShortcutsModal,
  })),
);

import type { ToolbarNoticeConfig } from "@/lib/server/toolbarNotice";

interface WorkspaceProps {
  deployment?: ReactNode;
  initialSidebar?: "watchlist" | "alerts";
  initialSymbol?: string;
  initialTimeframe?: Timeframe;
  toolbarNotice?: ToolbarNoticeConfig | null;
}
const PHONE_CHART_QUERY = "(max-width: 600px), (max-width: 1024px) and (max-height: 520px) and (pointer: coarse)";

export default function TradingWorkspace({ deployment, initialSidebar, initialSymbol, initialTimeframe, toolbarNotice }: WorkspaceProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const isPhone = window.matchMedia(PHONE_CHART_QUERY).matches;
    const isCompact = window.matchMedia(COMPACT_WORKSPACE_QUERY).matches;
    const initialState = useChartStore.getState();
    const migratedFlowTab =
      initialState.bottomTab === "orderflow" || initialState.bottomTab === "dom"
        ? initialState.bottomTab
        : null;
    const initialPatch: Partial<ReturnType<typeof useChartStore.getState>> = {
      sidebarOpen: Boolean(initialSidebar) || !isCompact,
    };
    if (isPhone && initialState.bottomOpen) {
      initialPatch.bottomOpen = false;
    }
    if (migratedFlowTab) {
      initialPatch.bottomTab = "overview";
      if (initialState.bottomOpen) {
        initialPatch.bottomOpen = false;
        if (!isPhone && !initialSidebar) {
          initialPatch.sidebarTab = migratedFlowTab;
          initialPatch.sidebarOpen = true;
        }
      }
    }
    initialState.set(initialPatch);
    const setupId = new URLSearchParams(window.location.search).get("setup");
    const setup = setupId ? useSetupJournal.getState().records.find(row => row.id === setupId) : undefined;
    if (setup) {
      useSetupJournal.getState().show(setup.id);
      useChartStore.getState().set({ symbol: setup.symbol, timeframe: "1D",
        ...(window.matchMedia(COMPACT_WORKSPACE_QUERY).matches ? { bottomOpen: false } : {}) });
    } else if (initialSymbol) {
      useChartStore.getState().set({
        symbol: initialSymbol,
        ...(initialTimeframe ? { timeframe: initialTimeframe } : {}),
      });
      const ws = useWorkspaceStore.getState();
      if (ws.cells.length) {
        useWorkspaceStore.setState({
          cells: ws.cells.map((cell) =>
            cell.id === ws.activeId
              ? { ...cell, symbol: initialSymbol, ...(initialTimeframe ? { timeframe: initialTimeframe } : {}) }
              : cell,
          ),
        });
      }
    } else if (initialTimeframe) {
      useChartStore.getState().set({ timeframe: initialTimeframe });
    }
    if (initialSidebar && useChartStore.getState().sidebarTab !== initialSidebar) {
      useChartStore.getState().set({ sidebarTab: initialSidebar });
    }
    try {
      if (window.localStorage.getItem("affentrader-focus-mode") === "1") {
        useWorkspaceStore.getState().setFocusMode(true);
      }
      if (window.localStorage.getItem("affentrader-classic-overlay") === "1") {
        useWorkspaceStore.getState().setClassicOverlay(true);
      }
    } catch {
      // ignore storage errors
    }
    const params = new URLSearchParams(window.location.search);
    const challengeStore = useChallengeStore.getState();
    challengeStore.hydrate();
    const challengeParam = params.get("challenge");
    if (challengeParam === "1" || challengeParam === "true") {
      if (challengeStore.token || workspaceProfile()) {
        challengeStore.setTradingMode("challenge");
      }
      useChartStore.getState().set({ bottomOpen: true, bottomTab: "trading" });
      params.delete("challenge");
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
      try {
        window.history.replaceState(window.history.state, "", nextUrl);
      } catch {
        // ignore history restrictions
      }
    }
    if (challengeStore.token || workspaceProfile()) {
      void challengeStore.refresh({ silent: true });
    }
    const installParam = params.get("install")?.toLowerCase();
    if (installParam === "ios" || installParam === "pwa") {
      useChartStore.getState().set({ pwaInstallOpen: true });
      params.delete("install");
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
      try {
        window.history.replaceState(window.history.state, "", nextUrl);
      } catch {
        // ignore history restrictions
      }
    }
    setMounted(true);
  }, [initialSidebar, initialSymbol, initialTimeframe]);
  if (!mounted)
    return (
      <div className="boot-screen">
        <AffenMark size={64} variant="tile" />
        <strong>AffenTerminal</strong>
        <span>Market · Orderflow · Quant</span>
        {deployment}
      </div>
    );
  return <Workspace deployment={deployment} initialSidebar={initialSidebar} toolbarNotice={toolbarNotice} />;
}
function WorkspaceRuntime({
  phoneMode,
  watchQuotesActive,
}: {
  phoneMode: boolean;
  watchQuotesActive: boolean;
}) {
  useMarketData({ phoneMode, watchQuotesActive });
  useSync();
  useWindowLink();
  return null;
}

function Workspace({ deployment, initialSidebar, toolbarNotice }: WorkspaceProps) {
  const recordingTrades = useTradeArchiveStore(state => state.enabled);
  const recordingFailed = useTradeArchiveStore(state => Boolean(state.status.error));
  const iexStatus = useAlpacaStore(s => s.status);
  const alpacaEnabled = useAlpacaStore(s => s.enabled);
  useEffect(() => {
    useAlpacaStore.getState().hydrate();
    useTwelveDataStore.getState().hydrate();
  }, []);
  const symbol = useChartStore((s) => s.symbol),
    status = useChartStore((s) => s.feedStatus),
    sidebar = useChartStore((s) => s.sidebarTab),
    sidebarOpen = useChartStore((s) => s.sidebarOpen),
    bottomOpen = useChartStore((s) => s.bottomOpen),
    bottomTab = useChartStore((s) => s.bottomTab),
    activeDrawing = useChartStore((s) => s.drawing),
    stayDrawing = useChartStore((s) => s.drawingPreferences.stay);
  const activeAlertCount = useAlertStore((s) => {
    let count = 0;
    for (const a of s.alerts) if (a.status === "active") count++;
    return count;
  });
  const theme = useWorkspaceStore((s) => s.theme);
  useEffect(() => {
    const resolved = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
    const color = resolved === "light" ? "#ffffff" : "#000000";
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      meta.content = color;
    }
  }, [theme]);
  useEffect(() => {
    if (typeof window !== "undefined" && isValidSymbolRoutePath(window.location.pathname)) {
      const nextPath = symbolToBookmarkPath(symbol);
      if (window.location.pathname !== nextPath) {
        try {
          window.history.replaceState(window.history.state, "", nextPath + window.location.search + window.location.hash);
        } catch {
          // ignore history restrictions
        }
      }
    }
  }, [symbol]);
  const setSidebarOpen = (open: boolean) => useChartStore.getState().set({ sidebarOpen: open });
  const [compactLayout, setCompactLayout] = useState(() => window.matchMedia(COMPACT_WORKSPACE_QUERY).matches);
  const [showChartGrid, setShowChartGrid] = useState(false);
  const [phoneChart, setPhoneChart] = useState(() => window.matchMedia(PHONE_CHART_QUERY).matches);
  const [tabletLayout, setTabletLayout] = useState(() => window.matchMedia(TABLET_WORKSPACE_QUERY).matches);
  const [drawingToolsOpen, setDrawingToolsOpen] = useState(false);
  const [phoneTradingOpen, setPhoneTradingOpen] = useState(false);
  const watchQuotesActive =
    !phoneChart || (sidebarOpen && sidebar === "watchlist") || (bottomOpen && bottomTab === "heatmap");
  useEffect(() => {
    const query = window.matchMedia(PHONE_CHART_QUERY);
    const tablet = window.matchMedia(TABLET_WORKSPACE_QUERY);
    const update = () => {
      setPhoneChart(query.matches);
      setTabletLayout(tablet.matches);
      setDrawingToolsOpen(false);
      setPhoneTradingOpen(false);
    };
    update();
    query.addEventListener("change", update);
    tablet.addEventListener("change", update);
    return () => {
      query.removeEventListener("change", update);
      tablet.removeEventListener("change", update);
    };
  }, []);
  useEffect(() => {
    return bindTouchViewportLock(document.body);
  }, []);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const sidebarHandle = useRef<HTMLDivElement | null>(null);
  const sidebarSheetHandle = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const sidebar = sidebarRef.current, chart = sidebar?.parentElement?.querySelector<HTMLElement>(".chart-grid");
    const handle = sidebarHandle.current, sheetHandle = sidebarSheetHandle.current;
    if (!sidebar || !handle || !sheetHandle) return;
    const offResize = bindSidebarResize(sidebar, handle, {
      read: () => useWorkspaceStore.getState().sidebarWidth,
      commit: (width) => useWorkspaceStore.getState().setSidebarWidth(width),
      subscribe: (changed) => useWorkspaceStore.subscribe((state, previous) => {
        if (state.sidebarWidth !== previous.sidebarWidth) changed(state.sidebarWidth);
      }),
    });
    const compact = window.matchMedia(COMPACT_WORKSPACE_QUERY);
    const tablet = window.matchMedia(TABLET_WORKSPACE_QUERY);
    let offSheet: (() => void) | undefined;
    const bindSheet = () => {
      offSheet?.();
      offSheet = undefined;
      if (!compact.matches || tablet.matches || !chart) return;
      const offBounds = bindSidebarChartBounds(sidebar, chart);
      const offHeight = bindBottomPanelResize(sidebar, sidebar, sheetHandle, chart, () => chart.getBoundingClientRect().height).dispose;
      offSheet = () => { offHeight(); offBounds(); };
    };
    bindSheet();
    compact.addEventListener("change", bindSheet);
    tablet.addEventListener("change", bindSheet);
    return () => {
      compact.removeEventListener("change", bindSheet);
      tablet.removeEventListener("change", bindSheet);
      offSheet?.();
      offResize();
    };
  }, [sidebarOpen]);
  // Keep the chart visible when entering the phone/tablet layout, including resizes.
  useEffect(() => {
    const compact = window.matchMedia(COMPACT_WORKSPACE_QUERY);
    const adapt = () => {
      setCompactLayout(compact.matches);
      setShowChartGrid(false);
      if (compact.matches) useChartStore.getState().set({ sidebarOpen: false });
    };
    if (initialSidebar) useChartStore.getState().set({ sidebarOpen: true });
    else adapt();
    compact.addEventListener("change", adapt);
    return () => compact.removeEventListener("change", adapt);
  }, [initialSidebar]);
  const toggleSidebar = (tab: SidebarTab = sidebar) => {
    const opening = !sidebarOpen || sidebar !== tab;
    if (opening) setDrawingToolsOpen(false);
    useChartStore.getState().set({
      sidebarOpen: opening,
      sidebarTab: tab,
      ...(opening && window.matchMedia(COMPACT_WORKSPACE_QUERY).matches ? { bottomOpen: false } : {}),
    });
  };
  const openPanel = (tab: BottomTab) => {
    if (tab === "orderflow" || tab === "dom") {
      setDrawingToolsOpen(false);
      useChartStore.getState().set({
        sidebarOpen: true,
        sidebarTab: tab,
        ...(window.matchMedia(COMPACT_WORKSPACE_QUERY).matches ? { bottomOpen: false } : {}),
      });
      return;
    }
    if (window.matchMedia(COMPACT_WORKSPACE_QUERY).matches) {
      setSidebarOpen(false);
      setDrawingToolsOpen(false);
    }
    useChartStore.getState().set({ bottomOpen: true, bottomTab: tab });
  };
  const openChart = () => {
    setSidebarOpen(false);
    setDrawingToolsOpen(false);
    useChartStore.getState().set({ bottomOpen: false });
  };
  const toggleDrawing = () => {
    if (!drawingToolsOpen) openChart();
    setDrawingToolsOpen(!drawingToolsOpen);
  };
  const workspaceFile = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const keyboard = (e: KeyboardEvent) => {
      handleWorkspaceKeydown(e);
    };
    window.addEventListener("keydown", keyboard);
    return () => {
      window.removeEventListener("keydown", keyboard);
    };
  }, []);
  const focusMode = useWorkspaceStore((s) => s.focusMode);
  const classicOverlay = useWorkspaceStore((s) => s.classicOverlay);
  const save = () => {
    downloadFile(
      "affentrader-workspace.json",
      JSON.stringify(createWorkspaceBackup(), null, 2),
    );
    useChartStore
      .getState()
      .toast(
        "Workspace exported",
        "Charts, drawings, watchlists and alerts saved to your download.",
        "success",
      );
  };
  const restore = async (file: File) => {
    try {
      await restoreWorkspaceText(await file.text());
    } catch (error) {
      useChartStore.getState().toast("Import failed", String(error), "error");
    }
  };
  const market = describeSymbol(symbol);
  const requiresAlpaca = symbol.startsWith("IEX:") && iexStatus !== "authenticated" || symbol.startsWith("SIP:") && !alpacaEnabled;
  const dataLabel = status === "simulation" ? "Simulation" : requiresAlpaca ? "Datenzugang" : status !== "live" ? "Verbinden…"
    : market.delayed ? "Verzögert" : "Live";
  const isTablet = tabletLayout && !phoneChart;
  const feedBadge = { label: dataLabel, description: `${market.feed} · ${dataLabel}`, connected: status === "live" && !requiresAlpaca };
  return (
    <main className={`trading-app theme-${theme}${phoneChart ? " phone-workspace" : ""}${isTablet ? " tablet-workspace" : ""}${focusMode ? " focus-mode" : ""}${classicOverlay ? " classic-overlay" : ""}`}>
      <WorkspaceRuntime phoneMode={phoneChart} watchQuotesActive={watchQuotesActive} />
      <NativeChartDialogs/>
      <MarketConnections/>
      <OrderPresetSync/>
      {!phoneChart ? (
        <WorkspaceToolbar
          onExport={save}
          onImport={() => workspaceFile.current?.click()}
          sidebarOpen={sidebarOpen}
          toggleSidebar={toggleSidebar}
          tabletStatus={isTablet ? feedBadge : undefined}
          tabletDeployment={isTablet ? deployment : undefined}
        />
      ) : null}
      <input
        hidden
        ref={workspaceFile}
        type="file"
        accept="application/json,.json"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void restore(file);
          e.target.value = "";
        }}
      />
      <div className={`workspace-main${phoneChart ? " phone-chart" : ""}${phoneChart && drawingToolsOpen ? " drawing-rail-open" : ""}${isTablet ? " tablet-chart" : ""}`}>
        {((!phoneChart && !focusMode) || drawingToolsOpen) && (
          <DrawingRail
            id="workspace-drawing-tools"
            phone={phoneChart}
            onRequestClose={phoneChart ? () => setDrawingToolsOpen(false) : undefined}
          />
        )}
        {phoneChart && (activeDrawing !== "cursor" || stayDrawing) ? (
          <button
            type="button"
            className="phone-active-tool-pill"
            aria-label="Zeichenmodus beenden"
            onClick={() => {
              const chart = getPrimaryChart();
              chart?.drawings.setTool(null);
              chart?.drawings.setMode(null);
              const state = useChartStore.getState();
              state.set({
                drawing: "cursor",
                ...(state.drawingPreferences.stay
                  ? { drawingPreferences: { ...state.drawingPreferences, stay: false } }
                  : {}),
              });
            }}
          >
            <span>{stayDrawing ? "Dauer-Zeichnen · Aus" : "Zeichnen aktiv · Fertig"}</span>
            <X size={14} aria-hidden="true" />
          </button>
        ) : null}
        <div className="center-workspace">
          <ModuleErrorBoundary moduleName="Chart Grid" resetKey={symbol}>
            <ChartGrid tradingControls={!phoneChart || phoneTradingOpen} compactLayout={compactLayout ? {
              grid: showChartGrid,
              toggleGrid: () => setShowChartGrid(previous => !previous),
            } : undefined} />
          </ModuleErrorBoundary>
          <ReplayBar />
          {phoneChart && phoneTradingOpen ? (
            <PhoneTradingQuickBar openPanel={openPanel} />
          ) : null}
          {phoneChart ? (
            <PhoneChartActions
              drawingOpen={drawingToolsOpen}
              toggleDrawing={toggleDrawing}
              toggleSidebar={toggleSidebar}
              tradingOpen={phoneTradingOpen}
              toggleTrading={() => setPhoneTradingOpen(open => !open)}
              watchlistOpen={sidebarOpen && sidebar === "watchlist"}
              toggleWatchlist={() => toggleSidebar("watchlist")}
              openAlerts={() => toggleSidebar("alerts")}
              openObjects={() => toggleSidebar("objects")}
              openPanel={openPanel}
              alertCount={activeAlertCount}
              onExport={save}
              onImport={() => workspaceFile.current?.click()}
              deployment={deployment}
              phoneStatus={feedBadge}
              kofiUrl={(toolbarNotice?.icon === "kofi" || toolbarNotice?.icon === "coffee") && toolbarNotice.url.includes("ko-fi.com") ? toolbarNotice.url : "https://ko-fi.com/F8P32D63KK"}
              paypalUrl={toolbarNotice?.icon === "kofi" || toolbarNotice?.icon === "coffee" ? (toolbarNotice.secondaryUrl || "https://www.paypal.com/ncp/payment/LG9F4X575FJPS") : undefined}
            />
          ) : !focusMode ? <RangeToolbar /> : null}
          {!focusMode ? (
            <ModuleErrorBoundary moduleName="Bottom Panel" resetKey={bottomTab} compact>
              <BottomPanel phone={phoneChart} />
            </ModuleErrorBoundary>
          ) : null}
        </div>
        {sidebarOpen ? (
          <aside
            ref={sidebarRef}
            className={`right-sidebar${phoneChart && sidebar === "watchlist" ? " phone-watchlist" : ""}${isTablet ? " tablet-right-sidebar" : ""}${sidebar === "orderflow" || sidebar === "dom" ? " sidebar-flow-panel" : ""}`}
            aria-label={
              sidebar === "watchlist"
                ? "Watchlist sidebar"
                : sidebar === "alerts"
                  ? "Alerts sidebar"
                  : sidebar === "orderflow"
                    ? "Order flow sidebar"
                    : sidebar === "dom"
                      ? "DOM sidebar"
                      : "Object tree sidebar"
            }
          >
            <div
              ref={sidebarHandle}
              role="separator"
              aria-label="Resize sidebar"
              aria-orientation="vertical"
              aria-valuemin={MIN_SIDEBAR_WIDTH}
              aria-valuemax={MAX_SIDEBAR_WIDTH}
              tabIndex={0}
              className="sidebar-resizer"
            />
            <div
              ref={sidebarSheetHandle}
              role="separator"
              aria-label="Resize sidebar height"
              aria-orientation="horizontal"
              tabIndex={0}
              className="sidebar-sheet-resizer"
            />
            <ModuleErrorBoundary
              moduleName={
                sidebar === "watchlist"
                  ? "Watchlist"
                  : sidebar === "alerts"
                    ? "Alerts"
                    : sidebar === "orderflow"
                      ? "Order Flow"
                      : sidebar === "dom"
                        ? "DOM"
                        : "Object Tree"
              }
              resetKey={sidebar}
              compact
            >
              {sidebar === "watchlist" ? (
                <Watchlist
                  phone={phoneChart}
                  tablet={isTablet}
                  onOpenChart={phoneChart ? openChart : undefined}
                  notice={toolbarNotice}
                  onClose={phoneChart || isTablet ? () => setSidebarOpen(false) : undefined}
                />
              ) : sidebar === "alerts" ? (
                <Suspense fallback={<p className="form-help" role="status">Loading alerts…</p>}>
                  <LazyAlertsPanel onClose={phoneChart || isTablet ? () => setSidebarOpen(false) : undefined} />
                </Suspense>
              ) : sidebar === "orderflow" ? (
                <Suspense fallback={<p className="form-help" role="status">Loading order flow…</p>}>
                  <LazyOrderFlowPanel onClose={phoneChart || isTablet ? () => setSidebarOpen(false) : undefined} />
                </Suspense>
              ) : sidebar === "dom" ? (
                <Suspense fallback={<p className="form-help" role="status">Loading DOM…</p>}>
                  <LazyDomPanel onClose={phoneChart || isTablet ? () => setSidebarOpen(false) : undefined} />
                </Suspense>
              ) : (
                <Suspense fallback={<p className="form-help" role="status">Loading object tree…</p>}>
                  <LazyObjectSidebar onClose={phoneChart || isTablet ? () => setSidebarOpen(false) : undefined} />
                </Suspense>
              )}
            </ModuleErrorBoundary>
          </aside>
        ) : null}
        {!phoneChart ? (
          <WorkspaceNavigation
            sidebar={sidebarOpen ? sidebar : null}
            toggleSidebar={toggleSidebar}
            openPanel={openPanel}
            openChart={openChart}
            phone={false}
            tablet={isTablet}
            onExport={save}
            onImport={() => workspaceFile.current?.click()}
            deployment={deployment}
          />
        ) : null}
      </div>
      <footer className="app-status">
        {(recordingTrades || recordingFailed) && <button type="button" className="archive-recording-status" aria-label={recordingFailed ? "Trade recording stopped; open archive" : "Trade recording active; open archive"} title={recordingFailed ? "Trade recording stopped. Open the local archive for details." : "Recording observed real classified trades locally in this tab."} onClick={() => useTradeArchiveStore.setState({ open: true })}>{recordingFailed ? "REC!" : "● REC"}</button>}
        <span className={`status-dot ${status === "live" ? "" : "amber"}`} />
        <span className="status-feed">
          {status !== "simulation" && symbol.startsWith("SIP:")
            ? alpacaEnabled ? "SIP" : "Alpaca erforderlich"
            : status !== "simulation" && symbol.startsWith("IEX:") && iexStatus !== "authenticated"
            ? iexStatus === "disconnected" ? "IEX erforderlich" : iexStatus === "error" ? "IEX Fehler" : `IEX ${iexStatus}` : status === "live"
            ? "Live"
            : status === "simulation"
              ? "Simulation"
              : status === "reconnecting"
                ? "Verbinde neu…"
                : "Verbinde…"}
        </span>
        <span className="status-divider">·</span>
        <span>{describeSymbol(symbol).venue.toUpperCase()}</span>
        <span className="status-divider">·</span>
        <span>{symbol.startsWith("SIP:") ? "SIP" : symbol.startsWith("IEX:") ? "IEX" : describeSymbol(symbol).crypto ? "SPOT" : describeSymbol(symbol).delayed ? "DELAYED" : describeSymbol(symbol).streams ? "PERP" : "LIVE"}</span>
        <span className="flex-1" />
        {classicOverlay ? (
          <>
            <span className="footer-attribution">
              Powered by{" "}
              <a
                href="https://github.com/luxalgo/vela"
                target="_blank"
                rel="noreferrer"
              >
                Vela™
              </a>{" "}
              &amp; PineTS
            </span>
            <span className="status-divider footer-legal-sep">|</span>
          </>
        ) : null}
        <nav className="footer-legal" aria-label="Rechtliches">
          <a href="/risikohinweis">Keine Anlageberatung</a>
          <a href="/impressum">Impressum</a>
          <a href="/datenschutz">Datenschutz</a>
          <button
            type="button"
            className="footer-feedback-button"
            onClick={() => useChartStore.getState().set({ feedbackOpen: true })}
          >
            Feedback
          </button>
          <a
            href={(toolbarNotice?.icon === "kofi" || toolbarNotice?.icon === "coffee") && toolbarNotice.url.includes("ko-fi.com") ? toolbarNotice.url : "https://ko-fi.com/F8P32D63KK"}
            target="_blank"
            rel="noopener noreferrer"
            className="footer-kofi-link"
            title="Support me on Ko-fi"
          >
            Ko-fi
          </a>
          <a
            href={(toolbarNotice?.icon === "kofi" || toolbarNotice?.icon === "coffee") && toolbarNotice.secondaryUrl ? toolbarNotice.secondaryUrl : "https://www.paypal.com/ncp/payment/LG9F4X575FJPS"}
            target="_blank"
            rel="noopener noreferrer"
            className="footer-support-link"
            title="Über PayPal unterstützen"
          >
            PayPal
          </a>
        </nav>
        <span className="status-divider">·</span>
        <button
          type="button"
          className="status-version"
          title="Updates & Changelog anzeigen"
          onClick={() => useChartStore.getState().set({ changelogOpen: true })}
        >
          {CHANGELOG_RELEASES[0]?.version ?? "v1.0"}
        </button>
        {deployment}
      </footer>
      <TabTitleSync />
      <WorkspaceDialogs />
      <IosInstallPrompt />
      <ToastManager />
    </main>
  );
}

function WorkspaceDialogs() {
  const tradeArchiveOpen = useTradeArchiveStore((s) => s.open);
  const snapshotOpen = useChartStore((s) => Boolean(s.snapshot));
  const searchOpen = useChartStore((s) => s.searchOpen);
  const indicatorsOpen = useChartStore((s) => s.indicatorsOpen);
  const settingsKind = useChartStore((s) => {
    if (!s.settingsId) return null;
    const ind = s.indicators.find((i) => i.id === s.settingsId);
    if (!ind) return null;
    return ind.definitionId === "derived" ? "derived" : "standard";
  });
  const drawingFavoritesOpen = useChartStore((s) => s.drawingFavoritesOpen);
  const chartExportOpen = useChartStore((s) => s.chartExportOpen);
  const alertDraftOpen = useChartStore((s) => Boolean(s.alertDraft));
  const compareOpen = useChartStore((s) => s.compareOpen);
  const derivedOpen = useChartStore((s) => s.derivedOpen);
  const syncOpen = useChartStore((s) => s.syncOpen);
  const changelogOpen = useChartStore((s) => s.changelogOpen);
  const commandPaletteOpen = useChartStore((s) => s.commandPaletteOpen);
  const intervalOpen = useChartStore((s) => s.intervalOpen);
  const feedbackOpen = useChartStore((s) => s.feedbackOpen);
  const shortcutsOpen = useChartStore((s) => s.shortcutsOpen);

  return (
    <ModuleErrorBoundary moduleName="Workspace Dialogs" compact>
      <Suspense fallback={null}>
        {tradeArchiveOpen ? <LazyTradeArchive /> : null}
        {snapshotOpen ? <LazyChartSnapshotDialog /> : null}
        {searchOpen ? <LazySymbolSearch /> : null}
        {indicatorsOpen ? <LazyIndicatorPicker /> : null}
        {settingsKind === "standard" ? <LazyIndicatorSettings /> : null}
        {drawingFavoritesOpen ? <LazyDrawingFavoritesPicker /> : null}
        {chartExportOpen ? <LazyChartDataExportDialog /> : null}
        {alertDraftOpen ? <LazyAlertDialog /> : null}
        {compareOpen ? <LazyCompareDialog /> : null}
        {derivedOpen || settingsKind === "derived" ? <LazyDerivedDialog /> : null}
        {syncOpen ? <LazySyncDialog /> : null}
        {changelogOpen ? <LazyChangelogDialog /> : null}
        {commandPaletteOpen ? <LazyCommandPalette /> : null}
        {intervalOpen ? <LazyIntervalQuickModal /> : null}
        {feedbackOpen ? <LazyFeedbackModal /> : null}
        {shortcutsOpen ? <LazyKeyboardShortcutsModal /> : null}
      </Suspense>
    </ModuleErrorBoundary>
  );
}

function TabTitleSync() {
  const symbol = useChartStore((s) => s.symbol);
  const quote = useChartStore((s) => s.quotes[s.symbol]);
  const displayCurrency = useChartStore((s) => s.displayCurrency);
  const fx = useFxRates();
  const lastUpdateRef = useRef<{ symbol: string; at: number }>({ symbol: "", at: 0 });

  useEffect(() => {
    const nextTitle = formatChartTabTitle(symbol, quote, displayCurrency, fx.rates);
    const now = Date.now();
    const symbolChanged = lastUpdateRef.current.symbol !== symbol;
    if (symbolChanged || now - lastUpdateRef.current.at >= 500) {
      document.title = nextTitle;
      lastUpdateRef.current = { symbol, at: now };
      return;
    }
    const remaining = 500 - (now - lastUpdateRef.current.at);
    const timer = setTimeout(() => {
      document.title = nextTitle;
      lastUpdateRef.current = { symbol, at: Date.now() };
    }, remaining);
    return () => clearTimeout(timer);
  }, [symbol, quote, displayCurrency, fx.rates]);

  return null;
}
function ToastManager() {
  const toasts = useChartStore((s) => s.toasts);
  const pausedRef = useRef(false);
  useEffect(() => {
    if (!toasts.length) return;
    const timer = setInterval(() => {
      if (pausedRef.current) return;
      const state = useChartStore.getState();
      state.toasts
        .filter((t) => Date.now() - t.time > 7000)
        .forEach((t) => state.dismissToast(t.id));
    }, 1000);
    return () => clearInterval(timer);
  }, [toasts.length]);
  if (!toasts.length) return null;
  return (
    <div
      className="toast-stack"
      aria-live="polite"
      onMouseEnter={() => { pausedRef.current = true; }}
      onMouseLeave={() => { pausedRef.current = false; }}
      onFocus={() => { pausedRef.current = true; }}
      onBlur={() => { pausedRef.current = false; }}
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`toast ${t.tone}`}
          role={t.tone === "error" ? "alert" : "status"}
        >
          <Bell size={17} />
          <div>
            <strong>{t.title}</strong>
            <p>{t.message}</p>
          </div>
          <IconButton
            label="Dismiss notification"
            onClick={() => useChartStore.getState().dismissToast(t.id)}
          >
            <X size={14} />
          </IconButton>
        </div>
      ))}
    </div>
  );
}



function WorkspaceNavigation({
  sidebar,
  toggleSidebar,
  openPanel,
  openChart,
  phone,
  tablet,
  onExport,
  onImport,
  deployment,
}: {
  sidebar: SidebarTab | null;
  toggleSidebar: (tab: SidebarTab) => void;
  openPanel: (tab: BottomTab) => void;
  openChart: () => void;
  phone: boolean;
  tablet: boolean;
  onExport: () => void;
  onImport: () => void;
  deployment?: ReactNode;
}) {
  const panel = useChartStore(s => s.bottomOpen ? s.bottomTab : null);
  const alertCount = useAlertStore(s => s.alerts.filter(a => a.status === "active").length);
  const toggleBottom = (tab: BottomTab) => {
    if (panel === tab) {
      useChartStore.getState().set({ bottomOpen: false });
      return;
    }
    openPanel(tab);
  };
  const phoneMenuFooter = phone ? (
    <div className="phone-menu-footer">
      <span>Powered by <a href="https://github.com/luxalgo/vela" target="_blank" rel="noreferrer">Vela™</a> &amp; PineTS</span>
      {deployment}
    </div>
  ) : undefined;
  return (
    <nav className={`utility-rail${phone ? " phone-bottom-nav" : ""}${tablet ? " tablet-right-rail" : ""}`} aria-label="Workspace navigation">
      {!tablet ? (
        <IconButton label="Chart" className="compact-nav-only" aria-pressed={!sidebar && !panel} onClick={openChart}>
          <ChartCandlestick size={20} />
          <span className="compact-nav-label" aria-hidden="true">Chart</span>
        </IconButton>
      ) : null}
      <IconButton label="Watchlists" aria-pressed={sidebar === "watchlist"} onClick={() => toggleSidebar("watchlist")}>
        {phone || tablet ? <List size={20} /> : <Bookmark size={20} />}
        <span className="compact-nav-label" aria-hidden="true">Watchlist</span>
      </IconButton>
      <div className="rail-alert">
        <IconButton label="Alerts" aria-pressed={sidebar === "alerts"} onClick={() => toggleSidebar("alerts")}>
          <Bell size={20} />
          <span className="compact-nav-label" aria-hidden="true">Alerts</span>
        </IconButton>
        {alertCount ? <span>{alertCount}</span> : null}
      </div>
      {phone ? (
        <>
          <PhoneWorkspacePanels navLabel="Module" active={Boolean(panel)} onSelect={openPanel} />
          <MainMenu compactLabel="Menü" onExport={onExport} onImport={onImport} footer={phoneMenuFooter} />
        </>
      ) : (
        <>
          {!tablet && (
            <>
              <IconButton label="Marktnachrichten" aria-pressed={panel === "news"} onClick={() => toggleBottom("news")}>
                <Newspaper size={20} />
              </IconButton>
              <IconButton label="Wirtschaftskalender" aria-pressed={panel === "calendar"} onClick={() => toggleBottom("calendar")}>
                <CalendarDays size={20} />
              </IconButton>
              <span className="rail-divider" aria-hidden="true" />
            </>
          )}
          <IconButton label="Object tree" aria-pressed={sidebar === "objects"} onClick={() => toggleSidebar("objects")}>
            <ListTree size={20} />
            <span className="compact-nav-label" aria-hidden="true">Objekte</span>
          </IconButton>
          <IconButton label="Order flow" aria-pressed={sidebar === "orderflow"} onClick={() => toggleSidebar("orderflow")}>
            <Layers size={20} />
            <span className="compact-nav-label" aria-hidden="true">Flow</span>
          </IconButton>
          <IconButton label="Depth of market (DOM)" aria-pressed={sidebar === "dom"} onClick={() => toggleSidebar("dom")}>
            <Rows3 size={20} />
            <span className="compact-nav-label" aria-hidden="true">DOM</span>
          </IconButton>
          {tablet ? <span className="tablet-rail-divider" aria-hidden="true" /> : null}
          <IconButton label="Terminal" className={tablet ? "tablet-rail-tool" : "compact-nav-only"} aria-pressed={panel === "terminal"} onClick={() => toggleBottom("terminal")}>
            <Terminal size={20} />
            <span className="compact-nav-label" aria-hidden="true">Terminal</span>
          </IconButton>
          <IconButton label="Pine editor" className={tablet ? "tablet-rail-tool" : "desktop-nav-only"} aria-pressed={panel === "pine"} onClick={() => toggleBottom("pine")}>
            <SquareTerminal size={20} />
          </IconButton>
          <span className="flex-1 desktop-nav-only" />
          <a className="engine-link desktop-nav-only" href="https://github.com/luxalgo/vela" target="_blank" rel="noreferrer" title="Powered by Vela">V</a>
        </>
      )}
    </nav>
  );
}
