"use client";
import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useChartStore } from "@/stores/useChartStore";
import { useFxRates } from "@/hooks/useFxRates";
import {
  DISPLAY_CURRENCIES,
  resolveCurrencyConversion,
  type DisplayCurrency,
} from "@/lib/market/displayCurrency";
import { useDismiss } from "./WorkspaceMenus";

/**
 * Compact TradingView-style currency selector anchored directly above the chart's Y-axis.
 * Lets users instantly switch between the asset's native currency and EUR / USD / CHF / GBP / JPY.
 */
export function ChartCurrencyButton({ symbol }: { symbol: string }) {
  const displayCurrency = useChartStore((s) => s.displayCurrency);
  const fx = useFxRates();
  const [open, setOpen] = useState(false);
  const hostRef = useDismiss(open, () => setOpen(false));

  const conv = resolveCurrencyConversion(symbol, displayCurrency, fx.rates);
  if (!conv.nativeCurrency || !conv.activeCurrency) return null;

  const choose = (next: DisplayCurrency) => {
    const resolved: DisplayCurrency = next === conv.nativeCurrency ? "NATIVE" : next;
    useChartStore.getState().set({ displayCurrency: resolved });
    setOpen(false);
  };

  const rateText = conv.converted
    ? `1 ${conv.nativeCurrency} = ${conv.rate.toFixed(conv.activeCurrency === "JPY" ? 2 : 4)} ${conv.activeCurrency}`
    : `Originalwährung (${conv.nativeCurrency})`;

  return (
    <div ref={hostRef} className="chart-currency-switcher">
      <button
        type="button"
        className={`chart-currency-trigger${conv.converted ? " converted" : ""}`}
        aria-label={`Anzeigewährung wechseln (aktuell ${conv.activeCurrency})`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`${rateText} · Klicken zum Wechseln`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <span className="mono">{conv.activeCurrency}</span>
        <ChevronDown size={11} aria-hidden="true" />
      </button>

      {open ? (
        <div
          className="tv-popover chart-currency-menu"
          role="menu"
          aria-label="Chart-Währung wählen"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="popover-label">Währung (Y-Achse)</div>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={!conv.converted}
            className={!conv.converted ? "selected" : ""}
            onClick={() => choose("NATIVE")}
          >
            <span className="chart-currency-code mono">{conv.nativeCurrency}</span>
            <span className="chart-currency-name">Original</span>
            {!conv.converted ? <Check size={13} aria-hidden="true" /> : null}
          </button>
          <hr />
          {DISPLAY_CURRENCIES.map((item) => {
            const isActive = conv.converted && conv.activeCurrency === item.code;
            const isNative = conv.nativeCurrency === item.code;
            if (isNative) return null;
            const previewRate = fx.rates[item.code] / fx.rates[conv.nativeCurrency!];
            return (
              <button
                key={item.code}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                className={isActive ? "selected" : ""}
                onClick={() => choose(item.code)}
              >
                <span className="chart-currency-code mono">{item.code}</span>
                <span className="chart-currency-name">
                  {item.label}
                  <small className="mono">
                    {previewRate.toFixed(item.code === "JPY" ? 1 : 3)}
                  </small>
                </span>
                {isActive ? <Check size={13} aria-hidden="true" /> : null}
              </button>
            );
          })}
          <div className="chart-currency-meta">
            {conv.converted ? (
              <span className="mono">{rateText}</span>
            ) : (
              <span>Kursbasis: {fx.source}</span>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
