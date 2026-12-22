import type { TerminalView } from "./commands";

export type TerminalLayoutMode = "single" | "split-2" | "split-3";
export type TerminalPaneId = "p1" | "p2" | "p3";
export const TERMINAL_MODULE_GROUPS = ["Aktien-Research", "Märkte", "Werkzeuge"] as const;

export interface TerminalModuleMeta {
  id: TerminalView;
  label: string;
  selectLabel: string;
  command: string;
  paneTitle: string;
  group: (typeof TERMINAL_MODULE_GROUPS)[number];
}

export const TERMINAL_MODULES: readonly TerminalModuleMeta[] = [
  { id: "home", label: "Übersicht (Hauptseite)", selectLabel: "HOME · Übersicht", command: "HOME", paneTitle: "ÜBERSICHT · MAKRO & MÄRKTE", group: "Märkte" },
  { id: "opps", label: "Trade-Möglichkeiten", selectLabel: "OPPS · Setups", command: "OPPS", paneTitle: "TRADE SETUPS", group: "Aktien-Research" },
  { id: "fa", label: "Fundamentals (FA)", selectLabel: "FA · Value", command: "FA", paneTitle: "FUNDAMENTALS", group: "Aktien-Research" },
  { id: "scan", label: "Stock bases", selectLabel: "SCAN · Bases", command: "SCAN", paneTitle: "STOCK BASES", group: "Aktien-Research" },
  { id: "markets", label: "Markets", selectLabel: "MARKETS · Global", command: "MARKETS", paneTitle: "GLOBAL MARKETS", group: "Märkte" },
  { id: "fx", label: "FX & Währungsstärke", selectLabel: "FX · Stärke & Zinsen", command: "FX", paneTitle: "FX · CURRENCY STRENGTH & RATES", group: "Märkte" },
  { id: "compare", label: "Compare", selectLabel: "COMPARE · Perf", command: "COMPARE", paneTitle: "COMPARE", group: "Werkzeuge" },
  { id: "capm", label: "CAPM", selectLabel: "CAPM · Beta", command: "AAPL CAPM", paneTitle: "CAPM BETA", group: "Werkzeuge" },
  { id: "noise", label: "NoiseMeter", selectLabel: "NOISE · Gaps & Streaks", command: "NOISE", paneTitle: "NOISEMETER · GAP & STREAK STATS", group: "Werkzeuge" },
  { id: "macro", label: "Macro", selectLabel: "MACRO · Cal", command: "MACRO", paneTitle: "MACRO CALENDAR", group: "Märkte" },
  { id: "news", label: "News", selectLabel: "NEWS · Feed", command: "NEWS", paneTitle: "NEWS FEED", group: "Märkte" },
  { id: "heatmap", label: "Heatmap", selectLabel: "HEATMAP · Sectors", command: "HEATMAP", paneTitle: "HEATMAP", group: "Märkte" },
  { id: "osint", label: "Tanker & Flights (OSINT)", selectLabel: "OSINT · Radar", command: "OSINT", paneTitle: "OSINT RADAR", group: "Märkte" },
  { id: "help", label: "Commands", selectLabel: "HELP · Keys", command: "HELP", paneTitle: "COMMANDS CHEAT SHEET", group: "Werkzeuge" },
  { id: "journal", label: "Setup-Journal", selectLabel: "JOURNAL · Setups", command: "JOURNAL", paneTitle: "SETUP JOURNAL", group: "Aktien-Research" },
  { id: "insiders", label: "Insider", selectLabel: "INSIDER · SEC", command: "INSIDER", paneTitle: "INSIDER-MELDUNGEN", group: "Aktien-Research" },
  { id: "optionsflow", label: "Optionsflow", selectLabel: "OPTIONS · Walls & GEX", command: "OPTIONSFLOW", paneTitle: "OPTIONS · WALLS & GEX", group: "Aktien-Research" },
  { id: "social", label: "Social-Recherche", selectLabel: "SOCIAL · X & Reddit", command: "SOCIAL", paneTitle: "SOCIAL-RECHERCHE", group: "Aktien-Research" },
];

export interface AutocompleteItem {
  key: string;
  description: string;
  category: "VIEW" | "LAYOUT" | "PANE" | "ORDER" | "SHORTCUT" | "CHART";
}

