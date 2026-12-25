import { currentPriceAlertDraft } from "@/lib/alerts/priceDraft";
import { getPrimaryChart } from "@/hooks/useVelaChart";
import { chartViewHost } from "@/lib/chart/viewBinding";
import { readChartView } from "@/lib/chart/viewPreferences";
import { typeToSearch } from "@/lib/chart/typeToSearch";
import { isSection, sortEntries, type SortSpec } from "@/lib/watchlist";
import { useChartStore } from "@/stores/useChartStore";
import { useWatchlistStore } from "@/stores/useWatchlistStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { DrawingTool, Quote, Watchlist as WatchlistModel } from "@/types/trading";

export interface ShortcutEntry {
  keys: string[];
  label: string;
  hint?: string;
}

export interface ShortcutGroup {
  title: string;
  items: ShortcutEntry[];
}

export const DRAWING_TOOL_SHORTCUTS: Readonly<Record<string, string>> = {
  trendline: "Alt+T",
  hline: "Alt+H",
  vline: "Alt+V",
  hray: "Alt+J",
  ray: "Alt+E",
  crossline: "Alt+Shift+C",
  fibretracement: "Alt+F",
  box: "Alt+B",
  parallelchannel: "Alt+N",
  text: "Alt+Shift+T",
};

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: "Watchlist & Schnellzugriff",
    items: [
      { keys: ["Leertaste"], label: "Nächstes Symbol in der Watchlist" },
      { keys: ["Shift", "Leertaste"], label: "Vorheriges Symbol in der Watchlist" },
      { keys: ["A–Z tippen"], label: "Direkte Symbolsuche starten" },
      { keys: ["0–9 tippen"], label: "Timeframe direkt eingeben (z. B. 60, 1h, 1D)" },
      { keys: ["Ctrl/⌘", "K"], label: "Command Palette öffnen" },
      { keys: ["?"], label: "Tastenkürzel-Übersicht öffnen" },
    ],
  },
  {
    title: "Zeichenwerkzeuge",
    items: [
      { keys: ["Alt", "T"], label: "Trendlinie" },
      { keys: ["Alt", "F"], label: "Fibonacci Retracement" },
      { keys: ["Alt", "H"], label: "Horizontale Linie" },
      { keys: ["Alt", "V"], label: "Vertikale Linie" },
      { keys: ["Alt", "J"], label: "Horizontaler Strahl (Horizontal Ray)" },
      { keys: ["Alt", "E"], label: "Strahl (Trend Ray)" },
      { keys: ["Alt", "B"], label: "Rechteck / Box (Zone)" },
      { keys: ["Alt", "N"], label: "Parallel Channel" },
      { keys: ["Alt", "Shift", "C"], label: "Kreuzlinie (Crossline)" },
      { keys: ["Alt", "Shift", "T"], label: "Text-Notiz im Chart" },
      { keys: ["Alt", "Shift", "M"], label: "Messwerkzeug (Lineal) umschalten" },
      { keys: ["Esc"], label: "Zurück zum Cursor / Zeichnen abbrechen" },
    ],
  },
  {
    title: "Chart, Skala & Tools",
    items: [
      { keys: ["Alt", "R"], label: "Chart-Ansicht & Preisskala zurücksetzen" },
      { keys: ["Alt", "A"], label: "Preis-Alert erstellen" },
      { keys: ["Alt", "I"], label: "Indikatoren öffnen" },
      { keys: ["Alt", "C"], label: "Symbol vergleichen (Compare)" },
      { keys: ["Alt", "G"], label: "Gehe zu Datum (Go to Date)" },
      { keys: ["Alt", "L"], label: "Logarithmische Skala (Log ↔ Linear)" },
      { keys: ["Alt", "Shift", "P"], label: "Prozent-Skala umschalten (%)" },
      { keys: ["Alt", "Shift", "I"], label: "Preisskala invertieren" },
      { keys: ["Alt", "S"], label: "Chart-Snapshot (PNG) aufnehmen" },
      { keys: ["Alt", "Shift", "F"], label: "Focus Mode (Clean Chart)" },
      { keys: ["Alt", "X"], label: "AI Chartanalyse umschalten" },
      { keys: ["Alt", "P"], label: "Pattern Recognition umschalten" },
      { keys: ["Alt", "W"], label: "Options Walls umschalten" },
    ],
  },
  {
    title: "Zeichnungen bearbeiten & Maus-Tricks",
    items: [
      { keys: ["Strg/⌘", "Drag"], label: "Zeichnung per Drag & Drop klonen" },
      { keys: ["Strg/⌘", "D"], label: "Ausgewählte Zeichnung duplizieren" },
      { keys: ["Strg/⌘", "Z / Y"], label: "Rückgängig / Wiederholen" },
      { keys: ["Alt", "M"], label: "Magnet-Modus wechseln (Aus → Schwach → Stark)" },
      { keys: ["Alt", "Shift", "H"], label: "Alle Zeichnungen ein-/ausblenden" },
      { keys: ["Alt", "Shift", "L"], label: "Alle Zeichnungen sperren / entsperren" },
      { keys: ["Shift", "Drag"], label: "Schnell messen (Preis, %, Kerzen)", hint: "Auf freiem Chart" },
      { keys: ["Shift", "Ziehen"], label: "45°-Winkel beim Zeichnen sperren", hint: "Bei Linien-Tools" },
      { keys: ["Strg/⌘", "Ziehen"], label: "Temporärer OHLC-Magnet", hint: "Beim Ziehen von Griffpunkten" },
      { keys: ["Entf / Backspace"], label: "Ausgewählte Zeichnung löschen" },
    ],
  },
];

