"use client";

import { memo, useEffect, useId, useState } from "react";
import { DAY_MS } from "@/lib/market/quoteMetrics";
import { marketService } from "@/lib/market/service";
import { providerOf } from "@/lib/symbolId";
import { INTERVAL_MS } from "@/lib/symbols";
import { useChartStore } from "@/stores/useChartStore";
import type { OHLCV } from "@/types/trading";

const INTERVAL = "15m";
const BAR_MS = INTERVAL_MS[INTERVAL];
const BAR_COUNT = DAY_MS / BAR_MS + 2;
const REFRESH_MS = 60_000;

interface Snapshot {
  key: string;
  end: number;
  sampledAt: number;
  bars: readonly OHLCV[];
  failed: boolean;
  pending?: boolean;
}

function trendPoints({ bars, end, sampledAt }: Snapshot) {
  const start = end - DAY_MS;
  const closes = new Map<number, number>();
  for (const bar of bars) {
    const time = Math.min(bar.time + BAR_MS, sampledAt);
    if (Number.isFinite(bar.time) && bar.time < sampledAt && time >= start && Number.isFinite(bar.close) && bar.close > 0) {
      closes.set(time, bar.close);
    }
  }
  return [...closes].sort(([a], [b]) => a - b);
}

export const SymbolPriceTrend = memo(function SymbolPriceTrend({ symbol }: { symbol: string }) {
  const feed = useChartStore(state => state.feedMode);
  const session = useChartStore(state => state.session);
  const adjustDividends = useChartStore(state => providerOf(symbol) === "yahoo" && state.adjustDividends);
  const key = `${symbol}:${feed}:${session}:${adjustDividends}`;
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const gradient = useId();

  useEffect(() => {
    let revision = 0;
    let loading = false;
    let lastAttempt = -Infinity;
    let retryPending = false;
    const refresh = async () => {
      if (document.hidden) return;
      const end = Date.now();
      if (loading && end - lastAttempt < REFRESH_MS) return;
      // A suspended request must not block the next window or overwrite newer data.
      const attempt = ++revision;
      retryPending = false;
      lastAttempt = end;
      loading = true;
      // Advance the axis immediately, keeping retained prices at their original times.
      setSnapshot(previous => previous?.key === key ? { ...previous, end, pending: true } : undefined);
      try {
        const bars = await marketService.fetchBars(symbol, INTERVAL, BAR_COUNT, end);
        if (attempt === revision) setSnapshot({ key, end, sampledAt: end, bars, failed: false });
      } catch {
        if (attempt !== revision) return;
        retryPending = true;
        setSnapshot(previous => previous?.key === key
          ? { ...previous, end, pending: false, failed: true }
          : { key, end, sampledAt: end, bars: [], failed: true });
      } finally {
        if (attempt === revision) loading = false;
      }
    };
    const refreshOnReturn = () => {
      if (retryPending || Date.now() - lastAttempt >= REFRESH_MS) void refresh();
    };
    // Let the workspace apply a new market feed before requesting history.
    const initial = window.setTimeout(refresh, 0);
    const interval = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refreshOnReturn);
    window.addEventListener("online", refreshOnReturn);
    return () => {
      revision++;
      window.clearTimeout(initial);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshOnReturn);
      window.removeEventListener("online", refreshOnReturn);
    };
  }, [key, symbol]);

  const current = snapshot?.key === key ? snapshot : undefined;
  const points = current ? trendPoints(current) : [];
  let chart = null;
  if (current && points.length) {
    const start = current.end - DAY_MS;
    const prices = points.map(([, price]) => price);
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    const tone = prices.at(-1)! > prices[0] ? "positive" : prices.at(-1)! < prices[0] ? "negative" : "muted";
    const segments: { x: number; y: number }[][] = [];
    for (const [index, [time, price]] of points.entries()) {
      if (index === 0 || time - points[index - 1][0] > BAR_MS) segments.push([]);
      segments.at(-1)!.push({
        x: 3 + 294 * (time - start) / DAY_MS,
        y: high === low ? 45 : 76 - 64 * (price - low) / (high - low),
      });
    }
    chart = (
      <svg className={tone} viewBox="0 0 300 88" preserveAspectRatio="none" role="img" aria-label="Price trend, last 24 hours">
        <defs>
          <linearGradient id={gradient} x2="0%" y2="100%">
            <stop stopColor="currentColor" stopOpacity="0.13" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {segments.map(segment => {
          const first = segment[0];
          if (segment.length === 1) return <circle key={first.x} cx={first.x} cy={first.y} r="2" fill="currentColor" />;
          const line = segment.map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
          return (
            <g key={first.x}>
              <polygon points={`${first.x},88 ${line} ${segment.at(-1)!.x},88`} fill={`url(#${gradient})`} />
              <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </g>
          );
        })}
      </svg>
    );
  }

  return (
    <figure className="detail-chart">
      <div className="detail-chart-plot">
        {chart ?? <span role="status">{!current || current.pending ? "Loading price history…" : current.failed ? "Price history unavailable" : "No prices in the last 24h"}</span>}
      </div>
      <figcaption>
        <span>24h ago</span>
        {chart && current?.failed && (
          <span role="status" title={`Last successful update: ${new Date(current.sampledAt).toLocaleString()}`}>Update failed</span>
        )}
        <span>Now</span>
      </figcaption>
    </figure>
  );
});
