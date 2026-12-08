// @vitest-environment jsdom
import { useRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { CrosshairEvent, Vela } from "@luxalgo/vela";
import { ChartContextMenu } from "@/components/ChartContextMenu";
import { useChartStore } from "@/stores/useChartStore";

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
