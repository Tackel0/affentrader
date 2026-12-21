import { beforeEach, describe, expect, it } from "vitest";
import {
  columnValue,
  isSection,
  makeSection,
  MAX_LISTS,
  MAX_LIST_SYMBOLS,
  normalizeSymbol,
  parseWatchlistText,
  serializeWatchlist,
  sortEntries,
  watchlistCsv,
} from "@/lib/watchlist";
import { useWatchlistStore } from "@/stores/useWatchlistStore";
import { parseWorkspace } from "@/lib/workspace";
import type { Quote } from "@/types/trading";
import { LIQUID_MARKETS_ID, liquidMarketListing } from "@/lib/watchlistPresets";
import { isSymbolId } from "@/lib/symbolId";

const quote = (symbol: string, price: number, changePercent: number, volume = 100): Quote => ({
  symbol,
  price,
  previous: price,
  change: (price * changePercent) / 100,
  changePercent,
  high: price * 1.1,
  low: price * 0.9,
  volume,
  history: [price * 0.99, price],
  time: 0,
  simulated: false,
});

describe("symbol normalization", () => {
  it("accepts exchange-prefixed, separated and bare tickers", () => {
    expect(normalizeSymbol("BINANCE:BTCUSDT")).toBe("BTCUSDT");
    expect(normalizeSymbol("btc/usdt")).toBe("BTCUSDT");
    expect(normalizeSymbol("ETH-USDT")).toBe("ETHUSDT");
    expect(normalizeSymbol("sol")).toBe("SOLUSDT");
    expect(normalizeSymbol("ETHBTC")).toBe("ETHBTC");
    expect(normalizeSymbol("BTCUSDT.P")).toBe("BTCUSDT");
  });
  it("rejects junk", () => {
    expect(normalizeSymbol("")).toBeNull();
    expect(normalizeSymbol("!!!")).toBeNull();
    expect(normalizeSymbol("THISISWAYTOOLONGTOBEATICKER")).toBeNull();
  });
});

describe("importing lists", () => {
  it("parses lines, separators, duplicates, sections and rejects", () => {
    const parsed = parseWatchlistText("BTCUSDT\nETH, SOL;AVAX btcusdt\n###Layer 1\n??\nDOT");
    expect(parsed.entries).toEqual(["BTCUSDT", "ETHUSDT", "SOLUSDT", "AVAXUSDT", "###Layer 1", "DOTUSDT"]);
    expect(parsed.rejected).toEqual(["??"]);
  });
  it("reads a CSV export, ignoring its numeric columns", () => {
    const csv = "symbol,last,change\r\nBTCUSDT,81000,1.2\r\nETHUSDT,2400,-0.4\r\n";
    expect(parseWatchlistText(csv).entries).toEqual(["BTCUSDT", "ETHUSDT"]);
    expect(parseWatchlistText("BTCUSDT,81000,1.5\nETHUSDT,2400,2").entries).toEqual(["BTCUSDT", "ETHUSDT"]);
  });
  it("keeps chart sources and quoted section names across both exports", () => {
    const entries = ['###Symbols, "US"', "IEX:AAPL", "SIP:GOOGL", "KRK:BTC/USD",
      "BYBIT:LINEAR:ETHUSDT", "BYBIT:SPOT:BTCUSDC", "HL:kPEPE", "YF:^GSPC", "BTCUSDT"];
    for (const text of [serializeWatchlist(entries), watchlistCsv(entries, {})]) {
      expect(parseWatchlistText(text).entries).toEqual(entries);
      expect(parseWatchlistText(text).rejected).toEqual([]);
    }
  });
  it("uses the named symbol column even after quoted fields and ignores empty cells", () => {
    const text = '\nName," Symbol ",Price\n"Alphabet, Inc.",SIP:GOOGL,120\nApple,,100\nTesla,TSLAUSDT,200';
    expect(parseWatchlistText(text).entries).toEqual(["SIP:GOOGL", "TSLAUSDT"]);
    expect(parseWatchlistText("Name;Symbol;Last\nBitcoin;KRK:BTC/EUR;200,50").entries).toEqual(["KRK:BTC/EUR"]);
  });
  it("does not silently convert malformed provider IDs into stocks", () => {
    expect(parseWatchlistText("KRK:BTCUSD IEX:123 NASDAQ:AAPL")).toMatchObject({
      entries: ["YF:AAPL"], rejected: ["KRK:BTCUSD", "IEX:123"],
    });
  });
  it("distinguishes section names and numeric tickers from headers and prices", () => {
    expect(parseWatchlistText("###Funds,Symbol\nBTC,1000PEPEUSDT").entries)
      .toEqual(["###Funds,Symbol", "BTCUSDT", "1000PEPEUSDT"]);
    expect(parseWatchlistText("\tSymbol\tLast\nApple\tIEX:AAPL\t200").entries).toEqual(["IEX:AAPL"]);
  });
  it("handles a byte-order mark", () => {
    expect(parseWatchlistText("﻿BTCUSDT").entries).toEqual(["BTCUSDT"]);
  });
});