const EDITABLE_SELECTOR = 'input,textarea,select,[contenteditable],[role="textbox"]';
const BLOCKING_SPACE_SELECTOR =
  'button:not(.watchlist-asset),a,[role="button"],[role="menuitem"],[role="option"],[role="tab"],[role="checkbox"],[role="switch"]';
const BLOCKING_OVERLAY_SELECTOR = '[role="dialog"],[role="menu"],.tv-popover,.modal-backdrop';

export function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(EDITABLE_SELECTOR));
}

export function isBlockingSpaceTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(BLOCKING_SPACE_SELECTOR));
}

export function hasOpenBlockingOverlay(): boolean {
  return typeof document !== "undefined" && Boolean(document.querySelector(BLOCKING_OVERLAY_SELECTOR));
}

/**
 * Match an Alt+<letter> shortcut reliably across Windows (QWERTZ/QWERTY) and macOS
 * (where Option+letter produces special symbols like `†`, `ƒ`, `®` while keeping `event.code`).
 * Always excludes `Ctrl`/`Meta` so Windows `AltGr` (`ctrlKey && altKey`) is never hijacked.
 */
export function matchAltLetter(
  event: Pick<KeyboardEvent, "altKey" | "ctrlKey" | "metaKey" | "key" | "code">,
  letter: string,
): boolean {
  if (!event.altKey || event.ctrlKey || event.metaKey) return false;
  const lower = letter.toLowerCase();
  if (event.key.toLowerCase() === lower) return true;
  if (lower !== "y" && lower !== "z" && event.code === `Key${lower.toUpperCase()}`) return true;
  return false;
}

/** Ordered, section-free symbol list matching the active watchlist's current sort order. */
export function orderedWatchlistSymbols(
  lists: readonly WatchlistModel[],
  activeId: string,
  sort: SortSpec | null,
  quotes: Record<string, Quote>,
): string[] {
  const active = lists.find((list) => list.id === activeId) ?? lists[0];
  if (!active) return [];
  const sorted = sortEntries(active.symbols, quotes, sort, active.flags ?? {});
  return sorted.filter((entry) => !isSection(entry));
}

