"use client";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  Camera,
  ChartNoAxesCombined,
  ChevronsLeft,
  Cloud,
  Code2,
  Command,
  Download,
  ExternalLink,
  GitCompare,
  Keyboard,
  BookOpen,
  Layers,
  LayoutGrid,
  ListFilter,
  Moon,
  Newspaper,
  PenTool,
  PieChart,
  Pin,
  Rows3,
  ScanSearch,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Terminal,
  Trophy,
  Wallet,
  X,
} from "lucide-react";
import { useChartStore } from "@/stores/useChartStore";
import { useWatchlistStore } from "@/stores/useWatchlistStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { useLinkStore } from "@/stores/useLinkStore";
import { useAlpacaStore } from "@/stores/useAlpacaStore";
import { useTwelveDataStore } from "@/stores/useTwelveDataStore";
import { PRIMARY_CELL } from "@/hooks/useOverlays";
import { setOverlay } from "@/lib/chart/overlays";
import { currentPriceAlertDraft } from "@/lib/alerts/priceDraft";
import { openAffenTerminalWindow } from "@/lib/windowScope";
import { SYMBOLS, describeSymbol } from "@/lib/symbols";
import { getPrimaryChart } from "@/hooks/useVelaChart";
import { seriesPreferencesHost } from "@/lib/chart/seriesBinding";
import { readSeriesPreferences } from "@/lib/chart/seriesPreferences";
import { resolveFootprintChart } from "@/lib/orderflow/footprint";
import { IEX_TICKER, iexSymbol, isYahooTicker, symbolLabel } from "@/lib/symbolId";
import { normalizeInterval, parseInterval } from "@/lib/market/intervals";
import { resolveOptionsTarget } from "@/lib/market/optionsAnalytics";
import { canonicalAssetDisplayName, expandSearchAliases } from "@/lib/market/symbolAliases";
import { symbolToBookmarkPath } from "@/lib/market/symbolRoute";
import { cycleWatchlistSymbol, orderedWatchlistSymbols } from "@/lib/chart/workspaceShortcuts";
import type { BottomTab } from "@/types/trading";
import { Modal } from "./ui";

interface PaletteAction {
  id: string;
  group: "Symbole" | "Timeframes" | "Module" | "Chart & Tools" | "App";
  label: string;
  hint?: string;
  shortcut?: string;
  keywords: string;
  icon: typeof Command;
  run: () => void;
}

const QUICK_INTERVALS = ["1m", "5m", "15m", "1h", "4h", "1D", "1W"] as const;

const PANEL_ACTIONS: ReadonlyArray<{
  id: BottomTab;
  label: string;
  keywords: string;
  icon: typeof Activity;
}> = [
  { id: "terminal", label: "AffenTerminal öffnen", keywords: "terminal research opps setups noisemeter", icon: Terminal },
  { id: "strategy", label: "Strategy Tester öffnen", keywords: "strategy backtest walk forward monte carlo", icon: BarChart3 },
  { id: "orderflow", label: "Order Flow Panel öffnen", keywords: "orderflow footprint cvd volume profile", icon: Layers },
  { id: "trading", label: "Paper Trading öffnen", keywords: "paper trading order ticket risk sizer", icon: Wallet },
  { id: "dom", label: "Depth of Market (DOM) öffnen", keywords: "dom orderbook ladder depth", icon: Rows3 },
  { id: "portfolio", label: "Portfolio öffnen", keywords: "portfolio holdings lots pnl", icon: PieChart },
  { id: "screener", label: "Screener öffnen", keywords: "screener scan filter stocks crypto", icon: ListFilter },
  { id: "pine", label: "Pine Editor öffnen", keywords: "pine script code editor indicator", icon: Code2 },
  { id: "heatmap", label: "Heatmap öffnen", keywords: "heatmap market treemap", icon: LayoutGrid },
  { id: "news", label: "News Feed öffnen", keywords: "news headlines rss", icon: Newspaper },
  { id: "overview", label: "Market Overview öffnen", keywords: "overview quote technicals", icon: Activity },
];

export function CommandPalette() {
  const open = useChartStore((s) => s.commandPaletteOpen);
  if (!open) return null;
  return <CommandPaletteModal />;
}

