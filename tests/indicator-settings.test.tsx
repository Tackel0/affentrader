// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { IndicatorSettings } from "@/components/Indicators";
import { useChartStore } from "@/stores/useChartStore";
import { createWorkspaceBackup } from "@/lib/workspaceBackup";
import { parseWorkspace } from "@/lib/workspace";
import { visibleProfileSettings } from "@/lib/orderflow/visibleProfile";

afterEach(() => {
  cleanup();
  useChartStore.setState(useChartStore.getInitialState(), true);
});

function openProfile() {
  useChartStore.setState({
    settingsId: "profile",
    indicators: [{
      id: "profile", name: "VPVR", definitionId: "vpvr", visible: true,
      inputs: { rows: 40, valueAreaPct: 70 }, color: "#2962ff", lineWidth: 2, source: "close",
    }],
  });
  render(<IndicatorSettings />);
}

it("does not turn a cleared profile percentage into a saved zero", () => {
  openProfile();
  const field = screen.getByRole("spinbutton", { name: /value area %|valueAreaPct/i });
  fireEvent.change(field, { target: { value: "" } });
  fireEvent.click(screen.getByText("Apply settings"));
  expect(useChartStore.getState().indicators[0].inputs.valueAreaPct).toBe(70);
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.change(field, { target: { value: "0" } });
  fireEvent.click(screen.getByText("Apply settings"));
  expect(useChartStore.getState().settingsId).toBeNull();
  expect(useChartStore.getState().indicators[0].inputs.valueAreaPct).toBe(0);
});

it("validates profile scaling before the chart handle loads and restores edited values", () => {
  openProfile();
  const rows = screen.getByRole("spinbutton", { name: /rows/i });
  fireEvent.change(rows, { target: { value: "401" } });
  fireEvent.click(screen.getByText("Apply settings"));
  expect(useChartStore.getState().indicators[0].inputs.rows).toBe(40);
  fireEvent.change(rows, { target: { value: "80" } });
  const width = screen.getByLabelText("Width %");
  fireEvent.change(width, { target: { value: "4" } });
  fireEvent.click(screen.getByText("Apply settings"));
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.change(width, { target: { value: "35" } });
  fireEvent.click(screen.getByText("Apply settings"));
  const saved = parseWorkspace(JSON.stringify(createWorkspaceBackup()));
  const [profile] = saved.chart.state.indicators as { inputs: Record<string, unknown> }[];
  expect(visibleProfileSettings(profile.inputs)).toMatchObject({ rows: 80, widthPct: 35, valueAreaPct: 70 });
});