describe("sorting and export", () => {
  const quotes = {
    AAAUSDT: quote("AAAUSDT", 10, 5, 50),
    BBBUSDT: quote("BBBUSDT", 20, -3, 500),
    CCCUSDT: quote("CCCUSDT", 5, 1, 5),
  };
  const entries = ["CCCUSDT", makeSection("S"), "AAAUSDT", "BBBUSDT", "NOQUOTE"];
  it("sorts by any column and keeps missing quotes last", () => {
    expect(sortEntries(entries, quotes, { column: "changePercent", direction: "desc" })).toEqual([
      "AAAUSDT",
      "CCCUSDT",
      "BBBUSDT",
      "NOQUOTE",
    ]);
    expect(sortEntries(entries, quotes, { column: "volume", direction: "asc" }).slice(0, 3)).toEqual([
      "CCCUSDT",
      "AAAUSDT",
      "BBBUSDT",
    ]);
    expect(sortEntries(entries, quotes, { column: "symbol", direction: "asc" })[0]).toBe("AAAUSDT");
    expect(sortEntries(entries, quotes, null)).toEqual(entries);
  });
  it("sorts by flag colour", () => {
    const flags = { BBBUSDT: "red", AAAUSDT: "blue" } as const;
    expect(sortEntries(entries, quotes, { column: "flag", direction: "asc" }, flags).slice(0, 2)).toEqual(["BBBUSDT", "AAAUSDT"]);
  });
  it("computes derived column values", () => {
    expect(columnValue("quoteVolume", quotes.AAAUSDT)).toBeNull();
    expect(columnValue("range", quotes.AAAUSDT)).toBeCloseTo(0.5, 5);
    expect(columnValue("last", undefined)).toBeNull();
  });
  it("exports CSV with quoting and flags", () => {
    const csv = watchlistCsv(["AAAUSDT", makeSection("A, B")], quotes, { AAAUSDT: "green" });
    const [header, row, section] = csv.split("\r\n");
    expect(header).toContain("change_percent");
    expect(row.startsWith("AAAUSDT,10,")).toBe(true);
    expect(row.split(",")[7]).toBe("green");
    expect(header).toContain("range_resolution");
    expect(section).toBe('"###A, B"');
  });
});

