"use client";
import { hasAlpacaCredentials } from "./useAlpacaStore";
import { hasTwelveDataKey } from "./useTwelveDataStore";
import { accountScopedName } from "@/lib/accountScope";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Watchlist, WatchFlag } from "@/types/trading";
import { yahooSymbol } from "@/lib/symbolId";
import {
  LIQUID_MARKET_GROUPS,
  LIQUID_MARKETS_ID,
  LIQUID_MARKETS_NAME,
  resolveWatchlistEntries,
  type WatchlistVenueCatalogs,
} from "@/lib/watchlistPresets";
import {
  DEFAULT_COLUMNS,
  isSection,
  makeSection,
  MAX_LISTS,
  MAX_LIST_SYMBOLS,
  parseWatchlistText,
  type SortSpec,
  type WatchColumn,
} from "@/lib/watchlist";

function preferApi(listId: string) {
  return listId === LIQUID_MARKETS_ID && (hasAlpacaCredentials() || hasTwelveDataKey());
}
interface WatchlistState {
  lists: Watchlist[];
  activeId: string;
  columns: WatchColumn[];
  sort: SortSpec | null;
  create: (name: string) => string;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  select: (id: string) => void;
  openLiquidMarkets: (catalogs?: WatchlistVenueCatalogs) => void;
  applyVenueResolution: (listId: string, catalogs: WatchlistVenueCatalogs) => number;
  duplicate: (id: string) => void;
  clear: (id: string) => void;
  addSymbol: (symbol: string) => void;
  /** Add many symbols to the active list (or end of a specific section); returns how many were new. */
  addSymbols: (symbols: string[], listId?: string, sectionIndex?: number) => number;
  addSection: (name: string) => void;
  renameSection: (index: number, heading: string, name: string) => void;
  moveSymbolToSection: (symbol: string, sectionIndex: number) => void;
  removeSymbol: (symbol: string) => void;
  removeSymbols: (symbols: ReadonlySet<string>) => void;
  removeSection: (index: number, heading: string) => void;
  moveSymbols: (symbols: string[], toListId: string, copy?: boolean) => "ok" | "full" | "unavailable";
  reorder: (from: string, to: string) => void;
  setFlag: (symbol: string, flag: WatchFlag | null) => void;
  setColumns: (columns: WatchColumn[]) => void;
  setSort: (sort: SortSpec | null) => void;
  /** Import pasted text or CSV; returns counts for the confirmation message. */
  importText: (
    text: string,
    options: { mode: "append" | "replace" | "new"; name?: string },
  ) => { added: number; rejected: string[]; truncated: boolean; reason?: "empty" | "duplicate" | "full" | "list-limit" };
}
// Workspace serialization also limits the total number of rows, including sections.
const MAX_LIST_ROWS = 1100;
const countSymbols = (entries: readonly string[]) =>
  entries.filter((e) => !isSection(e)).length;
export function remainingWatchlistSlots(entries: readonly string[]) {
  return Math.max(0, Math.min(MAX_LIST_ROWS - entries.length, MAX_LIST_SYMBOLS - countSymbols(entries)));
}

function sectionEndIndex(entries: readonly string[], sectionIndex: number): number | null {
  if (!Number.isInteger(sectionIndex) || sectionIndex < 0 || sectionIndex >= entries.length) return null;
  if (!isSection(entries[sectionIndex])) return null;
  for (let i = sectionIndex + 1; i < entries.length; i++) {
    if (isSection(entries[i])) return i;
  }
  return entries.length;
}

