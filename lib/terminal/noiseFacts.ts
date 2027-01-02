import type { NoiseObservation } from "./noiseMeter";

export type Horizon = 1 | 5 | 21;

interface Metric {
  label: string;
  unit: "return" | "range" | "count" | "volume";
  window: number;
  read: (day: NoiseObservation, index: number) => number | null;
  lower?: (value: number) => boolean;
}

// Compare the latest completed session with earlier sessions only. Each
// trailing window ends on its own event date, never on a future bar.
export function noiseFacts(days: readonly NoiseObservation[]) {
  const latest = days.at(-1);
  if (!latest || days.length < 2) return [];
  const metrics: Metric[] = [
    { label: "Tagesrendite", unit: "return", window: 1, read: d => d.closeToClosePct },
    { label: "Eröffnungslücke", unit: "return", window: 1, read: d => d.gapPct },
    { label: "Von Eröffnung bis Schluss", unit: "return", window: 1, read: d => d.openToClosePct },
    { label: "Handelsspanne zum Vortagesschluss", unit: "range", window: 1,
      read: d => 100 * (d.high - d.low) / d.prevClose },
    { label: "Volumen im Vergleich zu 20 Tagen", unit: "volume", window: 20,
      read: d => d.volumeRatio20, lower: x => x < 1 },
    { label: "Gewinntage in 10 Sitzungen", unit: "count", window: 10,
      read: (_, i) => days.slice(i - 9, i + 1).filter(d => d.close > d.prevClose).length,
      lower: x => x < 5 },
  ];
  for (const window of [5, 21, 63]) {
    metrics.push({ label: "Rendite über " + window + " Handelstage", window, unit: "return",
      read: (d, i) => 100 * (d.close / days[i - window + 1].prevClose - 1) });
  }
  return metrics.flatMap(metric => {
    if (days.length <= metric.window) return [];
    const value = metric.read(latest, days.length - 1);
    if (value === null || !Number.isFinite(value)) return [];
    const lower = metric.lower?.(value) ?? value < 0;
    const matches: number[] = [];
    let total = 0;
    for (let i = metric.window - 1; i < days.length - 1; i++) {
      const prior = metric.read(days[i], i);
      if (prior === null || !Number.isFinite(prior)) continue;
      total++;
      if (lower ? prior <= value : prior >= value) matches.push(i);
    }
    if (!total) return [];
    return [{ label: metric.label, window: metric.window, unit: metric.unit, value, lower, total, matches,
      frequency: matches.length / total }];
  }).sort((a, b) => a.frequency - b.frequency || b.total - a.total);
}

export function followThrough(days: readonly NoiseObservation[], matches: readonly number[], horizon: Horizon) {
  const cases = matches.flatMap(i => {
    const end = days[i + horizon];
    return end ? [{ session: days[i].session, change: 100 * (end.close / days[i].close - 1) }] : [];
  });
  const sorted = cases.map(c => c.change).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return {
    cases,
    wins: sorted.filter(x => x > 0).length,
    median: sorted.length ? (sorted[mid] + sorted[sorted.length - 1 - mid]) / 2 : null,
  };
}
