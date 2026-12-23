// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDrawing } from "@luxalgo/vela";
import { formatChartTabTitle } from "@/lib/chart/tabTitle";
import { typeToSearch } from "@/lib/chart/typeToSearch";
import { registerFixedProfileConstruction } from "@/lib/drawings/fixedProfilePlugin";
import { IntervalQuickModal } from "@/components/IntervalQuickModal";
import { FeedbackModal } from "@/components/FeedbackModal";
import { useChartStore } from "@/stores/useChartStore";
import type { Quote } from "@/types/trading";

const initialChart = useChartStore.getState();

afterEach(() => {
  cleanup();
  useChartStore.setState(initialChart);
  vi.restoreAllMocks();
});

describe("live browser tab title", () => {
  it("formats symbol, live price, daily % change and converted display currency", () => {
    const quote: Quote = {
      symbol: "YF:NVDA",
      price: 135.81,
      previous: 141.22,
      change: -5.41,
      changePercent: -3.83,
      high: 144.19,
      low: 133.49,
      volume: 1000,
      history: [135.81],
      time: 1,
      simulated: false,
    };
    expect(formatChartTabTitle("YF:NVDA", quote)).toBe("NVDA 135.81 (-3.83%) · AffenTerminal");
    expect(formatChartTabTitle("YF:NVDA", { ...quote, changePercent: 2.5 })).toBe(
      "NVDA 135.81 (+2.50%) · AffenTerminal",
    );
    expect(
      formatChartTabTitle("YF:NVDA", quote, "EUR", { USD: 1, EUR: 0.92, CHF: 0.88, GBP: 0.79, JPY: 155 }),
    ).toContain("€124.95 (-3.83%)");
    expect(formatChartTabTitle("YF:NVDA", undefined)).toBe("NVDA · AffenTerminal");
  });
});

describe("TradingView-style keyboard timeframe input", () => {
  it("opens IntervalQuickModal when typing digits on the chart and normalizes 60/60m/1h", () => {
    useChartStore.setState({ searchOpen: false, intervalOpen: false, drawing: "cursor", timeframe: "15m" });
    window.addEventListener("keydown", typeToSearch);
    try {
      fireEvent.keyDown(document.body, { key: "6" });
      fireEvent.keyDown(document.body, { key: "0" });
      expect(useChartStore.getState()).toMatchObject({ intervalOpen: true, intervalSeed: "60" });
    } finally {
      window.removeEventListener("keydown", typeToSearch);
    }

    const { getByRole, unmount } = render(<IntervalQuickModal />);
    const input = getByRole("textbox", { name: "Zeitraum eingeben" }) as HTMLInputElement;
    expect(input.value).toBe("60");
    fireEvent.submit(input.closest("form")!);
    expect(useChartStore.getState()).toMatchObject({ timeframe: "1h", intervalOpen: false });
    unmount();

    useChartStore.setState({ intervalOpen: true, intervalSeed: "240" });
    const second = render(<IntervalQuickModal />);
    const input2 = second.getByRole("textbox", { name: "Zeitraum eingeben" }) as HTMLInputElement;
    fireEvent.change(input2, { target: { value: "60m" } });
    fireEvent.submit(input2.closest("form")!);
    expect(useChartStore.getState().timeframe).toBe("1h");
  });
});

describe("Fixed Range Volume Profile background fill option", () => {
  it("exposes showBackground, backgroundColor and backgroundOpacity in schema and serialization", () => {
    registerFixedProfileConstruction();
    const shape = createDrawing("fixedrangevp", {
      id: "frvp-bg-test",
      paneId: "price",
      anchors: [
        { time: 1_700_000_000_000, price: 100 },
        { time: 1_700_003_600_000, price: 110 },
      ],
    }) as ReturnType<typeof createDrawing> & {
      showBackground: boolean;
      backgroundColor: string;
      backgroundOpacity: number;
    };
    expect(shape).toBeTruthy();
    expect(shape.showBackground).toBe(true);
    expect(shape.backgroundColor).toBe("#2962ff");
    expect(shape.backgroundOpacity).toBe(10);

    const fields = shape.schema().fields;
    expect(fields.find((f) => f.path === "showBackground")?.kind).toBe("boolean");
    expect(fields.find((f) => f.path === "backgroundColor")?.kind).toBe("color");
    expect(fields.find((f) => f.path === "backgroundOpacity")?.kind).toBe("number");

    shape.applyProps({ showBackground: false, backgroundColor: "#ff9800", backgroundOpacity: 25 });
    const serialized = shape.serialize();
    expect(serialized.props).toMatchObject({
      showBackground: false,
      backgroundColor: "#ff9800",
      backgroundOpacity: 25,
    });
  });
});

describe("in-app FeedbackModal", () => {
  it("submits feedback via POST /api/feedback and displays confirmation", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, id: "fb-1" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    useChartStore.setState({ feedbackOpen: true, symbol: "YF:NVDA", timeframe: "1D" });

    const { getByRole, getByPlaceholderText, findByText } = render(<FeedbackModal />);
    fireEvent.change(getByPlaceholderText(/Was fehlt dir/i), {
      target: { value: "Super Chart-Tool, bitte noch mehr Indikatoren!" },
    });
    fireEvent.click(getByRole("button", { name: /Feedback senden/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/feedback");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toMatchObject({
      category: "feature",
      message: "Super Chart-Tool, bitte noch mehr Indikatoren!",
      context: { symbol: "YF:NVDA", timeframe: "1D" },
    });
    expect(await findByText("Danke für dein Feedback!")).toBeTruthy();
  });
});
