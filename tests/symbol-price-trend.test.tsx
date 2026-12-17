// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SymbolPriceTrend } from "@/components/SymbolPriceTrend";
import { marketService } from "@/lib/market/service";
import { useChartStore } from "@/stores/useChartStore";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("updates the rolling chart on its first interval even if the initial request started late", async () => {
  vi.useFakeTimers();
  const timeout = globalThis.setTimeout;
  vi.spyOn(window, "setTimeout").mockImplementation((callback, delay, ...args) => timeout(callback, delay === 0 ? 5 : delay, ...args));
  const fetchBars = vi.spyOn(marketService, "fetchBars").mockResolvedValue([]);
  render(<SymbolPriceTrend symbol="BTCUSDT" />);

  await act(async () => vi.advanceTimersByTimeAsync(5));
  expect(fetchBars).toHaveBeenCalledOnce();
  await act(async () => vi.advanceTimersByTimeAsync(60_000 - 5));
  expect(fetchBars).toHaveBeenCalledTimes(2);
  expect(fetchBars).toHaveBeenLastCalledWith("BTCUSDT", "15m", 98, expect.any(Number));
});

it("refreshes the Yahoo trend immediately when dividend adjustment changes", async () => {
  vi.useFakeTimers();
  const fetchBars = vi.spyOn(marketService, "fetchBars").mockResolvedValue([]);
  const { adjustDividends } = useChartStore.getState();
  const view = render(<SymbolPriceTrend symbol="YF:AAPL" />);
  try {
    await act(async () => vi.advanceTimersByTimeAsync(1));
    act(() => useChartStore.setState({ adjustDividends: !adjustDividends }));
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(fetchBars).toHaveBeenCalledTimes(2);
  } finally {
    view.unmount();
    useChartStore.setState({ adjustDividends });
  }
});

it("marks retained history after a failed refresh and recovers immediately on reconnect", async () => {
  vi.useFakeTimers();
  const now = Date.now();
  const bars = [30, 15].map(minutes => ({
    time: now - minutes * 60_000, close: 101, high: 102, low: 100, open: 100, volume: 1,
  }));
  const fetchBars = vi.spyOn(marketService, "fetchBars")
    .mockResolvedValueOnce(bars).mockRejectedValueOnce(new Error("offline")).mockResolvedValue(bars);
  const view = render(<SymbolPriceTrend symbol="BTCUSDT" />);
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(view.queryByRole("img")).toBeTruthy();
  expect(view.container.querySelector("figcaption [role=status]")?.textContent).toBe("Update failed");
  await act(async () => { window.dispatchEvent(new Event("online")); });
  expect(fetchBars).toHaveBeenCalledTimes(3);
  expect(view.queryByRole("status")).toBeNull();
  view.unmount();
  window.dispatchEvent(new Event("online"));
  expect(fetchBars).toHaveBeenCalledTimes(3);
});

it("recovers from initial offline failure without waiting a full minute", async () => {
  vi.useFakeTimers();
  const fetchBars = vi.spyOn(marketService, "fetchBars")
    .mockRejectedValueOnce(new Error("offline")).mockResolvedValue([]);
  const view = render(<SymbolPriceTrend symbol="ETHUSDT" />);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(view.getByRole("status").textContent).toBe("Price history unavailable");
  await act(async () => { window.dispatchEvent(new Event("online")); });
  expect(fetchBars).toHaveBeenCalledTimes(2);
  expect(view.getByRole("status").textContent).toBe("No prices in the last 24h");
});

it("keeps the 24h cutoff while offline and retries only when the page returns", async () => {
  vi.useFakeTimers();
  const old = Date.now() - 86_400_000 - 900_000;
  const fetchBars = vi.spyOn(marketService, "fetchBars")
    .mockResolvedValueOnce([{ time: old, close: 10, high: 10, low: 10, open: 10, volume: 1 }])
    .mockRejectedValueOnce(new Error("offline")).mockResolvedValue([]);
  const view = render(<SymbolPriceTrend symbol="BTCUSDT" />);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(view.queryByRole("img")).toBeTruthy();
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(view.queryByRole("img")).toBeNull();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  await act(async () => { window.dispatchEvent(new Event("online")); });
  expect(fetchBars).toHaveBeenCalledTimes(2);
  hidden.mockReturnValue(false);
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("online"));
  });
  expect(fetchBars).toHaveBeenCalledTimes(3);
  expect(view.getByRole("status").textContent).toBe("No prices in the last 24h");
});

const sample = (time: number, close = 100) => ({ time, close, high: close, low: close, open: close, volume: 1 });

it("drops expired points immediately on returning to the tab, before the next response", async () => {
  vi.useFakeTimers();
  const now = Date.now();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const fetchBars = vi.spyOn(marketService, "fetchBars")
    .mockResolvedValueOnce([sample(now - 900_000)])
    .mockReturnValueOnce(new Promise(() => {}));
  const view = render(<SymbolPriceTrend symbol="BTCUSDT" />);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(view.queryByRole("img")).toBeTruthy();
  hidden.mockReturnValue(true);
  vi.setSystemTime(now + 86_400_001);
  hidden.mockReturnValue(false);
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(fetchBars).toHaveBeenCalledTimes(2);
  expect(view.queryByRole("img")).toBeNull();
  expect(view.getByRole("status").textContent).toContain("Loading");
});