export const useWatchlistStore = create<WatchlistState>()(
  persist(
    (set, get) => ({
      lists: [
        {
          id: "crypto",
          name: "Crypto watchlist",
          symbols: [
            "BTCUSDT",
            "ETHUSDT",
            "SOLUSDT",
            "BNBUSDT",
            "XRPUSDT",
            "DOGEUSDT",
            "AVAXUSDT",
            "LINKUSDT",
          ],
        },
      ],
      activeId: "crypto",
      columns: DEFAULT_COLUMNS,
      sort: null,
      create: (name) => {
        const id = crypto.randomUUID();
        set((s) =>
          s.lists.length >= MAX_LISTS
            ? s
            : {
                lists: [
                  ...s.lists,
                  { id, name: name.trim() || "New watchlist", symbols: [] },
                ],
                activeId: id,
              },
        );
        return id;
      },
      rename: (id, name) =>
        set((s) => ({
          lists: s.lists.map((l) =>
            l.id === id ? { ...l, name: name.trim() || l.name } : l,
          ),
        })),
      remove: (id) =>
        set((s) => {
          if (s.lists.length === 1) return s;
          const lists = s.lists.filter((l) => l.id !== id);
          return {
            lists,
            activeId: s.activeId === id ? lists[0].id : s.activeId,
          };
        }),
      select: (id) =>
        set((s) => (s.lists.some((l) => l.id === id) ? { activeId: id } : {})),
      openLiquidMarkets: (catalogs) =>
        set((s) => {
          if (s.lists.some((list) => list.id === LIQUID_MARKETS_ID)) return { activeId: LIQUID_MARKETS_ID };
          if (s.lists.length >= MAX_LISTS) return s;
          const rawSymbols = LIQUID_MARKET_GROUPS.flatMap(({ name, listings }) => [
            makeSection(name), ...listings.map(([ticker]) => yahooSymbol(ticker)),
          ]);
          const symbols = catalogs ? resolveWatchlistEntries(rawSymbols, catalogs, preferApi(LIQUID_MARKETS_ID)).entries : rawSymbols;
          return {
            lists: [...s.lists, { id: LIQUID_MARKETS_ID, name: LIQUID_MARKETS_NAME, symbols }],
            activeId: LIQUID_MARKETS_ID,
            sort: null,
          };
        }),
      applyVenueResolution: (listId, catalogs) => {
        let changed = 0;
        set((s) => {
          let touched = false;
          const lists = s.lists.map((list) => {
            if (list.id !== listId) return list;
            const resolved = resolveWatchlistEntries(list.symbols, catalogs, preferApi(listId));
            changed = resolved.changed;
            if (!resolved.changed) return list;
            touched = true;
            const nextFlags: Record<string, WatchFlag> = {};
            for (const [key, flag] of Object.entries(list.flags ?? {})) {
              nextFlags[resolved.replacements.get(key) ?? key] = flag;
            }
            return { ...list, symbols: resolved.entries, flags: nextFlags };
          });
          return touched ? { lists } : s;
        });
        return changed;
      },
      duplicate: (id) =>
        set((s) => {
          const source = s.lists.find((l) => l.id === id);
          if (!source || s.lists.length >= MAX_LISTS) return s;
          const names = new Set(s.lists.map(list => list.name));
          let name = source.name;
          for (let n = 1; names.has(name); n++) {
            const suffix = n === 1 ? " copy" : ` copy ${n}`;
            const stem = source.name.slice(0, 40 - suffix.length).replace(/[\uD800-\uDBFF]$/, "").trimEnd();
            name = stem + suffix;
          }
          const copy = {
            ...structuredClone(source),
            id: crypto.randomUUID(),
            name,
          };
          return { lists: [...s.lists, copy], activeId: copy.id };
        }),
      clear: (id) =>
        set((s) => ({
          lists: s.lists.map((l) =>
            l.id === id ? { ...l, symbols: [], flags: {} } : l,
          ),
        })),
      addSymbol: (symbol) => {
        get().addSymbols([symbol]);
      },
      addSymbols: (symbols, listId, sectionIndex) => {
        const { lists, activeId } = get();
        const target = lists.find(list => list.id === (listId ?? activeId));
        if (!target) return 0;
        const room = remainingWatchlistSlots(target.symbols);
        if (!room) return 0;
        const have = new Set(target.symbols);
        const fresh = [...new Set(symbols)].filter(symbol => !have.has(symbol)).slice(0, room);
        if (!fresh.length) return 0;
        const insertAt = sectionIndex !== undefined ? sectionEndIndex(target.symbols, sectionIndex) : null;
        set({
          lists: lists.map(list => {
            if (list !== target) return list;
            if (insertAt === null) return { ...list, symbols: [...list.symbols, ...fresh] };
            const next = [...list.symbols];
            next.splice(insertAt, 0, ...fresh);
            return { ...list, symbols: next };
          }),
        });
        return fresh.length;
      },
      addSection: (name) =>
        set((s) => ({
          lists: s.lists.map((l) =>
            l.id === s.activeId && l.symbols.length < MAX_LIST_ROWS
              ? { ...l, symbols: [...l.symbols, makeSection(name)] }
              : l,
          ),
        })),
      renameSection: (index, heading, name) =>
        set((s) => ({
          lists: s.lists.map((list) => {
            if (list.id !== s.activeId || !isSection(heading) || list.symbols[index] !== heading) return list;
            const next = [...list.symbols];
            next[index] = makeSection(name);
            return { ...list, symbols: next };
          }),
        })),
      moveSymbolToSection: (symbol, sectionIndex) =>
        set((s) => ({
          lists: s.lists.map((list) => {
            if (list.id !== s.activeId || !symbol || isSection(symbol)) return list;
            const from = list.symbols.indexOf(symbol);
            const end = sectionEndIndex(list.symbols, sectionIndex);
            if (from < 0 || end === null) return list;
            if (from > sectionIndex && from < end) return list;
            const next = [...list.symbols];
            next.splice(from, 1);
            const insertAt = from < end ? end - 1 : end;
            next.splice(insertAt, 0, symbol);
            return { ...list, symbols: next };
          }),
        })),
      removeSection: (index, heading) =>
        set((s) => ({
          lists: s.lists.map(list => {
            if (list.id !== s.activeId || !isSection(heading) || list.symbols[index] !== heading) return list;
            return { ...list, symbols: list.symbols.filter((_, i) => i !== index) };
          }),
        })),
      removeSymbol: symbol => get().removeSymbols(new Set([symbol])),
      removeSymbols: symbols =>
        set((s) => ({
          lists: s.lists.map(list => {
            if (list.id !== s.activeId) return list;
            const flags = { ...list.flags };
            for (const symbol of symbols) delete flags[symbol];
            return { ...list, symbols: list.symbols.filter(entry => isSection(entry) || !symbols.has(entry)), flags };
          }),
        })),
      moveSymbols: (symbols, toListId, copy = false) => {
        const { lists, activeId } = get();
        const source = lists.find(list => list.id === activeId);
        const target = lists.find(list => list.id === toListId);
        if (!source || !target || source === target) return "unavailable";

        const available = new Set(source.symbols);
        const moving = new Set(symbols.filter(id => available.has(id) && !isSection(id)));
        if (!moving.size) return "unavailable";
        const existing = new Set(target.symbols);
        const incoming = [...moving].filter(id => !existing.has(id));
        // Check the entire batch before removing anything from the source.
        if (incoming.length > remainingWatchlistSlots(target.symbols)) return "full";

        const sourceFlags = { ...source.flags };
        const targetFlags = { ...target.flags };
        for (const id of moving) {
          const flag = sourceFlags[id];
          if (flag && !targetFlags[id]) targetFlags[id] = flag;
          if (!copy) delete sourceFlags[id];
        }
        set({ lists: lists.map(list => {
          if (list === target) return { ...list, symbols: [...target.symbols, ...incoming], flags: targetFlags };
          if (list === source && !copy) return { ...list, symbols: source.symbols.filter(id => !moving.has(id)), flags: sourceFlags };
          return list;
        }) });
        return "ok";
      },
      reorder: (from, to) =>
        set((s) => ({
          lists: s.lists.map((l) => {
            if (l.id !== s.activeId) return l;
            const symbols = [...l.symbols];
            const a = symbols.indexOf(from),
              b = symbols.indexOf(to);
            if (a < 0 || b < 0) return l;
            symbols.splice(b, 0, ...symbols.splice(a, 1));
            return { ...l, symbols };
          }),
        })),
      setFlag: (symbol, flag) =>
        set((s) => ({
          lists: s.lists.map((l) => {
            if (l.id !== s.activeId) return l;
            const flags = { ...(l.flags ?? {}) };
            if (flag) flags[symbol] = flag;
            else delete flags[symbol];
            return { ...l, flags };
          }),
        })),
      setColumns: (columns) => set({ columns }),
      setSort: (sort) => set({ sort }),
      importText: (text, options) => {
        const { lists, activeId } = get();
        const { mode } = options;
        const { entries, rejected, flags: importedFlags } = parseWatchlistText(text);
        const unchanged = { added: 0, rejected, truncated: false };
        if (mode === "new" && lists.length >= MAX_LISTS) return { ...unchanged, reason: "list-limit" };
        const active = lists.find(list => list.id === activeId) ?? lists[0];
        const existing = mode === "append" ? active.symbols : [];
        const known = new Set(existing);
        const symbols = [...existing];
        const flags: Record<string, WatchFlag> = mode === "append" ? { ...active.flags } : {};
        const available = MAX_LIST_SYMBOLS - countSymbols(existing);
        let added = 0;
        let truncated = false;
        let duplicate = false;
        // Commit a section only together with its first new symbol.
        let section: string | undefined;
        for (const entry of entries) {
          if (isSection(entry)) {
            section = entry;
            continue;
          }
          if (known.has(entry)) {
            duplicate = true;
            continue;
          }
          if (added >= available || symbols.length + (section ? 2 : 1) > MAX_LIST_ROWS) {
            truncated = true;
            break;
          }
          if (section) symbols.push(section);
          section = undefined;
          symbols.push(entry);
          const personal = mode === "replace" ? active.flags?.[entry] : undefined;
          const color = personal ?? importedFlags[entry];
          if (color) flags[entry] = color;
          added++;
        }
        if (!added) return { ...unchanged, truncated, reason: truncated ? "full" : duplicate ? "duplicate" : "empty" };
        if (mode === "new") {
          const id = crypto.randomUUID();
          const name = options.name?.trim().slice(0, 40) || "Imported list";
          set({ lists: [...lists, { id, name, symbols, flags }], activeId: id });
        } else {
          set({ lists: lists.map(list => list === active ? { ...list, symbols, flags } : list) });
        }
        return { added, rejected, truncated };
      },
    }),
    { name: accountScopedName("affentrader-watchlists-v1") },
  ),
);
