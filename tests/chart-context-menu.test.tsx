// @vitest-environment jsdom
import { useRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { CrosshairEvent, Vela } from "@luxalgo/vela";
import { ChartContextMenu } from "@/components/ChartContextMenu";
import { useChartStore } from "@/stores/useChartStore";
import { useWatchlistStore } from "@/stores/useWatchlistStore";

afterEach(() => {
  cleanup();
  useChartStore.setState({ alertDraft: null });
});

it("keeps the right-clicked price while the crosshair moves and omits prices on study panes", () => {
  let crosshair: (event: CrosshairEvent) => void = () => {};
  const chart = {
    market: { symbol: "BTCUSDT", timeframe: "15m" },
    renderer: { onCrosshairMove: (listener: typeof crosshair) => { crosshair = listener; return () => {}; } },
    drawings: { supported: true },
  } as unknown as Vela;
  function Fixture() {
    const host = useRef<HTMLDivElement>(null);
    return <><div ref={host} tabIndex={0} aria-label="Plot" /><ChartContextMenu host={host} chart={chart} symbol="BTCUSDT" timeframe="15m" active /></>;
  }
  render(<Fixture />);
  const host = screen.getByLabelText("Plot");
  const point: CrosshairEvent = { price: 42, time: 1_000, paneKind: "price", paneId: "price", values: new Map(), ohlc: null };
  crosshair(point);
  fireEvent.contextMenu(host, { clientX: 20, clientY: 20 });
  crosshair({ ...point, price: 51 });
  fireEvent.click(screen.getByRole("menuitem", { name: /Add alert at 42/ }));
  expect(useChartStore.getState().alertDraft).toMatchObject({ symbol: "BTCUSDT", timeframe: "15m", price: 42 });
  expect(document.activeElement).toBe(host);

  crosshair({ ...point, paneKind: "study" });
  fireEvent.contextMenu(host, { clientX: 20, clientY: 20 });
  expect(screen.queryByRole("menuitem", { name: /Add alert/ })).toBeNull();
  const reset = screen.getByRole("menuitem", { name: "Reset chart view" });
  expect(document.activeElement).toBe(reset);
  fireEvent.keyDown(reset, { key: "End" });
  expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Chart settings" }));
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();
});

function renderPlot(price: number, symbol = "BTCUSDT") {
  const chart = {
    market: { symbol, timeframe: "15m" },
    renderer: { onCrosshairMove: (listener: (event: CrosshairEvent) => void) => {
      listener({ price, time: 1000, paneKind: "price", paneId: "price", values: new Map(), ohlc: null });
      return () => {};
    } },
    drawings: { supported: true },
  } as unknown as Vela;
  function Fixture() {
    const host = useRef<HTMLDivElement>(null);
    return <><div ref={host} tabIndex={0} aria-label="Plot"><textarea aria-label="Note" /><button>Tool</button></div>
      <ChartContextMenu host={host} chart={chart} symbol={symbol} timeframe="15m" active /></>;
  }
  render(<Fixture />);
  return screen.getByLabelText("Plot");
}

it.each([[1234.56789, "1,234.56789"], [0.00000000123, "0.00000000123"]] as const)(
  "shows the actual alert threshold for %s", (price, label) => {
    const plot = renderPlot(price);
    fireEvent.contextMenu(plot);
    expect(screen.getByRole("menuitem", { name: /Copy price/ }).textContent).toContain(label);
    fireEvent.click(screen.getByRole("menuitem", { name: "Add alert at " + label }));
    expect(useChartStore.getState().alertDraft?.price).toBe(price);
  },
);

it("leaves native menus available on embedded editors and controls", () => {
  renderPlot(42);
  const note = screen.getByLabelText("Note");
  expect(fireEvent.contextMenu(note)).toBe(true);
  expect(fireEvent.keyDown(note, { key: "F10", shiftKey: true })).toBe(true);
  expect(fireEvent.keyDown(screen.getByText("Tool"), { key: "ContextMenu" })).toBe(true);
  expect(screen.queryByRole("menu")).toBeNull();
});

it("copies tiny prices in decimal form without rounding them to zero", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  const plot = renderPlot(1.23e-9);
  const toast = vi.spyOn(useChartStore.getState(), "toast").mockImplementation(() => {});
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  try {
    fireEvent.contextMenu(plot);
    fireEvent.click(screen.getByRole("menuitem", { name: /Copy price/ }));
    expect(writeText).toHaveBeenCalledWith("0.00000000123");
    await Promise.resolve();
    expect(toast).toHaveBeenCalledWith("Price copied", "0.00000000123", "success");
  } finally {
    vi.unstubAllGlobals();
    toast.mockRestore();
  }
});

it("dismisses the old price on chart zoom without blocking menu scrolling or zoom", () => {
  const plot = renderPlot(42);
  fireEvent.contextMenu(plot);
  const copy = screen.getByRole("menuitem", { name: /Copy price/ });
  fireEvent.wheel(copy, { deltaY: 50 });
  expect(screen.getByRole("menu").contains(copy)).toBe(true);

  const zoom = vi.fn((event: Event) => event.stopPropagation());
  plot.addEventListener("wheel", zoom);
  expect(fireEvent.wheel(plot, { deltaY: -80, cancelable: true })).toBe(true);
  expect(zoom).toHaveBeenCalledOnce();
  expect(screen.queryByRole("menu")).toBeNull();
});

it.each(["GOOGLBUSDT", "YF:GOOGL", "HL:xyz:GOOGL", "BYBIT:LINEAR:GOOGLUSDT"])(
  "adds the exact chart instrument %s to the selected watchlist once", symbol => {
    const before = useWatchlistStore.getState();
    const toast = vi.spyOn(useChartStore.getState(), "toast").mockImplementation(() => {});
    try {
      useWatchlistStore.setState({ lists: [
        { id: "first", name: "First", symbols: ["BTCUSDT"] },
        { id: "second", name: "Second", symbols: ["ETHUSDT"] },
      ], activeId: "second" });
      const plot = renderPlot(123, symbol);
      fireEvent.contextMenu(plot);
      const add = screen.getByRole("menuitem", { name: /Add to watchlist.*Second/ });
      fireEvent.click(add);
      expect(useWatchlistStore.getState().lists.map(list => list.symbols)).toEqual([["BTCUSDT"], ["ETHUSDT", symbol]]);
      expect(screen.queryByRole("menu")).toBeNull();
      expect(document.activeElement).toBe(plot);
      expect(toast).toHaveBeenCalledOnce();
      fireEvent.contextMenu(plot);
      expect(screen.queryByRole("menuitem", { name: /Add to watchlist/ })).toBeNull();
    } finally {
      toast.mockRestore();
      useWatchlistStore.setState(before, true);
    }
  },
);

it("does not offer an addition when the active watchlist has no capacity", () => {
  const before = useWatchlistStore.getState();
  try {
    useWatchlistStore.setState({ lists: [{ id: "all", name: "All", symbols: Array.from({ length: 1000 }, (_, i) => "COIN" + i) }], activeId: "all" });
    const plot = renderPlot(123, "GOOGLBUSDT");
    fireEvent.keyDown(plot, { key: "F10", shiftKey: true });
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Add to watchlist/ })).toBeNull();
  } finally {
    useWatchlistStore.setState(before, true);
  }
});