export const BASE_AUTOCOMPLETE_ITEMS: readonly AutocompleteItem[] = [
  { key: "HOME", description: "Hauptseite · Wichtigste Märkte, OAT–Bund & US10Y Spreads, Öl & Termine", category: "VIEW" },
  { key: "SPREADS", description: "Anleihen-Spreads (FR–DE OAT–Bund, IT–DE BTP–Bund, US 10Y–2Y, HY OAS)", category: "VIEW" },
  { key: "OPPS", description: "Trade-Möglichkeiten & Setups Hub (F2)", category: "VIEW" },
  { key: "JOURNAL", description: "Setup-Watchlist und Signal-Historie", category: "VIEW" },
  { key: "INSIDER", description: "SEC Form 4 Recherche", category: "VIEW" },
  { key: "OPTIONSFLOW", description: "Put/Call Walls, GEX, Max Pain, Expected Move & Greeks (kein API-Key)", category: "VIEW" },
  { key: "WALLS", description: "Put & Call Walls, Gamma Flip & Optionskette (US + BTC/ETH)", category: "VIEW" },
  { key: "GEX", description: "Dealer Gamma Exposure & Zero Gamma Profil", category: "VIEW" },
  { key: "SOCIAL", description: "Ticker-Trends auf X und WallStreetBets DE", category: "VIEW" },
  { key: "FA", description: "Fundamentals, Ratios & SEC Form 4 (F3)", category: "VIEW" },
  { key: "SCAN", description: "Stock Base Scanner (Confirmed Bases) (F6)", category: "VIEW" },
  { key: "MARKETS", description: "World Markets & Index Matrix (WEI) (F4)", category: "VIEW" },
  { key: "FX", description: "FX Währungsstärke (G8 / 28 Paare), Leitzinsen, 10J-Bonds & Forex-Kalender", category: "VIEW" },
  { key: "FOREX", description: "Relative Währungsstärke (0–100), Play-Back, Carry & Zentralbanken", category: "VIEW" },
  { key: "RATES", description: "G8 Zentralbanken, Leitzinsen & Staatsanleihen-Spreads", category: "VIEW" },
  { key: "COMPARE", description: "Relative Performance & Drawdowns (F7)", category: "VIEW" },
  { key: "CAPM", description: "Capital Asset Pricing Model & Beta", category: "VIEW" },
  { key: "NOISE", description: "NoiseMeter · Premarket-Gap, Gap-Close & Streak-Statistik", category: "VIEW" },
  { key: "MACRO", description: "Economic Calendar, Treasury Yields & CPI", category: "VIEW" },
  { key: "NEWS", description: "Real-Time Multi-Asset News Feed (F8)", category: "VIEW" },
  { key: "HEATMAP", description: "Treemap Sector & Asset Heatmap (F10)", category: "VIEW" },
  { key: "OSINT", description: "Marine AIS Vessels & ADS-B Flight Radar (F11)", category: "VIEW" },
  { key: "HELP", description: "Terminal Command & Hotkey Cheat Sheet (F1)", category: "SHORTCUT" },
  { key: "SPLIT 1", description: "Single Pane Full-Width Layout", category: "LAYOUT" },
  { key: "SPLIT 2", description: "Dual-Pane Layout (Primary + Secondary)", category: "LAYOUT" },
  { key: "SPLIT 3", description: "Bloomberg 3-Pane Grid Layout", category: "LAYOUT" },
  { key: "1-PANE", description: "Switch to 1-Pane View", category: "LAYOUT" },
  { key: "2-PANE", description: "Switch to 2-Pane Dual Layout", category: "LAYOUT" },
  { key: "3-PANE", description: "Switch to 3-Pane Tri-Split Layout", category: "LAYOUT" },
  { key: "GRID", description: "Switch to 3-Pane Bloomberg Grid", category: "LAYOUT" },
  { key: "PANE 1", description: "Focus Primary Pane (Ctrl+1)", category: "PANE" },
  { key: "PANE 2", description: "Focus Secondary Pane (Ctrl+2)", category: "PANE" },
  { key: "PANE 3", description: "Focus Tertiary Pane (Ctrl+3)", category: "PANE" },
  { key: "CLEAR", description: "Clear Terminal Status & Output", category: "SHORTCUT" },
  { key: "BUY", description: "Stage Paper Buy Order (BUY <TICKER> [QTY] [@ PRICE])", category: "ORDER" },
  { key: "SELL", description: "Stage Paper Sell Order (SELL <TICKER> [QTY] [@ PRICE])", category: "ORDER" },
  { key: "QUOTE", description: "Open Ticker Chart & Quote (QUOTE <TICKER>)", category: "SHORTCUT" },
  { key: "DES", description: "Company Description & Financials (DES <TICKER>)", category: "SHORTCUT" },
  { key: "WEI", description: "World Equity Indices & Macro Matrices", category: "SHORTCUT" },
  { key: "FLOW", description: "Footprint Bid×Ask Orderflow & Cumulative Delta", category: "SHORTCUT" },
];

const PANE_TITLE_BY_VIEW = new Map(TERMINAL_MODULES.map((m) => [m.id, m.paneTitle] as const));

export function getPaneTitle(paneView: TerminalView): string {
  return PANE_TITLE_BY_VIEW.get(paneView) ?? "ANALYSIS";
}

export function resolveActivePaneForLayout(activePane: TerminalPaneId, nextMode: TerminalLayoutMode): TerminalPaneId {
  if (nextMode === "single") return "p1";
  if (nextMode === "split-2" && activePane === "p3") return "p2";
  return activePane;
}

/**
 * Ensures Pane 2 never mirrors Pane 1 when `view === "fa"` in split-2 or split-3,
 * and avoids colliding with Pane 3's default Markets feed when split-3 is active.
 */
export function resolveSecondaryPaneView(
  p1View: TerminalView,
  p2View: TerminalView,
  p3View: TerminalView,
  layoutMode: TerminalLayoutMode,
): TerminalView {
  if (p1View === "fa" && p2View === "fa") {
    return layoutMode === "split-3" && p3View === "markets" ? "macro" : "markets";
  }
  return p2View;
}

export function computePaneCloseState(
  paneId: "p2" | "p3",
  layoutMode: TerminalLayoutMode,
  activePane: TerminalPaneId,
  pane2View: TerminalView,
  pane3View: TerminalView,
): {
  layoutMode: TerminalLayoutMode;
  activePane: TerminalPaneId;
  pane2View: TerminalView;
} {
  if (paneId === "p3") {
    return {
      layoutMode: "split-2",
      activePane: activePane === "p3" ? "p2" : activePane,
      pane2View,
    };
  }
  if (layoutMode === "split-3") {
    return {
      layoutMode: "split-2",
      activePane: activePane === "p3" ? "p2" : activePane,
      pane2View: pane3View,
    };
  }
  return {
    layoutMode: "single",
    activePane: "p1",
    pane2View,
  };
}
