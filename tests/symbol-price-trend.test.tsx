// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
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
