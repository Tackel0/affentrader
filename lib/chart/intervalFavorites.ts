import { parseInterval, QUICK_INTERVALS, type IntervalUnit } from "@/lib/market/intervals";

export const MAX_FAVORITE_INTERVALS = 60;

const UNIT_ORDER: Record<IntervalUnit, number> = {
  s: 0,
  m: 1,
  h: 2,
  D: 3,
  W: 4,
  M: 5,
  T: 6,
};

/** Compare two interval ids ascending by duration (time intervals first, tick intervals after). */
export function compareIntervals(a: string, b: string): number {
  const pa = parseInterval(a);
  const pb = parseInterval(b);
  if (!pa && !pb) return a.localeCompare(b);
  if (!pa) return 1;
  if (!pb) return -1;
  const aTick = pa.unit === "T";
  const bTick = pb.unit === "T";
  if (aTick !== bTick) return aTick ? 1 : -1;
  if (aTick && bTick) return pa.value - pb.value;
  if (pa.ms !== pb.ms) return pa.ms - pb.ms;
  if (UNIT_ORDER[pa.unit] !== UNIT_ORDER[pb.unit]) {
    return UNIT_ORDER[pa.unit] - UNIT_ORDER[pb.unit];
  }
  return pa.value - pb.value;
}

/** Deduplicate and sort favorite intervals ascending by timeframe size (e.g. 12h before 1D). */
export function sortFavoriteIntervals(intervals: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const raw of intervals) {
    const id = parseInterval(raw)?.id ?? raw;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    unique.push(id);
  }
  return unique.sort(compareIntervals);
}

/** Keep a star available for saved custom intervals even after switching charts. */
export function intervalPickerRows(input: string, timeframe: string, favorites: readonly string[]) {
  const custom = new Set([parseInterval(input)?.id, timeframe, ...favorites]);
  const extra = [...custom]
    .filter((id): id is string => !!id && !QUICK_INTERVALS.includes(id))
    .sort(compareIntervals);
  return [...extra, ...QUICK_INTERVALS];
}
