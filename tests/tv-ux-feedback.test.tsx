// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { bindReplayCommands } from "@/lib/chart/replayCommands";
import { ReplayBar } from "@/components/ReplayBar";
import { BottomPanel } from "@/components/BottomPanel";
import { AlertDialog } from "@/components/Alerts";
import { useChartStore } from "@/stores/useChartStore";
import { useWorkspaceStore, INITIAL_REPLAY } from "@/stores/useWorkspaceStore";
import { useStrategyStore } from "@/stores/useStrategyStore";
import type { ReplayCommand } from "@/types/workspace";

const startStrategyMock = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/strategy/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/strategy/client")>()),
  startStrategy: startStrategyMock,
}));

const initialChart = useChartStore.getState();

afterEach(() => {
  cleanup();
  useChartStore.setState(initialChart);
  useWorkspaceStore.setState({ replay: { ...INITIAL_REPLAY }, replayCommand: null });
  vi.clearAllMocks();
});

describe("TradingView UX feedback upgrades", () => {
  it("starts Bar Replay at the center of the user's current visible chart viewport instead of jumping blindly -100 bars", async () => {
    const bars = Array.from({ length: 200 }, (_, i) => ({
      time: 1_700_000_000_000 + i * 60_000,
      open: 100 + i,
      high: 101 + i,
      low: 99 + i,
      close: 100.5 + i,
      volume: 10,
    }));
    let pending: ReplayCommand | null = { id: 1, action: "start" };
    const startMock = vi.fn(async (_opts: { from: number }) => {});
    const unsub = bindReplayCommands(
      {
        market: { symbol: "BTCUSDT", timeframe: "1m", offline: false },
        historyComplete: async () => {},
        replay: {
          start: startMock,
          play: vi.fn(),
          pause: vi.fn(),
          step: vi.fn(),
          stop: vi.fn(),
        },
      },
      {
        pending: () => pending,
        claim: (cmd) => {
          if (pending !== cmd) return false;
          pending = null;
          return true;
        },
        subscribe: () => () => {},
        advance: () => 1,
        current: () => true,
        environment: () => ({ symbol: "BTCUSDT", timeframe: "1m", epoch: 0, owner: "primary", bars }),
        visibleRange: () => ({ from: bars[150].time, to: bars[180].time }),
        present: vi.fn(),
        error: vi.fn(),
      },
    );
    await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
    // Visible slice is bars[150..180] (31 bars) -> midpoint is bars[165], NOT bars[100]!
    expect(startMock).toHaveBeenCalledWith({ from: bars[165].time });
    unsub();
  });

  it("exposes TradingView-style Punkt wählen click-to-cut button in ReplayBar", () => {
    useWorkspaceStore.setState({
      replay: {
        ...INITIAL_REPLAY,
        active: true,
        playing: true,
        cursorTime: 1_700_000_000_000,
        remaining: 40,
      },
    });
    const { getByRole } = render(<ReplayBar />);
    const pickBtn = getByRole("button", { name: /Punkt wählen/i });
    expect(pickBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(pickBtn);
    expect(useWorkspaceStore.getState().replay.picking).toBe(true);
    expect(useWorkspaceStore.getState().replayCommand?.action).toBe("pause");
  });

  it("lets users create a new Pine strategy template and launch the Strategy Tester backtest in 1 click", () => {
    useChartStore.setState({ bottomOpen: true, bottomTab: "pine", pineDraft: null });
    const { getByRole } = render(<BottomPanel />);

    // Click "+ Strategie" starter template button
    fireEvent.click(getByRole("button", { name: "+ Strategie" }));

    // Primary button switches automatically to "Backtest starten" for strategy() scripts
    const runBtn = getByRole("button", { name: /Backtest starten/i });
    fireEvent.click(runBtn);

    expect(useStrategyStore.getState().document.source).toContain('strategy("Meine Strategie"');
    expect(useChartStore.getState().bottomTab).toBe("strategy");
    expect(useChartStore.getState().bottomOpen).toBe(true);
    expect(startStrategyMock).toHaveBeenCalledTimes(1);
  });

  it("shows the Webhook URL field directly on the default Price alert tab as well as Pine and Drawing tabs", () => {
    useChartStore.setState({
      symbol: "BTCUSDT",
      alertDraft: { symbol: "BTCUSDT", price: 95000, source: "market" },
    });
    const { getByLabelText, getByRole } = render(<AlertDialog />);

    // Default Price alert tab immediately exposes Webhook URL input
    const webhookInput = getByLabelText("Webhook URL") as HTMLInputElement;
    expect(webhookInput).toBeTruthy();
    fireEvent.change(webhookInput, { target: { value: "https://hooks.example.com/tv" } });
    expect(getByLabelText("Webhook signing secret")).toBeTruthy();

    // Switching to Pine Script tab also shows Webhook URL input
    fireEvent.click(getByRole("tab", { name: "Pine Script" }));
    expect(getByLabelText("Webhook URL")).toBeTruthy();

    // Switching to Drawing tab also shows Webhook URL input
    fireEvent.click(getByRole("tab", { name: "Drawing" }));
    expect(getByLabelText("Webhook URL")).toBeTruthy();
  });
});