/** Step forward (`1`) or backward (`-1`) through a watchlist symbol sequence, wrapping cleanly. */
export function cycleWatchlistSymbol(
  symbols: readonly string[],
  currentSymbol: string,
  direction: 1 | -1,
): string | null {
  if (symbols.length === 0) return null;
  const index = symbols.indexOf(currentSymbol);
  if (index === -1) {
    return direction === 1 ? symbols[0] : symbols[symbols.length - 1];
  }
  const next = symbols[(index + direction + symbols.length) % symbols.length];
  return next === currentSymbol ? null : next;
}

function armDrawingTool(tool: DrawingTool) {
  useChartStore.getState().set({ drawing: tool });
}

function toggleInvertPriceScale() {
  const chart = getPrimaryChart();
  if (!chart) return;
  const owner = useWorkspaceStore.getState().activeId;
  const host = chartViewHost(owner);
  const current = host.read() ?? readChartView(chart.renderer.getConfig());
  if (current) {
    const nextInvert = !current.priceScale.invert;
    host.write({
      ...current,
      priceScale: { ...current.priceScale, invert: nextInvert },
    });
    useChartStore.getState().toast(
      nextInvert ? "Preisskala invertiert" : "Preisskala normal",
      nextInvert ? "Die Y-Achse wird gespiegelt dargestellt (Alt+Shift+I)." : "Normale Preisrichtung aktiv.",
      "info",
    );
    return;
  }
  const nextInvert = !Boolean(chart.renderer.get("invertScale"));
  chart.renderer.set("invertScale", nextInvert);
}

function toggleAllDrawingsField(field: "visible" | "locked") {
  const chart = getPrimaryChart();
  if (!chart) return;
  const drawings = chart.drawings.all();
  if (!drawings.length) return;
  if (field === "visible") {
    const allHidden = drawings.every((doc) => doc.visible === false);
    chart.drawings.updateMany(drawings.map((doc) => ({ id: doc.id, patch: { visible: allHidden } })));
    useChartStore.getState().toast(
      allHidden ? "Zeichnungen eingeblendet" : "Zeichnungen ausgeblendet",
      allHidden
        ? `${drawings.length} Zeichnungen sind wieder sichtbar (Alt+Shift+H).`
        : `${drawings.length} Zeichnungen temporär ausgeblendet (Alt+Shift+H).`,
      "info",
    );
  } else {
    const allLocked = drawings.every((doc) => doc.locked);
    chart.drawings.updateMany(drawings.map((doc) => ({ id: doc.id, patch: { locked: !allLocked } })));
    useChartStore.getState().toast(
      allLocked ? "Zeichnungen entsperrt" : "Zeichnungen gesperrt",
      allLocked
        ? "Zeichnungen können wieder verschoben werden (Alt+Shift+L)."
        : "Alle Zeichnungen gegen versehentliches Verschieben gesperrt (Alt+Shift+L).",
      "info",
    );
  }
}

function cycleMagnetMode() {
  const store = useChartStore.getState();
  const order = ["off", "weak", "strong"] as const;
  const idx = order.indexOf(store.drawingPreferences.snap);
  const next = order[(idx + 1) % order.length];
  store.set({ drawingPreferences: { ...store.drawingPreferences, snap: next } });
  const labels = { off: "Aus", weak: "Schwach", strong: "Stark" } as const;
  store.toast("Magnet-Modus", `OHLC-Magnet: ${labels[next]} (Alt+M)`, "info");
}

function toggleMeasureMode() {
  const chart = getPrimaryChart();
  if (!chart) return;
  const next = chart.drawings.getMode() === "measure" ? null : "measure";
  chart.drawings.setMode(next);
}

/**
 * Central keyboard dispatcher for TradingWorkspace.
 * Returns true if the event was handled.
 */
