import { parseInterval, QUICK_INTERVALS } from "@/lib/market/intervals";

export const MAX_FAVORITE_INTERVALS = 60;

/** Keep a star available for saved custom intervals even after switching charts. */
export function intervalPickerRows(input: string, timeframe: string, favorites: readonly string[]) {
  const custom = new Set([parseInterval(input)?.id, timeframe, ...favorites]);
  const extra = [...custom].filter((id): id is string => !!id && !QUICK_INTERVALS.includes(id));
  return [...extra, ...QUICK_INTERVALS];
}
