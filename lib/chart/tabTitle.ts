import { symbolLabel } from "@/lib/symbolId";
import { formatPrice } from "@/lib/symbols";
import {
  currencySymbolFor,
  FALLBACK_USD_RATES,
  formatConvertedPrice,
  resolveCurrencyConversion,
  type CurrencyCode,
  type DisplayCurrency,
} from "@/lib/market/displayCurrency";
import type { Quote } from "@/types/trading";

export function formatChartTabTitle(
  symbol: string,
  quote: Quote | undefined,
  displayCurrency: DisplayCurrency = "NATIVE",
  usdRates: Readonly<Record<CurrencyCode, number>> = FALLBACK_USD_RATES,
  brand = "AffenTerminal",
): string {
  const ticker = symbolLabel(symbol);
  if (!quote || !Number.isFinite(quote.price) || quote.price <= 0) {
    return `${ticker} · ${brand}`;
  }
  const conv = resolveCurrencyConversion(symbol, displayCurrency, usdRates);
  const priceText = conv.converted
    ? `${currencySymbolFor(conv.activeCurrency)}${formatConvertedPrice(quote.price, conv.rate, undefined, conv.activeCurrency, true)}`
    : formatPrice(quote.price);

  const pct = quote.changePercent;
  const changeText =
    Number.isFinite(pct) ? ` (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)` : "";

  return `${ticker} ${priceText}${changeText} · ${brand}`;
}