it.each(["resolve", "reject"])("recovers from a stuck request and ignores its late %s", async outcome => {
  vi.useFakeTimers();
  const now = Date.now();
  let finish!: () => void;
  const fetchBars = vi.spyOn(marketService, "fetchBars")
    .mockReturnValueOnce(new Promise((resolve, reject) => {
      finish = () => outcome === "resolve" ? resolve([]) : reject(new Error("stale request"));
    }))
    .mockResolvedValue([sample(now - 900_000), sample(now, 105)]);
  const view = render(<SymbolPriceTrend symbol="BTCUSDT" />);
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(fetchBars).toHaveBeenCalledTimes(2);
  expect(view.queryByRole("img")).toBeTruthy();
  await act(async () => { finish(); });
  expect(view.queryByRole("img")).toBeTruthy();
  expect(view.queryByRole("status")).toBeNull();
  await act(async () => { window.dispatchEvent(new Event("online")); });
  expect(fetchBars).toHaveBeenCalledTimes(2);
});

it("does not restore an old curve when switching back before the intermediate symbol loads", async () => {
  vi.useFakeTimers();
  const now = Date.now();
  let finish!: () => void;
  vi.spyOn(marketService, "fetchBars")
    .mockResolvedValueOnce([sample(now - 900_000)])
    .mockReturnValueOnce(new Promise(resolve => { finish = () => resolve([sample(now - 900_000, 200)]); }))
    .mockResolvedValueOnce([]);
  const view = render(<SymbolPriceTrend symbol="BTCUSDT" />);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(view.queryByRole("img")).toBeTruthy();
  view.rerender(<SymbolPriceTrend symbol="ETHUSDT" />);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  view.rerender(<SymbolPriceTrend symbol="BTCUSDT" />);
  expect(view.queryByRole("img")).toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(1));
  await act(async () => { finish(); });
  expect(view.getByRole("status").textContent).toBe("No prices in the last 24h");
});

it("reads actual 15-minute closes with the keyboard in the selected chart time zone", async () => {
  vi.useFakeTimers();
  const now = Date.UTC(2026, 5, 10, 10);
  vi.setSystemTime(now);
  const previous = useChartStore.getState().timezone;
  useChartStore.setState({ timezone: "Europe/Berlin" });
  const bars = [45, 30, 15].map((minutes, index) => ({
    time: now - minutes * 60_000, close: 101 + index, high: 105, low: 100, open: 100, volume: 1,
  }));
  vi.spyOn(marketService, "fetchBars").mockResolvedValue(bars);
  const view = render(<SymbolPriceTrend symbol="BTCUSDT" />);
  try {
    await act(async () => vi.advanceTimersByTimeAsync(1));
    const plot = view.getByRole("slider", { name: "Explore last 24 hours" });
    const readout = () => view.container.querySelector(".trend-readout")?.textContent;
    expect(readout()).toBeUndefined();
    fireEvent.keyDown(plot, { key: "ArrowLeft" });
    expect(readout()).toContain("11:45");
    expect(readout()).toContain("102");
    expect(plot.getAttribute("aria-valuetext")).toContain("Europe/Berlin");
    fireEvent.keyDown(plot, { key: "Home" });
    expect(readout()).toContain("101");
    fireEvent.keyDown(plot, { key: "End" });
    expect(readout()).toContain("103");
    fireEvent.keyDown(plot, { key: "Escape" });
    expect(readout()).toBeUndefined();
    expect(view.getByText("24h ago")).toBeTruthy();
  } finally {
    view.unmount();
    useChartStore.setState({ timezone: previous });
  }
});

it("tracks real prices by time on touch and clears the marker in gaps and on symbol changes", async () => {
  vi.useFakeTimers();
  const now = Date.UTC(2026, 5, 10, 10);
  vi.setSystemTime(now);
  const bars = [735, 720, 15].map((minutes, index) => ({
    time: now - minutes * 60_000, close: 101 + index, high: 105, low: 100, open: 100, volume: 1,
  }));
  vi.spyOn(marketService, "fetchBars").mockResolvedValue(bars);
  const view = render(<SymbolPriceTrend symbol="BTCUSDT" />);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  const plot = view.getByRole("slider");
  vi.spyOn(plot, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 0, 300, 88));
  const readout = () => view.container.querySelector(".trend-readout")?.textContent;
  fireEvent.pointerDown(plot, { clientX: 160, pointerType: "touch" });
  expect(readout()).toContain("101");
  fireEvent.pointerMove(plot, { clientX: 236, pointerType: "touch" });
  expect(readout()).toBeUndefined();
  fireEvent.pointerMove(plot, { clientX: 307, pointerType: "touch" });
  expect(readout()).toContain("103");
  fireEvent.pointerCancel(plot);
  expect(readout()).toBeUndefined();
  fireEvent.pointerDown(plot, { clientX: 160, pointerType: "touch" });
  view.rerender(<SymbolPriceTrend symbol="ETHUSDT" />);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(readout()).toBeUndefined();
});