describe("watchlist store", () => {
  beforeEach(() => {
    useWatchlistStore.setState({
      lists: [{ id: "a", name: "A", symbols: ["BTCUSDT"] }, { id: "b", name: "B", symbols: [] }],
      activeId: "a",
      sort: null,
    });
  });
  it.each([false, true])("leaves both lists intact if the entire selection cannot fit (copy=%s)", copy => {
    const store = useWatchlistStore.getState();
    store.addSymbols(["ETHUSDT"]);
    store.setFlag("BTCUSDT", "red");
    store.addSymbols(Array.from({ length: MAX_LIST_SYMBOLS - 1 }, (_, i) => `SYM${i}USDT`), "b");
    const before = useWatchlistStore.getState().lists;
    store.moveSymbols(["BTCUSDT", "ETHUSDT"], "b", copy);
    expect(useWatchlistStore.getState().lists).toBe(before);
  });
  it("counts section rows toward the workspace limit and accepts the last free slot", () => {
    const rows = Array.from({ length: 1099 }, (_, i) => makeSection(String(i)));
    useWatchlistStore.setState({ lists: [
      { id: "a", name: "A", symbols: ["BTCUSDT", "ETHUSDT"] },
      { id: "b", name: "B", symbols: rows },
    ] });
    const store = useWatchlistStore.getState();
    expect(store.moveSymbols(["BTCUSDT"], "b")).toBe("ok");
    expect(store.moveSymbols(["ETHUSDT"], "b")).toBe("full");
    expect(store.addSymbols(["ETHUSDT"], "b")).toBe(0);
    expect(useWatchlistStore.getState().lists[0].symbols).toEqual(["ETHUSDT"]);
  });
  it("does not remove symbols when the destination has disappeared", () => {
    useWatchlistStore.getState().moveSymbols(["BTCUSDT"], "gone");
    expect(useWatchlistStore.getState().lists[0].symbols).toEqual(["BTCUSDT"]);
  });
  it("transfers flags, respects destination flags and ignores stale selections", () => {
    const store = useWatchlistStore.getState();
    store.addSymbols(["ETHUSDT"]);
    store.setFlag("BTCUSDT", "red");
    store.setFlag("ETHUSDT", "blue");
    store.moveSymbols(["BTCUSDT"], "b", true);
    expect(useWatchlistStore.getState().lists[1].flags).toEqual({ BTCUSDT: "red" });
    expect(useWatchlistStore.getState().lists[0].flags?.BTCUSDT).toBe("red");
    store.select("b");
    store.setFlag("BTCUSDT", "green");
    store.select("a");
    store.moveSymbols(["BTCUSDT", "ETHUSDT", "ETHUSDT", "MISSING"], "b");
    const [source, target] = useWatchlistStore.getState().lists;
    expect(target.symbols).toEqual(["BTCUSDT", "ETHUSDT"]);
    expect(target.flags).toEqual({ BTCUSDT: "green", ETHUSDT: "blue" });
    expect(source.symbols).toEqual([]);
    expect(source.flags).toEqual({});
  });
  it("keeps the original list and flags on an unusable replacement", () => {
    const store = useWatchlistStore.getState();
    store.setFlag("BTCUSDT", "red");
    const before = useWatchlistStore.getState().lists;
    expect(store.importText("###Only\n???", { mode: "replace" }).added).toBe(0);
    expect(useWatchlistStore.getState().lists).toBe(before);
    store.importText("ETH,BTC", { mode: "replace" });
    expect(useWatchlistStore.getState().lists[0].flags).toEqual({ BTCUSDT: "red" });
  });
  it("counts only additions and never appends an orphan section", () => {
    const store = useWatchlistStore.getState();
    expect(store.importText("###Old\nBTC", { mode: "append" }).added).toBe(0);
    expect(store.importText("BTC,ETH,ETH", { mode: "append" }).added).toBe(1);
    expect(useWatchlistStore.getState().lists[0].symbols).toEqual(["BTCUSDT", "ETHUSDT"]);
    store.addSymbols(Array.from({ length: MAX_LIST_SYMBOLS - 2 }, (_, i) => `S${i}USDT`));
    expect(store.importText("SOL", { mode: "append" })).toMatchObject({ added: 0, truncated: true });
  });
  it("respects the serialized row budget when importing sections", () => {
    const rows = Array.from({ length: 1099 }, (_, i) => makeSection(String(i)));
    useWatchlistStore.setState({ lists: [{ id: "a", name: "A", symbols: rows }] });
    const store = useWatchlistStore.getState();
    expect(store.importText("ETH\n###More\nSOL", { mode: "append" })).toMatchObject({ added: 1, truncated: true });
    expect(useWatchlistStore.getState().lists[0].symbols).toEqual([...rows, "ETHUSDT"]);
  });
  it("reports zero additions at the list limit", () => {
    const lists = Array.from({ length: MAX_LISTS }, (_, i) => ({ id: String(i), name: "Test", symbols: [] }));
    useWatchlistStore.setState({ lists, activeId: "0" });
    expect(useWatchlistStore.getState().importText("ETH", { mode: "new" }).added).toBe(0);
    expect(useWatchlistStore.getState().lists).toBe(lists);
  });
  it("restores exported colors without overriding personal colors or importing unknown flags", () => {
    const store = useWatchlistStore.getState();
    store.setFlag("BTCUSDT", "red");
    const csv = watchlistCsv(["BTCUSDT", "IEX:AAPL"], {}, { BTCUSDT: "blue", "IEX:AAPL": "green" });
    store.importText(csv, { mode: "replace" });
    expect(useWatchlistStore.getState().lists[0].flags).toEqual({ BTCUSDT: "red", "IEX:AAPL": "green" });
    store.importText(csv, { mode: "new" });
    expect(useWatchlistStore.getState().lists.at(-1)?.flags).toEqual({ BTCUSDT: "blue", "IEX:AAPL": "green" });
    store.importText("symbol,flag\nETH,pink\nSOL,orange\nBTC,purple", { mode: "append" });
    expect(useWatchlistStore.getState().lists.at(-1)?.flags).toEqual({ BTCUSDT: "blue", "IEX:AAPL": "green", SOLUSDT: "orange" });
  });
  it("creates the preset with unique chartable US listings and benchmark futures", () => {
    useWatchlistStore.getState().openLiquidMarkets();
    const { activeId, lists } = useWatchlistStore.getState();
    const preset = lists.find(list => list.id === LIQUID_MARKETS_ID)!;
    const symbols = preset.symbols.filter(entry => !isSection(entry));
    expect(activeId).toBe(LIQUID_MARKETS_ID);
    expect(symbols).toHaveLength(90);
    expect(new Set(symbols).size).toBe(symbols.length);
    expect(symbols.every(isSymbolId)).toBe(true);
    const expectedVenues = {
      "YF:NVDA": "NASDAQ", "YF:AMD": "NASDAQ", "YF:JPM": "NYSE", "YF:SPY": "NYSE Arca",
      "YF:CL=F": "NYMEX", "YF:GC=F": "COMEX", "YF:SI=F": "COMEX",
    };
    for (const [symbol, venue] of Object.entries(expectedVenues)) {
      expect(symbols).toContain(symbol);
      expect(liquidMarketListing(symbol)?.exchange).toBe(venue);
    }
  });
  it("caps lists at the Premium size and reports the overflow", () => {
    const text = Array.from({ length: MAX_LIST_SYMBOLS + 50 }, (_, i) => `T${i.toString(36).toUpperCase().padStart(4, "0")}USDT`).join("\n");
    const result = useWatchlistStore.getState().importText(text, { mode: "replace" });
    expect(result.added).toBe(MAX_LIST_SYMBOLS);
    expect(result.truncated).toBe(true);
    const list = useWatchlistStore.getState().lists[0];
    expect(list.symbols).toHaveLength(MAX_LIST_SYMBOLS);
    expect(useWatchlistStore.getState().addSymbols(["EXTRAUSDT"])).toBe(0);
  });
  it("appends without duplicates, creates new lists and moves symbols", () => {
    const store = useWatchlistStore.getState();
    store.importText("BTCUSDT\nETHUSDT", { mode: "append" });
    expect(useWatchlistStore.getState().lists[0].symbols).toEqual(["BTCUSDT", "ETHUSDT"]);
    store.importText("SOLUSDT", { mode: "new", name: "Third" });
    expect(useWatchlistStore.getState().lists.at(-1)).toMatchObject({ name: "Third", symbols: ["SOLUSDT"] });
    useWatchlistStore.getState().select("a");
    useWatchlistStore.getState().moveSymbols(["ETHUSDT"], "b");
    expect(useWatchlistStore.getState().lists[1].symbols).toEqual(["ETHUSDT"]);
    expect(useWatchlistStore.getState().lists[0].symbols).toEqual(["BTCUSDT"]);
    useWatchlistStore.getState().moveSymbols(["BTCUSDT"], "b", true);
    expect(useWatchlistStore.getState().lists[0].symbols).toEqual(["BTCUSDT"]);
    expect(useWatchlistStore.getState().lists[1].symbols).toContain("BTCUSDT");
  });
  it("flags symbols and forgets flags with the symbol", () => {
    const store = useWatchlistStore.getState();
    store.setFlag("BTCUSDT", "red");
    expect(useWatchlistStore.getState().lists[0].flags).toEqual({ BTCUSDT: "red" });
    store.removeSymbol("BTCUSDT");
    expect(useWatchlistStore.getState().lists[0].flags).toEqual({});
  });
  it("routes stocks to Binance -> Hyperliquid -> Bybit and indices/commodities to Hyperliquid while guarding crypto collisions", () => {
    useWatchlistStore.setState({
      lists: [
        {
          id: "mix",
          name: "Mixed",
          symbols: [
            makeSection("Krypto"),
            "BTCUSDT",
            makeSection("Aktien"),
            "YF:AAPL",
            "YF:NVDA",
            "YF:AMD",
            "YF:CAT",
            "YF:JPM",
            makeSection("Indizes & Rohstoffe"),
            "YF:SPY",
            "YF:QQQ",
            "YF:CL=F",
            "YF:GC=F",
          ],
          flags: { "YF:NVDA": "green", "YF:GC=F": "orange" },
        },
      ],
      activeId: "mix",
    });

    const changed = useWatchlistStore.getState().applyVenueResolution("mix", {
      binance: [
        { symbol: "AAPLUSDT", base: "AAPL", name: "Apple", category: "Other" },
        // Crypto meme coin colliding with Caterpillar ticker must be ignored
        { symbol: "CATUSDT", base: "CAT", name: "Simon's Cat", category: "Meme" },
      ],
      hyperliquid: [
        { coin: "xyz:NVDA", symbol: "HL:xyz:NVDA", name: "NVDA", dex: "xyz", dexName: "XYZ", volume: 50_000_000 },
        { coin: "flx:NVDA", symbol: "HL:flx:NVDA", name: "NVDA", dex: "flx", dexName: "FLX", volume: 5_000_000 },
        // Main crypto dex coin must never hijack an equity ticker
        { coin: "CAT", symbol: "HL:CAT", name: "CAT", dex: "", dexName: "", volume: 90_000_000 },
        { coin: "xyz:SP500", symbol: "HL:xyz:SP500", name: "SP500", dex: "xyz", dexName: "XYZ", volume: 40_000_000 },
        { coin: "xyz:XYZ100", symbol: "HL:xyz:XYZ100", name: "XYZ100", dex: "xyz", dexName: "XYZ", volume: 60_000_000 },
        { coin: "xyz:CL", symbol: "HL:xyz:CL", name: "CL", dex: "xyz", dexName: "XYZ", volume: 25_000_000 },
        { coin: "xyz:GOLD", symbol: "HL:xyz:GOLD", name: "GOLD", dex: "xyz", dexName: "XYZ", volume: 35_000_000 },
      ],
      bybit: [
        { category: "linear", ticker: { pair: "AMDUSDT", turnover: 15_000_000 } },
        { category: "linear", ticker: { pair: "NVDAUSDT", turnover: 80_000_000 } },
        { category: "linear", ticker: { pair: "CATUSDT", turnover: 20_000_000 } },
      ],
    });

    expect(changed).toBe(7);
    const updated = useWatchlistStore.getState().lists[0];
    expect(updated.symbols).toEqual([
      makeSection("Krypto"),
      "BTCUSDT",
      makeSection("Aktien"),
      "AAPLUSDT", // Binance first for stocks
      "HL:xyz:NVDA", // Hyperliquid second (ahead of Bybit even with lower volume)
      "BYBIT:LINEAR:AMDUSDT", // Bybit third
      "YF:CAT", // Collision guarded -> stays Yahoo
      "YF:JPM", // Unlisted -> stays Yahoo fallback
      makeSection("Indizes & Rohstoffe"),
      "HL:xyz:SP500", // Index -> Hyperliquid
      "HL:xyz:XYZ100", // Index -> Hyperliquid
      "HL:xyz:CL", // Commodity -> Hyperliquid
      "HL:xyz:GOLD", // Commodity -> Hyperliquid
    ]);
    expect(updated.flags).toEqual({ "HL:xyz:NVDA": "green", "HL:xyz:GOLD": "orange" });
    expect(liquidMarketListing("HL:xyz:NVDA")).toMatchObject({ name: "Nvidia", exchange: "Hyperliquid · XYZ", delayed: false });
    expect(liquidMarketListing("HL:xyz:GOLD")).toMatchObject({ name: "Gold", exchange: "Hyperliquid · XYZ", delayed: false });
  });
  it("round-trips large lists through workspace validation", () => {
    const symbols = Array.from({ length: 1000 }, (_, i) => `T${i}USDT`);
    const data = {
      version: 1,
      chart: { state: { symbol: "BTCUSDT", timeframe: "15m", chartType: "candles", feedMode: "auto", indicators: [], drawings: {}, pineLibraries: {} } },
      watchlists: { state: { lists: [{ id: "a", name: "Big", symbols: [...symbols, "###Section"], flags: { T1USDT: "red" } }], activeId: "a" } },
      alerts: { state: { alerts: [], logs: [] } },
    };
    expect(() => parseWorkspace(JSON.stringify(data))).not.toThrow();
    data.watchlists.state.lists[0].flags = { T1USDT: "pink" } as never;
    expect(() => parseWorkspace(JSON.stringify(data))).toThrow(/Invalid watchlist/);
  });
});

