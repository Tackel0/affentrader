// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyChartDisplayCurrency,
  FALLBACK_USD_RATES,
  formatConvertedPrice,
  inferNativeCurrency,
  resolveCurrencyConversion,
} from "@/lib/market/displayCurrency";
import { ChartCurrencyButton } from "@/components/ChartCurrencyButton";
import { useChartStore } from "@/stores/useChartStore";

const TEST_RATES = {
  ...FALLBACK_USD_RATES,
  USD: 1,
  EUR: 0.9,
  CHF: 0.85,
  GBP: 0.78,
  JPY: 150,
};

describe("Y-axis display currency conversion", () => {
  beforeEach(() => {
    useChartStore.setState({ displayCurrency: "NATIVE", symbol: "YF:NVDA" });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("infers native currency across US/EU/CH/UK/JP equities, crypto and non-currency indices", () => {
    expect(inferNativeCurrency("YF:NVDA")).toBe("USD");
    expect(inferNativeCurrency("BTCUSDT")).toBe("USD");
    expect(inferNativeCurrency("NVDABUSDT")).toBe("USD");
    expect(inferNativeCurrency("HL:xyz:NVDA")).toBe("USD");
    expect(inferNativeCurrency("YF:SAP.DE")).toBe("EUR");
    expect(inferNativeCurrency("KRK:BTC/EUR")).toBe("EUR");
    expect(inferNativeCurrency("YF:NESN.SW")).toBe("CHF");
    expect(inferNativeCurrency("YF:SHEL.L")).toBe("GBP");
    expect(inferNativeCurrency("YF:7203.T")).toBe("JPY");
    expect(inferNativeCurrency("YF:^VIX")).toBeNull();
    expect(inferNativeCurrency("YF:EURUSD=X")).toBeNull();
  });

  it("computes cross-rates accurately and formats prices cleanly", () => {
    const usdToEur = resolveCurrencyConversion("YF:NVDA", "EUR", TEST_RATES);
    expect(usdToEur).toEqual({
      nativeCurrency: "USD",
      activeCurrency: "EUR",
      rate: 0.9,
      converted: true,
    });
    expect(formatConvertedPrice(100, usdToEur.rate, 2, "EUR")).toBe("90.00");

    const eurToUsd = resolveCurrencyConversion("YF:SAP.DE", "USD", TEST_RATES);
    expect(eurToUsd.converted).toBe(true);
    expect(eurToUsd.rate).toBeCloseTo(1 / 0.9, 6);

    const same = resolveCurrencyConversion("YF:SAP.DE", "EUR", TEST_RATES);
    expect(same.converted).toBe(false);
    expect(same.rate).toBe(1);
  });

  it("applies Vela setLocale price formatter only on main price pane in price mode", () => {
    const setLocale = vi.fn();
    const chart = { setLocale } as unknown as Parameters<typeof applyChartDisplayCurrency>[0];

    applyChartDisplayCurrency(chart, "YF:NVDA", "EUR", TEST_RATES);
    expect(setLocale).toHaveBeenCalledTimes(1);
    const opts = setLocale.mock.calls[0][0];
    const priceFmt = opts.formatters.price;

    // Main price pane converts 100 USD -> 90.00 EUR
    expect(
      priceFmt(100, {
        mode: "price",
        paneId: "price",
        decimals: 2,
        grouping: false,
        fallback: () => "100.00",
      }),
    ).toBe("90.00");

    // Percent mode and RSI oscillator pane stay untouched via fallback()
    expect(
      priceFmt(12.5, {
        mode: "percent",
        paneId: "price",
        decimals: 2,
        grouping: false,
        fallback: () => "+12.50%",
      }),
    ).toBe("+12.50%");
    expect(
      priceFmt(68.4, {
        mode: "price",
        paneId: "rsi",
        decimals: 2,
        grouping: false,
        fallback: () => "68.40",
      }),
    ).toBe("68.40");

    // Resetting to NATIVE restores Vela default formatters
    applyChartDisplayCurrency(chart, "YF:NVDA", "NATIVE", TEST_RATES);
    expect(setLocale).toHaveBeenLastCalledWith({ formatters: undefined });
  });

  it("lets the user switch Y-axis currency via ChartCurrencyButton", () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          base: "USD",
          rates: TEST_RATES,
          updatedAt: "2026-12-23T16:00:00Z",
          source: "EZB",
          live: true,
        }),
        { status: 200 },
      ),
    );

    render(<ChartCurrencyButton symbol="YF:NVDA" />);
    const trigger = screen.getByRole("button", { name: /Anzeigewährung wechseln/i });
    expect(trigger.textContent).toContain("USD");

    fireEvent.click(trigger);
    const eurItem = screen.getByRole("menuitemradio", { name: /EUR/i });
    fireEvent.click(eurItem);

    expect(useChartStore.getState().displayCurrency).toBe("EUR");
    expect(screen.getByRole("button", { name: /Anzeigewährung wechseln/i }).textContent).toContain("EUR");
  });
});
