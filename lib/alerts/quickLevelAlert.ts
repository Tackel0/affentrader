"use client";
import { useAlertStore } from "@/stores/useAlertStore";
import { useChartStore } from "@/stores/useChartStore";
import { formatPrice } from "@/lib/symbols";
import { symbolLabel } from "@/lib/symbolId";
import type { AlertCondition, PriceAlert, Timeframe } from "@/types/trading";

export interface QuickLevelAlertInput {
  symbol: string;
  price: number;
  label: string;
  currentPrice?: number;
  timeframe?: Timeframe;
  silentToast?: boolean;
}

export interface QuickLevelAlertResult {
  created: boolean;
  duplicate: boolean;
  alert: PriceAlert | null;
}

function makeAlertId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `alert-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Create an immediate 1-click price alert on a structural level (Options Wall, Gamma Flip,
 * AI Entry/SL/TP) without forcing the user through the full alert modal.
 */
export function createQuickLevelAlert(input: QuickLevelAlertInput): QuickLevelAlertResult {
  const { symbol, price, label } = input;
  if (!symbol || !Number.isFinite(price) || !(price > 0)) {
    return { created: false, duplicate: false, alert: null };
  }

  const chart = useChartStore.getState();
  const observed = chart.quotes[symbol];
  const refPrice =
    input.currentPrice && Number.isFinite(input.currentPrice) && input.currentPrice > 0
      ? input.currentPrice
      : observed && !observed.simulated && Number.isFinite(observed.price) && observed.price > 0
        ? observed.price
        : chart.symbol === symbol
          ? chart.candles[chart.candles.length - 1]?.close
          : undefined;

  const condition: AlertCondition =
    refPrice && refPrice > 0
      ? price > refPrice
        ? "crossing_up"
        : price < refPrice
          ? "crossing_down"
          : "crossing"
      : "crossing";

  const alertStore = useAlertStore.getState();
  const roundedPrice = Number(price.toPrecision(7));
  const cleanName = `${symbolLabel(symbol)} · ${label} (${formatPrice(roundedPrice)})`;

  // Avoid stacking duplicate active alerts on the exact same level
  const existing = alertStore.alerts.find(
    (a) =>
      a.status === "active" &&
      a.symbol === symbol &&
      a.condition === condition &&
      Math.abs(a.price - roundedPrice) <= Math.max(roundedPrice * 0.0005, 1e-6),
  );
  if (existing) {
    if (!input.silentToast) {
      chart.toast("Alarm existiert bereits", existing.name, "info");
    }
    return { created: false, duplicate: true, alert: existing };
  }

  const alert: PriceAlert = {
    id: makeAlertId(),
    name: cleanName,
    symbol,
    condition,
    price: roundedPrice,
    status: "active",
    repeat: false,
    frequency: "tick",
    timeframe: input.timeframe ?? chart.timeframe,
    sound: true,
    browserNotification: true,
    createdAt: Date.now(),
    simulated: Boolean(observed?.simulated),
  };

  alertStore.add(alert);

  if (!input.silentToast) {
    const dirLabel =
      condition === "crossing_up"
        ? "kreuzt nach oben"
        : condition === "crossing_down"
          ? "kreuzt nach unten"
          : "erreicht";
    chart.toast("1-Klick-Alarm aktiv", `${cleanName} · ${dirLabel}`, "success");
  }

  return { created: true, duplicate: false, alert };
}