it("keeps copies of long watchlist names distinguishable within the workspace limit", () => {
  const name = "A".repeat(40);
  useWatchlistStore.setState({ lists: [{ id: "a", name, symbols: ["BTCUSDT"] }], activeId: "a" });
  const store = useWatchlistStore.getState();
  store.duplicate("a");
  store.duplicate("a");
  const names = useWatchlistStore.getState().lists.map(list => list.name);
  expect(names).toEqual([name, "A".repeat(35) + " copy", "A".repeat(33) + " copy 2"]);
});

describe("watchlist section management", () => {
  beforeEach(() => {
    useWatchlistStore.setState({
      lists: [
        {
          id: "sec",
          name: "Sections",
          symbols: ["BTCUSDT", "###Tech", "YF:NVDA", "###Crypto", "ETHUSDT"],
        },
      ],
      activeId: "sec",
      sort: null,
    });
  });

  it("inserts new symbols at the end of the targeted section and falls back to list end on invalid index", () => {
    const store = useWatchlistStore.getState();
    expect(store.addSymbols(["YF:AMD", "YF:NVDA"], undefined, 1)).toBe(1);
    expect(useWatchlistStore.getState().lists[0].symbols).toEqual([
      "BTCUSDT",
      "###Tech",
      "YF:NVDA",
      "YF:AMD",
      "###Crypto",
      "ETHUSDT",
    ]);

    // Invalid sectionIndex (points at symbol or out-of-bounds) appends at end
    expect(useWatchlistStore.getState().addSymbols(["SOLUSDT"], undefined, 2)).toBe(1);
    expect(useWatchlistStore.getState().addSymbols(["AVAXUSDT"], undefined, 99)).toBe(1);
    expect(useWatchlistStore.getState().lists[0].symbols.slice(-2)).toEqual(["SOLUSDT", "AVAXUSDT"]);
  });

  it("renames a section by validated index + heading even when duplicate section names exist", () => {
    useWatchlistStore.setState({
      lists: [{ id: "sec", name: "Dupes", symbols: ["###Watch", "BTCUSDT", "###Watch", "ETHUSDT"] }],
      activeId: "sec",
    });
    const store = useWatchlistStore.getState();
    store.renameSection(2, "###Watch", "Altcoins");
    expect(useWatchlistStore.getState().lists[0].symbols).toEqual([
      "###Watch",
      "BTCUSDT",
      "###Altcoins",
      "ETHUSDT",
    ]);

    // Mismatched heading or non-section index is a no-op
    const before = useWatchlistStore.getState().lists[0].symbols;
    useWatchlistStore.getState().renameSection(0, "###Wrong", "Nope");
    useWatchlistStore.getState().renameSection(1, "BTCUSDT", "Nope");
    expect(useWatchlistStore.getState().lists[0].symbols).toBe(before);
  });

  it("moves a symbol to the end of a target section and no-ops when already inside or invalid", () => {
    const store = useWatchlistStore.getState();
    // Move from before the section into ###Tech
    store.moveSymbolToSection("BTCUSDT", 1);
    expect(useWatchlistStore.getState().lists[0].symbols).toEqual([
      "###Tech",
      "YF:NVDA",
      "BTCUSDT",
      "###Crypto",
      "ETHUSDT",
    ]);

    // Move from after the section into ###Tech
    useWatchlistStore.getState().moveSymbolToSection("ETHUSDT", 0);
    expect(useWatchlistStore.getState().lists[0].symbols).toEqual([
      "###Tech",
      "YF:NVDA",
      "BTCUSDT",
      "ETHUSDT",
      "###Crypto",
    ]);

    // No-op when already inside target section or invalid target
    const snapshot = useWatchlistStore.getState().lists[0].symbols;
    useWatchlistStore.getState().moveSymbolToSection("BTCUSDT", 0);
    useWatchlistStore.getState().moveSymbolToSection("BTCUSDT", 1);
    useWatchlistStore.getState().moveSymbolToSection("###Tech", 4);
    expect(useWatchlistStore.getState().lists[0].symbols).toBe(snapshot);
  });
});