function CommandPaletteModal() {
  const symbol = useChartStore((s) => s.symbol);
  const timeframe = useChartStore((s) => s.timeframe);
  const aiAnalysisOn = useChartStore((s) => s.aiAnalysisOn);
  const optionsWallsOn = useChartStore((s) => s.optionsWallsOn);
  const patternsOn = useChartStore((s) => s.patternsOn);
  const theme = useWorkspaceStore((s) => s.theme);
  const replay = useWorkspaceStore((s) => s.replay.active);
  const focusMode = useWorkspaceStore((s) => s.focusMode);
  const alpacaEnabled = useAlpacaStore((s) => s.enabled);
  const twelveDataEnabled = useTwelveDataStore((s) => s.enabled);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    useChartStore.getState().set({ commandPaletteOpen: false });
  }, []);

  const actions = useMemo<PaletteAction[]>(() => {
    const q = query.trim();
    const qLower = q.toLowerCase();
    const qUpper = q.toUpperCase();
    const items: PaletteAction[] = [];

    const openPanel = (tab: BottomTab) => {
      if (tab === "orderflow" || tab === "dom") {
        useChartStore.getState().set({ sidebarOpen: true, sidebarTab: tab });
        return;
      }
      useChartStore.getState().set({ bottomOpen: true, bottomTab: tab });
    };

    // Dynamic direct interval command if query looks like an interval (e.g. "3m", "2h", "3D", "45s")
    if (q && /^\d+[smhdwMtT]$/.test(q) && parseInterval(q)) {
      const normalized = normalizeInterval(q);
      items.push({
        id: `dyn-tf-${normalized}`,
        group: "Timeframes",
        label: `Timeframe auf ${normalized} wechseln`,
        hint: `Aktuell: ${timeframe}`,
        keywords: `${normalized} timeframe interval`,
        icon: Activity,
        run: () => useChartStore.getState().set({ timeframe: normalized }),
      });
    }

    // Dynamic direct symbol jump if user typed a valid ticker
    const fallbackItems: PaletteAction[] = [];
    if (q.length >= 2 && q.length <= 16) {
      const matchedCatalog = SYMBOLS.filter((s) => {
        const hay = `${s.symbol} ${s.name} ${s.base} ${symbolLabel(s.symbol)}`.toLowerCase();
        return hay.includes(qLower);
      }).slice(0, 6);

      const aliasMatch = expandSearchAliases(q);
      const seenSymbols = new Set<string>(matchedCatalog.map((s) => s.symbol));
      const connectedApiItems: PaletteAction[] = [];

      for (const canon of aliasMatch.canonicalTickers.slice(0, 4)) {
        const displayName = canonicalAssetDisplayName(canon);
        if (!displayName) continue;
        const cleanCanon = canon.replace(/\./g, "-");
        if (alpacaEnabled && IEX_TICKER.test(canon)) {
          const iex = iexSymbol(canon);
          if (!seenSymbols.has(iex)) {
            seenSymbols.add(iex);
            connectedApiItems.push({
              id: `sym-iex-${canon}`,
              group: "Symbole",
              label: `${canon} — ${displayName}`,
              hint: `${iex} · Alpaca · IEX · Live`,
              keywords: `${canon} ${displayName} stock etf alpaca iex`,
              icon: Search,
              run: () => useChartStore.getState().set({ symbol: iex }),
            });
          }
        }
        const yf = `YF:${cleanCanon}`;
        if (seenSymbols.has(yf) || seenSymbols.has(`${canon}USDT`)) continue;
        if (isYahooTicker(cleanCanon)) {
          seenSymbols.add(yf);
          const targetBucket = twelveDataEnabled ? connectedApiItems : fallbackItems;
          targetBucket.push({
            id: `sym-alias-${canon}`,
            group: "Symbole",
            label: `${canon} — ${displayName}`,
            hint: `${yf} · ${twelveDataEnabled ? "Twelve Data · Live" : "Twelve Data · API-Key"}`,
            keywords: `${canon} ${displayName} stock etf twelvedata`,
            icon: Search,
            run: () => useChartStore.getState().set({ symbol: yf }),
          });
        }
      }

      items.push(...connectedApiItems);

      for (const s of matchedCatalog) {
        const desc = describeSymbol(s.symbol);
        items.push({
          id: `sym-${s.symbol}`,
          group: "Symbole",
          label: `${symbolLabel(s.symbol)} — ${s.name}`,
          hint: `${desc.venue.toUpperCase()} · ${desc.feed}`,
          keywords: `${s.symbol} ${s.name} ${s.base}`,
          icon: Search,
          run: () => useChartStore.getState().set({ symbol: s.symbol }),
        });
      }

      const cleanTicker = qUpper.replace(/^(?:YF|IEX|SIP):/, "");
      if (
        isYahooTicker(cleanTicker) &&
        !seenSymbols.has(`YF:${cleanTicker}`) &&
        !seenSymbols.has(`IEX:${cleanTicker}`) &&
        !seenSymbols.has(cleanTicker) &&
        aliasMatch.canonicalTickers.length === 0
      ) {
        const useAlpacaDirect = alpacaEnabled && IEX_TICKER.test(cleanTicker);
        const directSym = useAlpacaDirect ? iexSymbol(cleanTicker) : `YF:${cleanTicker}`;
        const targetBucket = useAlpacaDirect || twelveDataEnabled ? items : fallbackItems;
        targetBucket.push({
          id: `sym-api-${cleanTicker}`,
          group: "Symbole",
          label: `Aktie / ETF laden: ${cleanTicker}`,
          hint: useAlpacaDirect
            ? `${directSym} · Alpaca · IEX · Live`
            : `${directSym} · ${twelveDataEnabled ? "Twelve Data · Live" : "Twelve Data · API-Key"}`,
          keywords: `${cleanTicker} stock etf alpaca twelvedata`,
          icon: Search,
          run: () => useChartStore.getState().set({ symbol: directSym }),
        });
      }
    }

    // Core Chart & Tools
    const coreTools: PaletteAction[] = [
      {
        id: "tool-search",
        group: "Chart & Tools",
        label: "Symbolsuche öffnen",
        hint: `Aktuell: ${symbolLabel(symbol)}`,
        shortcut: "/",
        keywords: "symbol search ticker wechseln suchen",
        icon: Search,
        run: () => useChartStore.getState().set({ searchOpen: true, searchTarget: "chart" }),
      },
      {
        id: "tool-indicators",
        group: "Chart & Tools",
        label: "Indikatoren hinzufügen",
        shortcut: "Alt+I",
        keywords: "indicators studien ema rsi macd vwap tpo",
        icon: ChartNoAxesCombined,
        run: () => useChartStore.getState().set({ indicatorsOpen: true }),
      },
      {
        id: "tool-alert",
        group: "Chart & Tools",
        label: `Preis-Alert für ${symbolLabel(symbol)} erstellen`,
        shortcut: "Alt+A",
        keywords: "alert alarm benachrichtigung preis",
        icon: Bell,
        run: () => useChartStore.getState().set({ alertDraft: currentPriceAlertDraft() }),
      },
      {
        id: "tool-ai-analysis",
        group: "Chart & Tools",
        label: aiAnalysisOn
          ? "AI Chartanalyse ausblenden (Zeichnungen entfernen)"
          : "AI Chartanalyse starten (Struktur, OB/FVG, Trendlinien & Setup)",
        hint: "Zeichnet direkt im Chart",
        shortcut: "Alt+X",
        keywords: "ai ki chartanalyse analyse bos choch order block fvg trendlinie support resistance fib setup",
        icon: Sparkles,
        run: () => {
          const next = !useChartStore.getState().aiAnalysisOn;
          useChartStore.getState().set({ aiAnalysisOn: next, ...(!next ? { aiAnalysisReport: null } : {}) });
          if (!next) setOverlay(PRIMARY_CELL, "ai-analysis", []);
        },
      },
      {
        id: "tool-options-walls",
        group: "Chart & Tools",
        label: optionsWallsOn
          ? "Optionsflow / Put & Call Walls im Chart ausblenden"
          : "Optionsflow: Put/Call Walls, Gamma Flip & Max Pain anzeigen",
        hint: "Kein API-Key nötig",
        shortcut: "Alt+W",
        keywords: "options optionsflow put call wall walls gex gamma flip max pain expected move overlay",
        icon: Layers,
        run: () => {
          const next = !useChartStore.getState().optionsWallsOn;
          useChartStore.getState().set({ optionsWallsOn: next });
          if (!next) setOverlay(PRIMARY_CELL, "options", []);
        },
      },
      {
        id: "tool-patterns",
        group: "Chart & Tools",
        label: patternsOn
          ? "Pattern Recognition & Elliott Waves ausblenden"
          : "Pattern Recognition & Elliott Waves einschalten (1–5, A-B-C, Chart & Candles)",
        hint: "Erkennt Elliott Waves, Chart- & Kerzenmuster inkl. Zielprojektion",
        shortcut: "Alt+P",
        keywords: "pattern recognition elliott wave wellen 1-5 abc impulse muster candlestick chart cup handle pennant double top triangle flag",
        icon: ScanSearch,
        run: () => {
          const next = !useChartStore.getState().patternsOn;
          useChartStore.getState().set({ patternsOn: next });
          if (!next) setOverlay(PRIMARY_CELL, "patterns", []);
        },
      },
      {
        id: "tool-options-dashboard",
        group: "Module",
        label: "Optionen: Put/Call Walls, GEX & Optionskette öffnen",
        hint: "US-Aktien, Tokenized Perps, BTC & ETH",
        keywords: "options optionsflow put call walls gex gamma max pain greeks unusual skew hyperliquid bybit binance",
        icon: Activity,
        run: () => {
          openPanel("terminal");
          const resolved = resolveOptionsTarget(symbol);
          const cleanTicker = resolved?.ticker ?? symbol.replace(/^(?:YF|IEX|SIP|BINANCE|BYBIT|HL):/, "");
          if (typeof window !== "undefined") {
            setTimeout(() => {
              window.dispatchEvent(
                new CustomEvent("affentrader:terminal-view", {
                  detail: { view: "optionsflow", ticker: cleanTicker },
                }),
              );
            }, 60);
          }
        },
      },
      {
        id: "tool-compare",
        group: "Chart & Tools",
        label: "Symbol vergleichen (Compare / Spread)",
        shortcut: "Alt+C",
        keywords: "compare vergleich overlay spread",
        icon: GitCompare,
        run: () => useChartStore.getState().set({ compareOpen: true }),
      },
      {
        id: "tool-trendline",
        group: "Chart & Tools",
        label: "Trendlinie zeichnen",
        shortcut: "Alt+T",
        keywords: "draw trendline zeichnen linie",
        icon: PenTool,
        run: () => useChartStore.getState().set({ drawing: "trendline" }),
      },
      {
        id: "tool-fib",
        group: "Chart & Tools",
        label: "Fibonacci Retracement zeichnen",
        shortcut: "Alt+F",
        keywords: "draw fib fibonacci retracement goldener schnitt",
        icon: PenTool,
        run: () => useChartStore.getState().set({ drawing: "fibretracement" }),
      },
      {
        id: "tool-hline",
        group: "Chart & Tools",
        label: "Horizontale Linie zeichnen",
        shortcut: "Alt+H",
        keywords: "draw horizontal line support resistance linie",
        icon: PenTool,
        run: () => useChartStore.getState().set({ drawing: "hline" }),
      },
      {
        id: "tool-vline",
        group: "Chart & Tools",
        label: "Vertikale Linie zeichnen",
        shortcut: "Alt+V",
        keywords: "draw vertical line zeit linie",
        icon: PenTool,
        run: () => useChartStore.getState().set({ drawing: "vline" }),
      },
      {
        id: "tool-hray",
        group: "Chart & Tools",
        label: "Horizontaler Strahl (Horizontal Ray)",
        shortcut: "Alt+J",
        keywords: "draw horizontal ray strahl hray",
        icon: PenTool,
        run: () => useChartStore.getState().set({ drawing: "hray" }),
      },
      {
        id: "tool-box",
        group: "Chart & Tools",
        label: "Rechteck / Zone zeichnen",
        shortcut: "Alt+B",
        keywords: "draw box rectangle rechteck zone orderblock",
        icon: PenTool,
        run: () => useChartStore.getState().set({ drawing: "box" }),
      },
      {
        id: "tool-channel",
        group: "Chart & Tools",
        label: "Parallel Channel zeichnen",
        shortcut: "Alt+N",
        keywords: "draw parallel channel trendkanal",
        icon: PenTool,
        run: () => useChartStore.getState().set({ drawing: "parallelchannel" }),
      },
      {
        id: "tool-reset-view",
        group: "Chart & Tools",
        label: "Chart-Ansicht & Preisskala zurücksetzen",
        shortcut: "Alt+R",
        keywords: "reset chart view autoscale zuruecksetzen ansicht",
        icon: Activity,
        run: () => useChartStore.getState().set({ command: { id: Date.now(), kind: "recent" } }),
      },
      {
        id: "tool-log-scale",
        group: "Chart & Tools",
        label: "Logarithmische Skala umschalten (Log ↔ Linear)",
        shortcut: "Alt+L",
        keywords: "log logarithmic skala linear y-achse",
        icon: Activity,
        run: () => {
          const s = useChartStore.getState();
          s.set({ logarithmic: !s.logarithmic });
        },
      },
      {
        id: "tool-watchlist-next",
        group: "Chart & Tools",
        label: "Nächstes Symbol in Watchlist laden",
        shortcut: "Leertaste",
        keywords: "watchlist next ticker weiter space leertaste",
        icon: Search,
        run: () => {
          const s = useChartStore.getState();
          const wl = useWatchlistStore.getState();
          const symbols = orderedWatchlistSymbols(wl.lists, wl.activeId, wl.sort, s.quotes);
          const next = cycleWatchlistSymbol(symbols, s.symbol, 1);
          if (next) s.set({ symbol: next });
        },
      },
      {
        id: "tool-watchlist-prev",
        group: "Chart & Tools",
        label: "Vorheriges Symbol in Watchlist laden",
        shortcut: "Shift+Leertaste",
        keywords: "watchlist previous ticker zurueck shift space leertaste",
        icon: Search,
        run: () => {
          const s = useChartStore.getState();
          const wl = useWatchlistStore.getState();
          const symbols = orderedWatchlistSymbols(wl.lists, wl.activeId, wl.sort, s.quotes);
          const prev = cycleWatchlistSymbol(symbols, s.symbol, -1);
          if (prev) s.set({ symbol: prev });
        },
      },
      {
        id: "tool-replay",
        group: "Chart & Tools",
        label: replay ? "Bar Replay beenden" : "Bar Replay starten",
        keywords: "replay backtest bar simulation",
        icon: ChevronsLeft,
        run: () => useWorkspaceStore.getState().commandReplay(replay ? "stop" : "start"),
      },
      {
        id: "tool-snapshot",
        group: "Chart & Tools",
        label: "Chart-Snapshot (PNG) aufnehmen",
        shortcut: "Alt+S",
        keywords: "snapshot screenshot png bild",
        icon: Camera,
        run: () => useChartStore.getState().set({ command: { id: Date.now(), kind: "snapshot" } }),
      },
      {
        id: "tool-export",
        group: "Chart & Tools",
        label: "Chartdaten exportieren (CSV / JSON)",
        keywords: "export csv json ohlcv download",
        icon: Download,
        run: () => useChartStore.getState().set({ chartExportOpen: true }),
      },
      {
        id: "tool-settings",
        group: "Chart & Tools",
        label: "Chart-Einstellungen öffnen",
        keywords: "settings einstellungen appearance farben",
        icon: SlidersHorizontal,
        run: () => useChartStore.getState().set({ command: { id: Date.now(), kind: "settings" } }),
      },
    ];

    // Modules
    const moduleActions: PaletteAction[] = PANEL_ACTIONS.map((p) => ({
      id: `panel-${p.id}`,
      group: "Module",
      label: p.label,
      keywords: p.keywords,
      icon: p.icon,
      run: () => openPanel(p.id),
    }));

    // Timeframes
    const tfActions: PaletteAction[] = QUICK_INTERVALS.map((tf) => ({
      id: `tf-${tf}`,
      group: "Timeframes",
      label: `Timeframe ${tf}`,
      hint: timeframe === tf ? "Aktiv" : undefined,
      keywords: `timeframe interval ${tf}`,
      icon: Activity,
      run: () => useChartStore.getState().set({ timeframe: tf }),
    }));

    // App actions
    const appActions: PaletteAction[] = [
      {
        id: "app-theme",
        group: "App",
        label: theme === "dark" ? "Zu Light Mode wechseln" : "Zu Dark Mode wechseln",
        hint: `Aktuell: ${theme === "dark" ? "Dark" : "Light"}`,
        keywords: "theme dark light hell dunkel farbe",
        icon: theme === "dark" ? Sun : Moon,
        run: () => useWorkspaceStore.getState().setTheme(theme === "dark" ? "light" : "dark"),
      },
      {
        id: "app-terminal-window",
        group: "App",
        label: "AffenTerminal in neuem Fenster öffnen",
        keywords: "terminal popout fenster window noisemeter",
        icon: ExternalLink,
        run: () => {
          const link = useLinkStore.getState();
          const group = link.group === "off" ? "red" : link.group;
          if (link.group === "off") link.setGroup("red");
          const ticker = symbol.startsWith("YF:") ? symbol.slice(3) : undefined;
          openAffenTerminalWindow("opps", ticker, group);
        },
      },
      {
        id: "app-changelog",
        group: "App",
        label: "Updates & Changelog anzeigen",
        keywords: "updates changelog neuigkeiten version release",
        icon: Sparkles,
        run: () => useChartStore.getState().set({ changelogOpen: true }),
      },
      {
        id: "app-feedback",
        group: "App",
        label: "Feedback geben",
        hint: "Bug, Wunsch oder Lob senden",
        keywords: "feedback bug feature wunsch idee melden kontakt lob",
        icon: Sparkles,
        run: () => useChartStore.getState().set({ feedbackOpen: true }),
      },
      {
        id: "app-classic-overlay",
        group: "App",
        label: "Oberfläche umschalten (Modern / Klassisches Overlay)",
        hint: "Toolbar-Ansicht wechseln",
        keywords: "classic klassisch overlay modern clean toolbar layout",
        icon: Sparkles,
        run: () => useWorkspaceStore.getState().toggleClassicOverlay(),
      },
      {
        id: "chart-interval-quick",
        group: "Timeframes",
        label: "Zeitraum per Tastatur ändern (60, 1h, 1D…)",
        hint: "Zahl tippen",
        keywords: "timeframe zeitraum intervall 60 60m 1h 4h 1d 1w 1m",
        icon: Sparkles,
        run: () => useChartStore.getState().set({ intervalOpen: true, intervalSeed: "" }),
      },
      {
        id: "app-install-ios",
        group: "App",
        label: "Auf iPhone installieren (Safari PWA)",
        hint: "Home-Bildschirm Anleitung",
        keywords: "iphone ios safari pwa app installieren home bildschirm add to home screen",
        icon: Sparkles,
        run: () => useChartStore.getState().set({ pwaInstallOpen: true }),
      },
      {
        id: "app-copy-bookmark",
        group: "App",
        label: `Bookmark-URL kopieren (${symbolToBookmarkPath(symbol)})`,
        hint: "Direktlink als Browser-Lesezeichen",
        keywords: "bookmark url link lesezeichen teilen share direct",
        icon: ExternalLink,
        run: () => {
          const path = symbolToBookmarkPath(symbol);
          const full = typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
          void navigator.clipboard?.writeText(full).then(
            () => useChartStore.getState().toast("Bookmark-URL kopiert", full, "success"),
            () => useChartStore.getState().toast("Bookmark-URL", full, "info"),
          );
        },
      },
      {
        id: "app-currency-eur",
        group: "App",
        label: "Chart-Währung auf EUR (€) umstellen",
        hint: "Rechnet Y-Achse & OHLC live in Euro um (EZB-Kurs)",
        keywords: "waehrung currency euro eur umrechnen y-achse preis",
        icon: Activity,
        run: () => {
          useChartStore.getState().set({ displayCurrency: "EUR" });
          useChartStore.getState().toast("Anzeigewährung: EUR", "Y-Achse & OHLC werden in Euro angezeigt.", "success");
        },
      },
      {
        id: "app-currency-usd",
        group: "App",
        label: "Chart-Währung auf USD ($) umstellen",
        hint: "Rechnet Y-Achse & OHLC live in US-Dollar um",
        keywords: "waehrung currency dollar usd umrechnen y-achse preis",
        icon: Activity,
        run: () => {
          useChartStore.getState().set({ displayCurrency: "USD" });
          useChartStore.getState().toast("Anzeigewährung: USD", "Y-Achse & OHLC werden in US-Dollar angezeigt.", "success");
        },
      },
      {
        id: "app-currency-native",
        group: "App",
        label: "Chart-Währung auf Original zurücksetzen",
        hint: "Zeigt die native Börsenwährung des Symbols",
        keywords: "waehrung currency original native reset zuruecksetzen",
        icon: Activity,
        run: () => {
          useChartStore.getState().set({ displayCurrency: "NATIVE" });
          useChartStore.getState().toast("Originalwährung aktiv", "Chart zeigt wieder die native Börsenwährung.", "info");
        },
      },
      {
        id: "app-tz-berlin",
        group: "App",
        label: "Zeitzone: Deutschland (Berlin · MEZ/MESZ)",
        hint: "Europe/Berlin (automatisch Sommer-/Winterzeit)",
        keywords: "zeitzone timezone deutschland berlin mez mesz cet cest uhrzeit",
        icon: Activity,
        run: () => {
          useChartStore.getState().set({ timezone: "Europe/Berlin" });
          useChartStore.getState().toast("Zeitzone gesetzt", "Deutschland (Berlin · MEZ/MESZ)", "success");
        },
      },
      {
        id: "app-guide",
        group: "App",
        label: "Hilfe & Funktionen",
        hint: "Chart bedienen, Einstellungen zurücksetzen und Werkzeuge kennenlernen",
        keywords: "anleitung handbuch referenz einsteiger reset defaults hilfe guide",
        icon: BookOpen,
        run: () => useChartStore.getState().set({ shortcutsOpen: "guide" }),
      },
      {
        id: "app-shortcuts",
        group: "App",
        label: "Tastenkürzel & Power-Tricks anzeigen",
        hint: "Watchlist (Leertaste), Alt+T/F/H/V/R, Strg+Drag Klonen…",
        shortcut: "?",
        keywords: "shortcuts tastenkuerzel hotkeys tastatur hilfe cheat sheet klonen",
        icon: Keyboard,
        run: () => useChartStore.getState().set({ shortcutsOpen: true }),
      },
      {
        id: "app-focus-mode",
        group: "App",
        label: focusMode ? "Focus Mode beenden (alle Panels zeigen)" : "Focus Mode aktivieren (Clean Chart)",
        hint: "Nur Chart, Suche & Pro-Overlays",
        shortcut: "Alt+Shift+F",
        keywords: "focus mode clean zen minimal ablenkungsfrei vollbild",
        icon: Sparkles,
        run: () => useWorkspaceStore.getState().toggleFocusMode(),
      },
      {
        id: "app-footprint-pin-current",
        group: "App",
        label: "Footprint: Aktuelle Kerze anpinnen (feste Größe)",
        hint: "Zeigt die Live-Footprint-Kerze unabhängig von Zoom & Scroll immer in fester Größe",
        keywords: "footprint pin anpinnen aktuelle kerze live feste groesse fixiert",
        icon: Pin,
        run: () => {
          const chartState = useChartStore.getState();
          if (chartState.chartType !== "footprint") {
            chartState.set({ chartType: "footprint" });
          }
          const owner = useWorkspaceStore.getState().activeId;
          const host = seriesPreferencesHost(owner);
          const primary = getPrimaryChart();
          const base = host.read() ?? (primary ? readSeriesPreferences(primary.renderer.getConfig()) : null);
          if (base) {
            const currentFp = resolveFootprintChart(base.footprint);
            const nextPinned = !currentFp.pinCurrentCandle;
            host.write({
              ...base,
              footprint: { ...currentFp, pinCurrentCandle: nextPinned },
            });
            chartState.toast(
              nextPinned ? "Live-Footprint angepinnt" : "Live-Footprint gelöst",
              nextPinned
                ? "Die aktuelle Kerze bleibt unabhängig von Zoom & Position in fester Größe sichtbar."
                : "Die feste Live-Footprint-Ansicht wurde ausgeblendet.",
              "info",
            );
          }
        },
      },
      {
        id: "app-wsb-challenge",
        group: "App",
        label: "r/wallstreetbetsGER 100k Challenge & Leaderboard öffnen",
        hint: "100.000 $ Startkapital · 5× Hebel · Reddit-Leaderboard",
        keywords: "challenge leaderboard wallstreetbets wsb reddit 100k wettbewerb rangliste",
        icon: Trophy,
        run: () => window.location.assign("/challenge"),
      },
      {
        id: "app-sync",
        group: "App",
        label: "Geräte-Sync öffnen",
        keywords: "sync cloud backup geraete",
        icon: Cloud,
        run: () => useChartStore.getState().set({ syncOpen: true }),
      },
    ];

    const allStatic = [...coreTools, ...moduleActions, ...appActions, ...tfActions];
    if (!qLower) {
      return [...coreTools.slice(0, 5), ...moduleActions.slice(0, 6), ...appActions, ...tfActions];
    }

    const filteredStatic = allStatic.filter((a) =>
      `${a.label} ${a.hint ?? ""} ${a.group} ${a.keywords}`.toLowerCase().includes(qLower),
    );
    return [...items, ...filteredStatic, ...fallbackItems].slice(0, 24);
  }, [query, symbol, timeframe, aiAnalysisOn, optionsWallsOn, patternsOn, theme, replay, focusMode, alpacaEnabled, twelveDataEnabled]);

  const clampedIndex = Math.min(activeIndex, Math.max(0, actions.length - 1));
  const runAction = (action: PaletteAction) => {
    close();
    action.run();
  };

  const scrollIntoView = (index: number) => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-cmd-index="${index}"]`);
    el?.scrollIntoView({ block: "nearest" });
  };

  return (
    <Modal
      title="Command Palette"
      className="command-palette-modal"
      onClose={close}
      initialFocusSelector='input[aria-label="Befehl oder Symbol suchen"]'
    >
      <div className="search-field command-palette-input">
        <Command size={17} aria-hidden="true" />
        <input
          aria-label="Befehl oder Symbol suchen"
          placeholder="Symbol, Timeframe (z. B. 15m), Modul oder Aktion suchen…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && actions.length > 0) {
              e.preventDefault();
              const next = (clampedIndex + 1) % actions.length;
              setActiveIndex(next);
              scrollIntoView(next);
            } else if (e.key === "ArrowUp" && actions.length > 0) {
              e.preventDefault();
              const next = (clampedIndex - 1 + actions.length) % actions.length;
              setActiveIndex(next);
              scrollIntoView(next);
            } else if (e.key === "Enter" && actions[clampedIndex]) {
              e.preventDefault();
              runAction(actions[clampedIndex]);
            }
          }}
        />
        {query ? (
          <button
            type="button"
            className="icon-button"
            aria-label="Suche leeren"
            onClick={() => setQuery("")}
          >
            <X size={14} />
          </button>
        ) : null}
        <kbd>ESC</kbd>
      </div>
      <div
        ref={listRef}
        className="command-palette-list"
        role="listbox"
        aria-label="Verfügbare Befehle"
      >
        {actions.length === 0 ? (
          <div className="empty-table">Keine passenden Befehle oder Symbole für „{query}“.</div>
        ) : (
          actions.map((action, idx) => {
            const Icon = action.icon;
            const prevGroup = idx > 0 ? actions[idx - 1].group : null;
            const showGroup = action.group !== prevGroup;
            return (
              <div key={action.id}>
                {showGroup ? <div className="command-palette-group">{action.group}</div> : null}
                <button
                  type="button"
                  role="option"
                  aria-selected={idx === clampedIndex}
                  data-cmd-index={idx}
                  className={`command-palette-item${idx === clampedIndex ? " active" : ""}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => runAction(action)}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span className="command-palette-label">
                    <strong>{action.label}</strong>
                    {action.hint ? <small>{action.hint}</small> : null}
                  </span>
                  {action.shortcut ? <kbd>{action.shortcut}</kbd> : null}
                </button>
              </div>
            );
          })
        )}
      </div>
    </Modal>
  );
}
