// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { IntervalPicker } from "@/components/ChartTools";
import { useChartStore } from "@/stores/useChartStore";
import { createWorkspaceBackup } from "@/lib/workspaceBackup";
import { parseWorkspace } from "@/lib/workspace";

afterEach(() => {
  cleanup();
  useChartStore.setState(useChartStore.getInitialState(), true);
});

function openPicker() {
  render(<IntervalPicker />);
  fireEvent.click(screen.getByRole("button", { name: /Chart interval/ }));
}

it("favorites a custom interval without changing the chart and removes it after a workspace round trip", () => {
  const initial = useChartStore.getState().timeframe;
  openPicker();
  fireEvent.change(screen.getByLabelText("Custom interval"), { target: { value: "7min" } });
  fireEvent.click(screen.getByLabelText("Favorite 7m"));
  expect(useChartStore.getState().timeframe).toBe(initial);
  const saved = parseWorkspace(JSON.stringify(createWorkspaceBackup()));
  expect(saved.chart.state.favoriteIntervals).toContain("7m");
  cleanup();
  useChartStore.setState({ favoriteIntervals: saved.chart.state.favoriteIntervals as string[] });
  openPicker();
  fireEvent.click(screen.getByRole("button", { name: "7m" }));
  expect(useChartStore.getState().timeframe).toBe("7m");
  fireEvent.click(screen.getByLabelText("Chart interval 7m"));
  fireEvent.click(screen.getByLabelText("Unfavorite 7m"));
  expect(useChartStore.getState().favoriteIntervals).not.toContain("7m");
  expect(screen.getByLabelText("Favorite 7m")).toBeTruthy();
});

it("keeps custom favorites removable without exceeding the workspace limit", () => {
  const favorites = Array.from({ length: 60 }, (_, i) => (i + 101) + "T");
  useChartStore.setState({ favoriteIntervals: favorites });
  openPicker();
  fireEvent.click(screen.getByLabelText("Favorite 5m"));
  expect(useChartStore.getState().favoriteIntervals).toHaveLength(60);
  expect(screen.getByText(/60 favorites/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Unfavorite 101T"));
  fireEvent.click(screen.getByLabelText("Favorite 5m"));
  expect(useChartStore.getState().favoriteIntervals).toHaveLength(60);
  expect(screen.queryByText(/60 favorites/)).toBeNull();
});

it("switches intervals directly and keeps the favorites in sync with the picker", () => {
  useChartStore.setState({ timeframe: "15m", favoriteIntervals: ["1h", "15m", "5m"] });
  render(<IntervalPicker showFavorites />);
  const button = screen.getByRole("button", { name: "Intervall 1h" });
  fireEvent.click(button);
  expect(button.getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.click(screen.getByLabelText("Chart interval 1h"));
  fireEvent.click(screen.getByLabelText("Unfavorite 1h"));
  expect(screen.queryByLabelText("Intervall 1h")).toBeNull();
  expect(useChartStore.getState().timeframe).toBe("1h");
});
