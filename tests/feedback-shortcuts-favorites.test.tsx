// @vitest-environment jsdom
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntervalPicker } from "@/components/ChartTools";
import { KeyboardShortcutsModal } from "@/components/KeyboardShortcutsModal";
import { sortFavoriteIntervals } from "@/lib/chart/intervalFavorites";
import {
  cycleWatchlistSymbol,
  handleWorkspaceKeydown,
  matchAltLetter,
  orderedWatchlistSymbols,
} from "@/lib/chart/workspaceShortcuts";
import { useChartStore } from "@/stores/useChartStore";
import { useWatchlistStore } from "@/stores/useWatchlistStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { Quote } from "@/types/trading";

const initialChart = useChartStore.getInitialState();
const initialWatchlist = useWatchlistStore.getInitialState();
const initialWorkspace = useWorkspaceStore.getInitialState();

beforeEach(() => {
  useChartStore.setState(initialChart, true);
  useWatchlistStore.setState(initialWatchlist, true);
  useWorkspaceStore.setState(initialWorkspace, true);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

function makeQuote(symbol: string, changePercent: number): Quote {
  return {
    symbol,
    price: 100,
    previous: 100,
    change: changePercent,
    changePercent,
    high: 105,
    low: 95,
    volume: 1000,
    history: [100],
    time: 1,
    simulated: false,
  };
}

describe("sorted favorite timeframes", () => {
  it("keeps 12h before 1D and sorts time intervals ascending before tick intervals", () => {
    expect(sortFavoriteIntervals(["1m", "5m", "15m", "1h", "4h", "1D", "12h"])).toEqual([
      "1m",
      "5m",
      "15m",
      "1h",
      "4h",
      "12h",
      "1D",
    ]);
    expect(sortFavoriteIntervals(["1W", "500T", "30s", "12h", "100T", "1D", "7m", "1M"])).toEqual([
      "30s",
      "7m",
      "12h",
      "1D",
      "1W",
      "1M",
      "100T",
      "500T",
    ]);
  });

  it("renders existing unsorted favorites sorted and inserts newly starred 12h before 1D", () => {
    useChartStore.setState({ favoriteIntervals: ["1D", "4h", "15m", "1h"] });
    const { container } = render(<IntervalPicker />);
    fireEvent.click(screen.getByRole("button", { name: /Chart interval/ }));

    const buttonsBefore = [...container.querySelectorAll(".interval-grid button")].map((b) => b.textContent);
    expect(buttonsBefore).toEqual(["15m", "1h", "4h", "1D"]);

    fireEvent.change(screen.getByLabelText("Custom interval"), { target: { value: "12h" } });
    fireEvent.click(screen.getByLabelText("Favorite 12h"));

    expect(useChartStore.getState().favoriteIntervals).toEqual(["15m", "1h", "4h", "12h", "1D"]);
    const buttonsAfter = [...container.querySelectorAll(".interval-grid button")].map((b) => b.textContent);
    expect(buttonsAfter).toEqual(["15m", "1h", "4h", "12h", "1D"]);
  });
});

describe("Space / Shift+Space watchlist cycling", () => {
  it("cycles forward and backward, skipping section headers and wrapping around", () => {
    const lists = [
      {
        id: "wl-1",
        name: "Main",
        symbols: ["###Crypto", "BTCUSDT", "ETHUSDT", "###Stocks", "YF:NVDA"],
      },
    ];
    const symbols = orderedWatchlistSymbols(lists, "wl-1", null, {});
    expect(symbols).toEqual(["BTCUSDT", "ETHUSDT", "YF:NVDA"]);
    expect(cycleWatchlistSymbol(symbols, "BTCUSDT", 1)).toBe("ETHUSDT");
    expect(cycleWatchlistSymbol(symbols, "YF:NVDA", 1)).toBe("BTCUSDT");
    expect(cycleWatchlistSymbol(symbols, "BTCUSDT", -1)).toBe("YF:NVDA");
    expect(cycleWatchlistSymbol(symbols, "UNKNOWN", 1)).toBe("BTCUSDT");
    expect(cycleWatchlistSymbol(symbols, "UNKNOWN", -1)).toBe("YF:NVDA");
  });

  it("follows active watchlist sort order and handles Space / Shift+Space keydown events", () => {
    useWatchlistStore.setState({
      lists: [{ id: "wl-1", name: "Main", symbols: ["###Top", "BTCUSDT", "ETHUSDT", "SOLUSDT"] }],
      activeId: "wl-1",
      sort: { column: "changePercent", direction: "desc" },
    });
    useChartStore.setState({
      symbol: "SOLUSDT",
      quotes: {
        BTCUSDT: makeQuote("BTCUSDT", 1.2),
        ETHUSDT: makeQuote("ETHUSDT", -2.5),
        SOLUSDT: makeQuote("SOLUSDT", 8.4),
      },
    });

    const onKey = (e: KeyboardEvent) => {
      handleWorkspaceKeydown(e);
    };
    window.addEventListener("keydown", onKey);
    try {
      // Sorted desc by changePercent: SOLUSDT (8.4), BTCUSDT (1.2), ETHUSDT (-2.5)
      fireEvent.keyDown(document.body, { key: " ", code: "Space" });
      expect(useChartStore.getState().symbol).toBe("BTCUSDT");

      // Also works when a watchlist row button currently has focus
      const rowButton = document.createElement("button");
      rowButton.className = "watchlist-asset";
      document.body.appendChild(rowButton);
      fireEvent.keyDown(rowButton, { key: " ", code: "Space" });
      expect(useChartStore.getState().symbol).toBe("ETHUSDT");

      // Shift+Space steps backward
      fireEvent.keyDown(document.body, { key: " ", code: "Space", shiftKey: true });
      expect(useChartStore.getState().symbol).toBe("BTCUSDT");

      // Must NOT hijack Space inside an input or non-watchlist button
      const input = document.createElement("input");
      document.body.appendChild(input);
      fireEvent.keyDown(input, { key: " ", code: "Space" });
      expect(useChartStore.getState().symbol).toBe("BTCUSDT");

      const regularBtn = document.createElement("button");
      document.body.appendChild(regularBtn);
      fireEvent.keyDown(regularBtn, { key: " ", code: "Space" });
      expect(useChartStore.getState().symbol).toBe("BTCUSDT");
    } finally {
      window.removeEventListener("keydown", onKey);
    }
  });

  it("toggles Bar Replay play/pause instead of changing symbols when Replay is active", () => {
    useWatchlistStore.setState({
      lists: [{ id: "wl-1", name: "Main", symbols: ["BTCUSDT", "ETHUSDT"] }],
      activeId: "wl-1",
    });
    useChartStore.setState({ symbol: "BTCUSDT" });
    useWorkspaceStore.setState({
      replay: { active: true, playing: false, cursorTime: 1000, remaining: 50, intervalMs: 500, first: 0, last: 2000 },
      replayCommand: null,
    });

    const onKey = (e: KeyboardEvent) => {
      handleWorkspaceKeydown(e);
    };
    window.addEventListener("keydown", onKey);
    try {
      fireEvent.keyDown(document.body, { key: " ", code: "Space" });
      expect(useChartStore.getState().symbol).toBe("BTCUSDT");
      expect(useWorkspaceStore.getState().replayCommand?.action).toBe("play");
    } finally {
      window.removeEventListener("keydown", onKey);
    }
  });
});

describe("TradingView-style Alt+ shortcuts & cross-OS keyboard support", () => {
  it("matches macOS Option special characters via event.code and ignores Windows AltGr", () => {
    expect(matchAltLetter({ altKey: true, ctrlKey: false, metaKey: false, key: "ƒ", code: "KeyF" }, "f")).toBe(true);
    expect(matchAltLetter({ altKey: true, ctrlKey: false, metaKey: false, key: "®", code: "KeyR" }, "r")).toBe(true);
    // Windows AltGr sends ctrlKey=true + altKey=true -> MUST NOT trigger Alt shortcuts
    expect(matchAltLetter({ altKey: true, ctrlKey: true, metaKey: false, key: "€", code: "KeyE" }, "e")).toBe(false);
  });

  it("triggers drawing tools, chart reset, alert, scale toggles, focus mode and shortcuts sheet", () => {
    const onKey = (e: KeyboardEvent) => {
      handleWorkspaceKeydown(e);
    };
    window.addEventListener("keydown", onKey);
    try {
      fireEvent.keyDown(document.body, { altKey: true, key: "t", code: "KeyT" });
      expect(useChartStore.getState().drawing).toBe("trendline");

      fireEvent.keyDown(document.body, { altKey: true, key: "ƒ", code: "KeyF" });
      expect(useChartStore.getState().drawing).toBe("fibretracement");

      fireEvent.keyDown(document.body, { altKey: true, key: "h", code: "KeyH" });
      expect(useChartStore.getState().drawing).toBe("hline");

      fireEvent.keyDown(document.body, { altKey: true, key: "v", code: "KeyV" });
      expect(useChartStore.getState().drawing).toBe("vline");

      fireEvent.keyDown(document.body, { altKey: true, key: "j", code: "KeyJ" });
      expect(useChartStore.getState().drawing).toBe("hray");

      fireEvent.keyDown(document.body, { altKey: true, key: "b", code: "KeyB" });
      expect(useChartStore.getState().drawing).toBe("box");

      fireEvent.keyDown(document.body, { altKey: true, key: "n", code: "KeyN" });
      expect(useChartStore.getState().drawing).toBe("parallelchannel");

      fireEvent.keyDown(document.body, { altKey: true, shiftKey: true, key: "C", code: "KeyC" });
      expect(useChartStore.getState().drawing).toBe("crossline");

      fireEvent.keyDown(document.body, { altKey: true, key: "a", code: "KeyA" });
      expect(useChartStore.getState().alertDraft).not.toBeNull();

      fireEvent.keyDown(document.body, { altKey: true, key: "r", code: "KeyR" });
      expect(useChartStore.getState().command?.kind).toBe("recent");

      fireEvent.keyDown(document.body, { altKey: true, key: "l", code: "KeyL" });
      expect(useChartStore.getState().logarithmic).toBe(true);

      fireEvent.keyDown(document.body, { altKey: true, shiftKey: true, key: "P", code: "KeyP" });
      expect(useChartStore.getState().scaleMode).toBe("percent");

      fireEvent.keyDown(document.body, { altKey: true, key: "m", code: "KeyM" });
      expect(useChartStore.getState().drawingPreferences.snap).toBe("weak");
      fireEvent.keyDown(document.body, { altKey: true, key: "m", code: "KeyM" });
      expect(useChartStore.getState().drawingPreferences.snap).toBe("strong");

      fireEvent.keyDown(document.body, { altKey: true, key: "s", code: "KeyS" });
      expect(useChartStore.getState().command?.kind).toBe("snapshot");

      fireEvent.keyDown(document.body, { altKey: true, shiftKey: true, key: "F", code: "KeyF" });
      expect(useWorkspaceStore.getState().focusMode).toBe(true);

      fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
      expect(useChartStore.getState().shortcutsOpen).toBe(true);
    } finally {
      window.removeEventListener("keydown", onKey);
    }

    render(<KeyboardShortcutsModal />);
    expect(screen.getByText("Tastenkürzel & Power-Tricks")).toBeTruthy();
    expect(screen.getByText("Fibonacci Retracement")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hilfe & Funktionen" }));
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "reset defaults" } });
    expect(screen.getByText(/Chart zurücksetzen mit Reset defaults/).closest("details")?.open).toBe(true);
    fireEvent.change(search, { target: { value: "xyzunknown" } });
    expect(screen.getByRole("status").textContent).toContain("Kein Treffer");
    fireEvent.click(screen.getByRole("button", { name: "Tastenkürzel & Tricks" }));
    expect(screen.getByText("Zeichnung per Drag & Drop klonen")).toBeTruthy();
  });
});