export function handleWorkspaceKeydown(e: KeyboardEvent): boolean {
  const store = useChartStore.getState();

  // Command Palette: Ctrl/Cmd + K
  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
    e.preventDefault();
    store.set({ commandPaletteOpen: !store.commandPaletteOpen });
    return true;
  }

  if (e.isComposing || isEditableTarget(e.target)) return false;

  // Keyboard shortcuts cheat sheet: `?`
  if (
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !e.defaultPrevented &&
    e.key === "?" &&
    !store.commandPaletteOpen &&
    !store.searchOpen &&
    !store.intervalOpen &&
    !hasOpenBlockingOverlay()
  ) {
    e.preventDefault();
    store.set({ shortcutsOpen: !store.shortcutsOpen });
    return true;
  }

  // Space / Shift+Space: cycle through active watchlist symbols (or toggle Replay play/pause when in Replay)
  if (
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !e.defaultPrevented &&
    (e.code === "Space" || e.key === " ") &&
    !store.commandPaletteOpen &&
    !store.searchOpen &&
    !store.intervalOpen &&
    !store.shortcutsOpen &&
    !hasOpenBlockingOverlay() &&
    !isBlockingSpaceTarget(e.target)
  ) {
    const workspace = useWorkspaceStore.getState();
    if (workspace.replay.active) {
      if (!e.shiftKey) {
        e.preventDefault();
        workspace.commandReplay(workspace.replay.playing ? "pause" : "play", {
          intervalMs: workspace.replay.intervalMs,
        });
        return true;
      }
      return false;
    }
    const wl = useWatchlistStore.getState();
    const symbols = orderedWatchlistSymbols(wl.lists, wl.activeId, wl.sort, store.quotes);
    const next = cycleWatchlistSymbol(symbols, store.symbol, e.shiftKey ? -1 : 1);
    if (next) {
      e.preventDefault();
      store.set({ symbol: next });
      return true;
    }
    return false;
  }

  // Type-to-search (letters -> symbol search, digits -> quick timeframe modal, `/` -> search)
  if (typeToSearch(e)) return true;

  if (e.key === "Escape") {
    if (store.drawing !== "cursor") {
      store.set({ drawing: "cursor" });
      return true;
    }
    return false;
  }

  // Global fallback for Ctrl/Cmd + D (duplicate selected drawing) & Ctrl/Cmd + Z / Y (undo/redo)
  // when focus is outside the Vela canvas container.
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.defaultPrevented && !hasOpenBlockingOverlay()) {
    const insideCanvas = e.target instanceof Element && Boolean(e.target.closest(".vela-container"));
    if (!insideCanvas) {
      const lower = e.key.toLowerCase();
      if (lower === "d" && !e.shiftKey && store.selectedDrawings.length > 0) {
        const chart = getPrimaryChart();
        if (chart) {
          e.preventDefault();
          chart.drawings.duplicate(store.selectedDrawings);
          return true;
        }
      } else if (lower === "z") {
        const chart = getPrimaryChart();
        if (chart && (e.shiftKey ? chart.drawings.canRedo() : chart.drawings.canUndo())) {
          e.preventDefault();
          store.set({ command: { id: Date.now(), kind: e.shiftKey ? "redo" : "undo" } });
          return true;
        }
      } else if (lower === "y" && !e.shiftKey) {
        const chart = getPrimaryChart();
        if (chart && chart.drawings.canRedo()) {
          e.preventDefault();
          store.set({ command: { id: Date.now(), kind: "redo" } });
          return true;
        }
      }
    }
  }

  // Alt + (Shift +) <key> TradingView-style shortcuts
  if (e.altKey && !e.ctrlKey && !e.metaKey) {
    if (e.shiftKey) {
      if (matchAltLetter(e, "f")) {
        e.preventDefault();
        useWorkspaceStore.getState().toggleFocusMode();
        return true;
      }
      if (matchAltLetter(e, "c")) {
        e.preventDefault();
        armDrawingTool("crossline");
        return true;
      }
      if (matchAltLetter(e, "t")) {
        e.preventDefault();
        armDrawingTool("text");
        return true;
      }
      if (matchAltLetter(e, "m")) {
        e.preventDefault();
        toggleMeasureMode();
        return true;
      }
      if (matchAltLetter(e, "h")) {
        e.preventDefault();
        toggleAllDrawingsField("visible");
        return true;
      }
      if (matchAltLetter(e, "l")) {
        e.preventDefault();
        toggleAllDrawingsField("locked");
        return true;
      }
      if (matchAltLetter(e, "i")) {
        e.preventDefault();
        toggleInvertPriceScale();
        return true;
      }
      if (matchAltLetter(e, "p")) {
        e.preventDefault();
        const nextMode = store.scaleMode === "percent" ? "price" : "percent";
        store.set({ scaleMode: nextMode });
        store.toast(
          nextMode === "percent" ? "Prozent-Skala aktiv" : "Preisskala normal",
          nextMode === "percent" ? "Relative Veränderung in % (Alt+Shift+P)." : "Absolute Preisdarstellung aktiv.",
          "info",
        );
        return true;
      }
      return false;
    }

    // Plain Alt + <letter>
    if (matchAltLetter(e, "a")) {
      e.preventDefault();
      store.set({ alertDraft: currentPriceAlertDraft() });
      return true;
    }
    if (matchAltLetter(e, "c")) {
      e.preventDefault();
      store.set({ compareOpen: true });
      return true;
    }
    if (matchAltLetter(e, "t")) {
      e.preventDefault();
      armDrawingTool("trendline");
      return true;
    }
    if (matchAltLetter(e, "f")) {
      e.preventDefault();
      armDrawingTool("fibretracement");
      return true;
    }
    if (matchAltLetter(e, "h")) {
      e.preventDefault();
      armDrawingTool("hline");
      return true;
    }
    if (matchAltLetter(e, "v")) {
      e.preventDefault();
      armDrawingTool("vline");
      return true;
    }
    if (matchAltLetter(e, "j")) {
      e.preventDefault();
      armDrawingTool("hray");
      return true;
    }
    if (matchAltLetter(e, "e")) {
      e.preventDefault();
      armDrawingTool("ray");
      return true;
    }
    if (matchAltLetter(e, "b")) {
      e.preventDefault();
      armDrawingTool("box");
      return true;
    }
    if (matchAltLetter(e, "n")) {
      e.preventDefault();
      armDrawingTool("parallelchannel");
      return true;
    }
    if (matchAltLetter(e, "r")) {
      e.preventDefault();
      store.set({ command: { id: Date.now(), kind: "recent" } });
      return true;
    }
    if (matchAltLetter(e, "l")) {
      e.preventDefault();
      const nextLog = !store.logarithmic;
      store.set({ logarithmic: nextLog });
      store.toast(
        nextLog ? "Log-Skala aktiv" : "Lineare Skala aktiv",
        nextLog ? "Logarithmische Y-Achse aktiviert (Alt+L)." : "Lineare Y-Achse aktiviert (Alt+L).",
        "info",
      );
      return true;
    }
    if (matchAltLetter(e, "s")) {
      e.preventDefault();
      store.set({ command: { id: Date.now(), kind: "snapshot" } });
      return true;
    }
    if (matchAltLetter(e, "m")) {
      e.preventDefault();
      cycleMagnetMode();
      return true;
    }
    if (matchAltLetter(e, "i")) {
      e.preventDefault();
      store.set({ indicatorsOpen: true });
      return true;
    }
    if (matchAltLetter(e, "w")) {
      e.preventDefault();
      store.set({ optionsWallsOn: !store.optionsWallsOn });
      return true;
    }
    if (matchAltLetter(e, "x")) {
      e.preventDefault();
      const next = !store.aiAnalysisOn;
      store.set({ aiAnalysisOn: next, ...(!next ? { aiAnalysisReport: null } : {}) });
      return true;
    }
    if (matchAltLetter(e, "p")) {
      e.preventDefault();
      store.set({ patternsOn: !store.patternsOn });
      return true;
    }
  }

  return false;
}
