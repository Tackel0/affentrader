import type { Vela } from "@luxalgo/vela";
import { describeSymbol } from "@/lib/symbols";

export type CurrencyCode = "USD" | "EUR" | "CHF" | "GBP" | "JPY";
export type DisplayCurrency = "NATIVE" | CurrencyCode;

export interface CurrencyMeta {
  code: CurrencyCode;
  symbol: string;
  label: string;
}

export const DISPLAY_CURRENCIES: readonly CurrencyMeta[] = [
  { code: "EUR", symbol: "€", label: "Euro" },
  { code: "USD", symbol: "$", label: "US-Dollar" },
  { code: "CHF", symbol: "CHF", label: "Schweizer Franken" },
  { code: "GBP", symbol: "£", label: "Britisches Pfund" },
  { code: "JPY", symbol: "¥", label: "Japanischer Yen" },
] as const;

export const FALLBACK_USD_RATES: Readonly<Record<CurrencyCode, number>> = {
  USD: 1,
  EUR: 0.92,
  CHF: 0.88,
  GBP: 0.79,
  JPY: 155,
};

export interface FxRatesSnapshot {
  base: "USD";
  rates: Record<CurrencyCode, number>;
  updatedAt: string;
  source: string;
  live: boolean;
}

export function isDisplayCurrency(value: unknown): value is DisplayCurrency {
  return (
    value === "NATIVE" ||
    value === "USD" ||
    value === "EUR" ||
    value === "CHF" ||
    value === "GBP" ||
    value === "JPY"
  );
}

/**
 * Infers the native quote currency of a workspace symbol (crypto, tokenized equities, US/EU/UK/CH/JP stocks).
 * Returns `null` for non-currency metrics/ratios (e.g. VIX, DXY, Treasury yields) where currency conversion makes no sense.
 */
export function inferNativeCurrency(symbol: string): CurrencyCode | null {
  const trimmed = symbol.trim().toUpperCase();
  if (!trimmed) return null;

  // Volatility / index / yield symbols that are points or %, not currency prices
  const clean = trimmed.replace(/^(?:YF|IEX|SIP|BINANCE|BYBIT|KRK|HL):/, "");
  if (
    clean === "^VIX" ||
    clean === "^TNX" ||
    clean === "^FVX" ||
    clean === "^IRX" ||
    clean === "^TYX" ||
    clean === "DX-Y.NYB" ||
    clean.endsWith("=X")
  ) {
    return null;
  }

  // Regional exchange suffixes on Yahoo Finance stocks/ETFs
  if (/\.(DE|F|PA|AS|MI|MC|BR|VI|HE|IR|LS|AT)$/.test(clean)) return "EUR";
  if (clean.endsWith(".SW")) return "CHF";
  if (clean.endsWith(".L")) return "GBP";
  if (clean.endsWith(".T")) return "JPY";

  // Check quote currency from symbol metadata
  const quote = describeSymbol(symbol).quote.toUpperCase();
  if (quote === "EUR" || quote === "EURI" || quote === "EURC") return "EUR";
  if (quote === "CHF") return "CHF";
  if (quote === "GBP") return "GBP";
  if (quote === "JPY") return "JPY";
  if (
    quote === "USD" ||
    quote === "USDT" ||
    quote === "USDC" ||
    quote === "USDE" ||
    quote === "FDUSD" ||
    quote === "BUSD" ||
    quote === "DAI"
  ) {
    return "USD";
  }

  // Fallback suffix checks for direct crypto pairs
  if (clean.endsWith("EUR")) return "EUR";
  if (clean.endsWith("GBP")) return "GBP";
  if (clean.endsWith("CHF")) return "CHF";
  if (clean.endsWith("JPY")) return "JPY";
  if (/(?:USDT|USDC|USD)$/.test(clean)) return "USD";

  // Default US stocks / indices / tokenized perps
  return "USD";
}

export interface CurrencyConversion {
  nativeCurrency: CurrencyCode | null;
  activeCurrency: CurrencyCode | null;
  rate: number;
  converted: boolean;
}

export function resolveCurrencyConversion(
  symbol: string,
  displayCurrency: DisplayCurrency,
  usdRates: Readonly<Record<CurrencyCode, number>>,
): CurrencyConversion {
  const nativeCurrency = inferNativeCurrency(symbol);
  if (!nativeCurrency) {
    return { nativeCurrency: null, activeCurrency: null, rate: 1, converted: false };
  }
  if (displayCurrency === "NATIVE" || displayCurrency === nativeCurrency) {
    return { nativeCurrency, activeCurrency: nativeCurrency, rate: 1, converted: false };
  }
  const fromPerUsd = usdRates[nativeCurrency];
  const toPerUsd = usdRates[displayCurrency];
  if (
    !Number.isFinite(fromPerUsd) ||
    !Number.isFinite(toPerUsd) ||
    fromPerUsd <= 0 ||
    toPerUsd <= 0
  ) {
    return { nativeCurrency, activeCurrency: nativeCurrency, rate: 1, converted: false };
  }
  return {
    nativeCurrency,
    activeCurrency: displayCurrency,
    rate: toPerUsd / fromPerUsd,
    converted: true,
  };
}

export function currencySymbolFor(code: CurrencyCode | null): string {
  if (!code) return "";
  return DISPLAY_CURRENCIES.find((c) => c.code === code)?.symbol ?? code;
}

/**
 * Formats a converted price cleanly for Y-axis ticks, crosshair chips, and OHLC readouts.
 * Keeps axis numbers compact so they always fit inside Vela's price-scale gutter.
 */
export function formatConvertedPrice(
  value: number,
  rate: number,
  decimalsHint?: number,
  targetCurrency?: CurrencyCode | null,
  grouping = false,
): string {
  const converted = value * rate;
  if (!Number.isFinite(converted)) return "—";
  const abs = Math.abs(converted);
  let decimals =
    typeof decimalsHint === "number" && Number.isFinite(decimalsHint) && decimalsHint >= 0
      ? Math.min(8, Math.round(decimalsHint))
      : abs >= 1000
        ? 2
        : abs >= 1
          ? 2
          : abs >= 0.01
            ? 4
            : 6;

  if (targetCurrency === "JPY") {
    decimals = abs >= 100 ? Math.min(decimals, 1) : Math.min(decimals, 2);
  } else if (abs >= 1000 && decimals > 2) {
    decimals = 2;
  }

  if (grouping) {
    return converted.toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  return converted.toFixed(decimals);
}

/**
 * Applies live display-currency conversion directly onto a Vela chart instance via `setLocale`,
 * re-rendering the Y-axis, current price pill, crosshair, and readouts in place without reloading bars or indicators.
 */
export function applyChartDisplayCurrency(
  chart: Pick<Vela, "setLocale">,
  symbol: string,
  displayCurrency: DisplayCurrency,
  usdRates: Readonly<Record<CurrencyCode, number>>,
): CurrencyConversion {
  const conv = resolveCurrencyConversion(symbol, displayCurrency, usdRates);
  if (!conv.converted) {
    chart.setLocale({ formatters: undefined });
    return conv;
  }
  const { rate, activeCurrency } = conv;
  chart.setLocale({
    formatters: {
      price(value, ctx) {
        if (ctx.mode !== "price") return ctx.fallback();
        if (ctx.paneId && ctx.paneId !== "price") return ctx.fallback();
        return formatConvertedPrice(value, rate, ctx.decimals, activeCurrency, ctx.grouping);
      },
    },
  });
  return conv;
}