describe("Vela Ctrl/Cmd+Drag drawing clone patch", () => {
  it("adapts all five pinned Vela bundles to allow Ctrl/Cmd+Drag cloning on unselected unlocked drawings", () => {
    const require = createRequire(import.meta.url);
    const dist = path.dirname(require.resolve("@luxalgo/vela"));
    const bundles = readdirSync(dist)
      .filter((file) => /\.(js|cjs)$/.test(file) && !file.endsWith(".min.js"))
      .filter((file) =>
        readFileSync(path.join(dist, file), "utf8").includes(
          "// src/renderers/native/drawings/DrawingInteraction.ts",
        ),
      );

    expect(bundles).toHaveLength(5);
    for (const file of bundles) {
      const src = readFileSync(path.join(dist, file), "utf8");
      expect(src, `${file} missing clone marker`).toContain("/* Affentrader drawing clone v1 */");
      expect(src, `${file} should pass Ctrl/Cmd mod to drawingsClaim`).toContain(
        "this.deps.drawingsClaim?.(x, y, e.ctrlKey || e.metaKey)",
      );
      expect(src, `${file} should allow mod claim for Ctrl+Drag clone`).toContain("if (mod) return true;");
      expect(src, `${file} should force body drag when mod is held`).toContain(
        "const handle = mod ? -1 : hit.hitHandle(x, y, proj, AF_HANDLE_TOLERANCE());",
      );
    }
  });
});
