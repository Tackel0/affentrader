// @vitest-environment jsdom
import { Profiler, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { typeToSearch } from "@/lib/chart/typeToSearch";
import { MarketConnections } from "@/components/MarketConnections";
import { SymbolSearch } from "@/components/SymbolSearch";
import { SYMBOLS } from "@/lib/symbols";
import { useChartStore } from "@/stores/useChartStore";
import { useWatchlistStore } from "@/stores/useWatchlistStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { useAlpacaStore } from "@/stores/useAlpacaStore";
import { useTwelveDataStore } from "@/stores/useTwelveDataStore";
import type { Quote } from "@/types/trading";

const { renderBadge, loadCatalog, loadBybit, loadHyperliquid, yahooSearch, yahooQuotes, snapshot } = vi.hoisted(() => ({
  renderBadge: vi.fn(), loadCatalog: vi.fn(), loadBybit: vi.fn(async () => [] as unknown[]),
  loadHyperliquid: vi.fn(async () => [] as unknown[]), yahooSearch: vi.fn(async (_q?: string) => [] as unknown[]),
  yahooQuotes: vi.fn(async (_tickers?: string[]) => ({} as Record<string, { price: number; previous: number; high: number; low: number; time: number }>)),
  snapshot: vi.fn(async () => ({ binance: new Map(), kraken: new Map() })),
}));
vi.mock("@/hooks/useSymbolCatalog", () => ({ loadSymbolCatalog: loadCatalog }));
vi.mock("@/hooks/useHyperliquidCatalog", () => ({ hyperliquidCatalog: loadHyperliquid }));
vi.mock("@/lib/market/bybitClient", () => ({ loadBybitCatalog: loadBybit }));
vi.mock("@/lib/market/yahooClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/market/yahooClient")>()),
  yahooSearch,
  yahooQuotes,
}));
vi.mock("@/lib/market/searchMarketSnapshots", () => ({ searchMarketSnapshots: snapshot }));
vi.mock("@/components/SymbolVenueSwitcher", () => ({
  CurrentAssetVenuesStrip: () => null,
}));
vi.mock("@/components/ui", () => ({
  Modal: ({ children, title, headerAction, onClose, initialFocusSelector }: { headerAction?: ReactNode; children: ReactNode; title: string; onClose?: () => void; initialFocusSelector?: string }) => (
    <section aria-label={title} data-initial-focus={initialFocusSelector ?? ""}>
      {headerAction}
      {onClose ? <button type="button" aria-label="Close modal" onClick={onClose} /> : null}
      {children}
    </section>
  ),
  AssetBadge: ({ symbol }: { symbol: string }) => {
    renderBadge(symbol);
    return null;
  },
}));

const initialChart = useChartStore.getState();
const initialWatchlist = useWatchlistStore.getState();
const kraken = "KRK:BTC/USD";

afterEach(() => {
  cleanup();
  useChartStore.setState(initialChart);
  useWatchlistStore.setState(initialWatchlist);
  useWorkspaceStore.getState().resetSearchPreferences();
  useAlpacaStore.getState().disconnect();
  useTwelveDataStore.getState().disconnect();
  try { localStorage.removeItem("affentrader-hide-crypto-stocks"); } catch { /* ignore */ }
  vi.clearAllMocks();
});

function quote(symbol: string, price: number, time = 1): Quote {
  return {
    symbol, price, previous: price, change: 0, changePercent: 0,
    high: price, low: price, volume: 0, history: [price], time, simulated: false,
  };
}

it("isolates live price updates from the closed dialog and from labels in open results", async () => {
  loadCatalog.mockResolvedValue(SYMBOLS);
  useChartStore.setState({ searchOpen: false, searchTarget: "chart", quotes: {} });
  const commits = vi.fn();
  const { container } = render(<Profiler id="search" onRender={commits}><SymbolSearch /></Profiler>);
  const updateQuote = (symbol: string, price: number, time?: number) => {
    act(() => useChartStore.setState(state => ({ quotes: { ...state.quotes, [symbol]: quote(symbol, price, time) } })));
  };
  const krakenRow = () => [...container.querySelectorAll(".symbol-result")]
    .find(row => row.textContent?.includes("BTC / USD") && row.textContent.includes("Kraken"));

  updateQuote(kraken, 500);
  expect(commits).toHaveBeenCalledOnce();
  expect(loadCatalog).not.toHaveBeenCalled();
  await act(async () => useChartStore.setState({ searchOpen: true }));
  expect(krakenRow()?.querySelector(".mono")?.textContent).toBe("500.00");
  expect(renderBadge).toHaveBeenCalled();
  commits.mockClear();
  renderBadge.mockClear();

  updateQuote("HL:BTC", 999);
  updateQuote(kraken, 500, 2);
  expect(commits).not.toHaveBeenCalled();
  updateQuote(kraken, 501, 3);
  expect(krakenRow()?.querySelector(".mono")?.textContent).toBe("501.00");
  expect(commits).toHaveBeenCalledOnce();
  expect(renderBadge).not.toHaveBeenCalled();

  fireEvent.click(krakenRow()!);
  expect(useChartStore.getState()).toMatchObject({ symbol: kraken, searchOpen: false });
  commits.mockClear();
  updateQuote(kraken, 502);
  expect(commits).not.toHaveBeenCalled();
});

it("updates watchlist membership without closing the search", async () => {
  loadCatalog.mockResolvedValue(SYMBOLS);
  useWatchlistStore.setState({ activeId: "active", lists: [{ id: "active", name: "Active", symbols: [] }] });
  useChartStore.setState({ searchOpen: true, searchTarget: "watchlist" });
  const { container } = render(<SymbolSearch />);
  await act(async () => {});
  const row = [...container.querySelectorAll(".symbol-result")]
    .find(item => item.textContent?.includes("BTC / USD") && item.textContent.includes("Kraken"))!;
  expect(row.querySelector(".lucide-plus")).not.toBeNull();
  fireEvent.click(row);
  expect(useWatchlistStore.getState().lists[0].symbols).toEqual([kraken]);
  expect(row.querySelector(".lucide-check")).not.toBeNull();
  expect(useChartStore.getState().searchOpen).toBe(true);
});

it("ranks TSLA by turnover by default and supports filtering & reordering", async () => {
  loadCatalog.mockResolvedValue(SYMBOLS);
  loadHyperliquid.mockResolvedValue([
    { symbol: "HL:xyz:TSLA", name: "TSLA", dex: "xyz", dexName: "XYZ", volume: 30_000_000, mark: 430 },
    { symbol: "HL:other:TSLA", name: "TSLA", dex: "other", dexName: "Other", volume: 900_000, mark: 431 },
  ]);
  loadBybit.mockResolvedValue([{ category: "linear", ticker: { pair: "TSLAUSDT", turnover: 45_000_000, price: 432 } }]);
  yahooSearch.mockResolvedValue([{ symbol: "TSLA", name: "Tesla, Inc.", exchange: "NASDAQ", type: "stock" }]);
  useChartStore.setState({ searchOpen: true, searchTarget: "chart" });
  const { container, getByRole } = render(<SymbolSearch />);
  expect(getByRole("tab", { name: "Alle" }).getAttribute("aria-selected")).toBe("true");
  fireEvent.change(getByRole("textbox", { name: "Symbole suchen" }), { target: { value: "TSLA" } });
  const rows = () => [...container.querySelectorAll(".symbol-result")];
  await waitFor(() => expect(rows()).toHaveLength(4));
  expect(rows().map(row => row.querySelector(".result-exchange")?.textContent)).toEqual([
    "Bybit · Perp · Live · $45M / 24h",
    "Hyperliquid · XYZ · Perp · Live · $30M / 24h",
    "Hyperliquid · Other · Perp · Live · $900K / 24h",
    "NASDAQ · Twelve Data · API-Key",
  ]);

  // Open exchange filter & priority controls, pin Hyperliquid ahead of the higher turnover venue, and hide Twelve Data
  fireEvent.click(container.querySelector(".search-venue-toggle")!);
  fireEvent.click(getByRole("button", { name: "Hyperliquid nach oben" }));
  await waitFor(() =>
    expect(rows().map(row => row.querySelector(".result-exchange")?.textContent)).toEqual([
      "Hyperliquid · XYZ · Perp · Live · $30M / 24h",
      "Hyperliquid · Other · Perp · Live · $900K / 24h",
      "Bybit · Perp · Live · $45M / 24h",
      "NASDAQ · Twelve Data · API-Key",
    ]),
  );

  fireEvent.click(getByRole("button", { name: "Twelve Data" }));
  await waitFor(() => expect(rows()).toHaveLength(3));
  expect(rows().some(row => row.textContent?.includes("Twelve Data"))).toBe(false);

  fireEvent.keyDown(getByRole("textbox", { name: "Symbole suchen" }), { key: "Enter" });
  expect(useChartStore.getState()).toMatchObject({ symbol: "HL:xyz:TSLA", searchOpen: false });
});

it("finds Binance Alphabet by issuer and selects the real B-token pair on Enter", async () => {
  loadCatalog.mockResolvedValue([{ symbol: "GOOGLBUSDT", base: "GOOGLB", name: "GOOGLB", category: "All" }]);
  snapshot.mockResolvedValue({ binance: new Map([["GOOGLBUSDT", { price: 250, turnover: 20e6 }]]), kraken: new Map() });
  loadHyperliquid.mockResolvedValue([{ symbol: "HL:xyz:GOOGL", name: "GOOGL", dex: "xyz", dexName: "XYZ", volume: 1e6 }]);
  useChartStore.setState({ searchOpen: true, searchTarget: "chart" });
  const { container, getByRole } = render(<SymbolSearch />);
  const input = getByRole("textbox", { name: "Symbole suchen" });
  fireEvent.change(input, { target: { value: "GOOGL" } });
  await waitFor(() => expect(container.textContent).toContain("Hyperliquid"));
  expect(container.querySelector(".highlighted")?.textContent).toContain("GOOGLB");
  fireEvent.change(input, { target: { value: "Alphabet" } });
  expect(container.querySelector(".highlighted")?.textContent).toContain("Binance");
  fireEvent.keyDown(input, { key: "Enter" });
  expect(useChartStore.getState().symbol).toBe("GOOGLBUSDT");
});

it("buffers rapid chart typing and clears the seed on close", async () => {
  loadCatalog.mockResolvedValue(SYMBOLS);
  useChartStore.setState({ searchOpen: false, drawing: "cursor" });
  window.addEventListener("keydown", typeToSearch);
  try {
    for (const key of "GOOGL") fireEvent.keyDown(document.body, { key });
    expect(useChartStore.getState().searchSeed).toBe("GOOGL");
    const { getByRole } = render(<SymbolSearch />);
    await act(async () => {});
    const input = getByRole("textbox", { name: "Symbole suchen" }) as HTMLInputElement;
    expect(input.value).toBe("GOOGL");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(useChartStore.getState().searchSeed).toBeUndefined();
  } finally { window.removeEventListener("keydown", typeToSearch); }
});

it("leaves shortcuts, drawing tools and modal editing alone", () => {
  useChartStore.setState({ searchOpen: false, drawing: "cursor" });
  const { getByRole } = render(<div className="chart-grid"><input /></div>);
  window.addEventListener("keydown", typeToSearch);
  try {
    fireEvent.keyDown(getByRole("textbox"), { key: "t" });
    fireEvent.keyDown(document.body, { key: "t", altKey: true });
    fireEvent.keyDown(document.body, { key: "t", isComposing: true });
    useChartStore.setState({ drawing: "trendline" });
    fireEvent.keyDown(document.body, { key: "t" });
    useChartStore.setState({ drawing: "cursor" });
    render(<div role="dialog" />);
    fireEvent.keyDown(document.body, { key: "t" });
    expect(useChartStore.getState().searchOpen).toBe(false);
  } finally { window.removeEventListener("keydown", typeToSearch); }
});

it("keeps searching until a slow Bybit catalog has settled", async () => {
  loadCatalog.mockResolvedValueOnce([]);
  let finish!: (rows: unknown[]) => void;
  loadBybit.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  useWorkspaceStore.getState().setSearchPreferences({ enabledExchanges: ["bybit"] });
  useChartStore.setState({ searchOpen: true, searchTarget: "chart" });
  const { container, getByRole } = render(<SymbolSearch />);
  fireEvent.change(getByRole("textbox", { name: "Symbole suchen" }), { target: { value: "ZXTEST" } });
  await waitFor(() => expect(loadBybit).toHaveBeenCalled());
  expect(container.querySelector(".empty-state")?.textContent).toContain("Suche läuft");
  await act(async () => finish([{ category: "linear", ticker: { pair: "ZXTESTUSDT", turnover: 10, price: 1 } }]));
  expect(container.querySelector(".highlighted")?.textContent).toContain("ZXTEST");
});

it("returns focus to the input after clearing a search", async () => {
  loadCatalog.mockResolvedValueOnce(SYMBOLS);
  useChartStore.setState({ searchOpen: true, searchTarget: "chart" });
  const { getByRole } = render(<SymbolSearch />);
  const input = getByRole("textbox", { name: "Symbole suchen" }) as HTMLInputElement;
  await act(async () => {});
  fireEvent.change(input, { target: { value: "ABC" } });
  const clear = getByRole("button", { name: "Suche leeren" });
  clear.focus();
  fireEvent.click(clear);
  expect(input.value).toBe("");
  expect(document.activeElement === input).toBe(true);
});

it("honours an explicit Binance prefix and the venue filter for Alphabet", async () => {
  loadCatalog.mockResolvedValueOnce([{ symbol: "GOOGLBUSDT", base: "GOOGLB", name: "GOOGLB", category: "All" }]);
  useChartStore.setState({ searchOpen: true, searchTarget: "chart" });
  const { container, getByRole } = render(<SymbolSearch />);
  await act(async () => {});
  const input = getByRole("textbox", { name: "Symbole suchen" });
  fireEvent.change(input, { target: { value: "binance:GOOGL" } });
  expect(container.querySelector(".highlighted")?.textContent).toContain("GOOGLB");
  act(() => useWorkspaceStore.getState().setSearchPreferences({ enabledExchanges: ["yahoo"] }));
  expect(container.querySelector(".symbol-result")).toBeNull();
});

it("switches venue while Hyperliquid is pending without leaking its error into Binance", async () => {
  loadCatalog.mockResolvedValueOnce(SYMBOLS);
  let fail!: (reason: Error) => void;
  loadHyperliquid.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
  useChartStore.setState({ searchOpen: true, searchTarget: "chart" });
  const before = useWorkspaceStore.getState().searchPreferences;
  const { container, getByRole } = render(<SymbolSearch />);
  const input = getByRole("textbox", { name: "Symbole suchen" });
  fireEvent.change(input, { target: { value: "hyperliquid:ZXTEST" } });
  await waitFor(() => expect(loadHyperliquid).toHaveBeenCalled());
  expect(container.querySelector(".empty-state")?.textContent).toContain("Suche läuft");
  fireEvent.change(input, { target: { value: "BINANCE: BTCUSDT" } });
  await act(async () => fail(new Error("timeout")));
  expect(container.textContent).not.toContain("Hyperliquid ist gerade nicht verfügbar");
  expect(container.querySelector(".highlighted")?.textContent).toContain("Binance");
  expect(useWorkspaceStore.getState().searchPreferences).toEqual(before);
});

it("buffers the exchange separator while loading the chart search", () => {
  useChartStore.setState({ searchOpen: false, drawing: "cursor" });
  window.addEventListener("keydown", typeToSearch);
  try {
    for (const key of "BINANCE:GOOGL") fireEvent.keyDown(document.body, { key });
    expect(useChartStore.getState().searchSeed).toBe("BINANCE:GOOGL");
  } finally { window.removeEventListener("keydown", typeToSearch); }
});

it("finds Alphabet by its Google alias and keeps the explicit quote currency ahead of turnover", async () => {
  loadCatalog.mockResolvedValueOnce([{ symbol: "GOOGLBUSDT", base: "GOOGLB", name: "GOOGLB", category: "All" }]);
  snapshot.mockResolvedValueOnce({ binance: new Map([["GOOGLBUSDT", { price: 250, turnover: 20e6 }]]), kraken: new Map() });
  loadBybit.mockResolvedValueOnce([{ category: "spot", ticker: { pair: "GOOGLUSDC", turnover: 100, price: 245 } }]);
  useChartStore.setState({ searchOpen: true, searchTarget: "chart" });
  const { container, getByRole } = render(<SymbolSearch />);
  const input = getByRole("textbox", { name: "Symbole suchen" });
  await act(async () => {});
  for (const value of ["Google", "binance:google", "BINANCE:Google/USDT"]) {
    fireEvent.change(input, { target: { value } });
    expect(container.querySelector(".highlighted")?.textContent).toContain("GOOGLB");
  }
  fireEvent.change(input, { target: { value: "BINANCE:GOOGL/USDC" } });
  expect(container.querySelector(".symbol-result")).toBeNull();
  fireEvent.change(input, { target: { value: "GOOGL/USDC" } });
  await waitFor(() => expect(container.querySelector(".highlighted")?.textContent).toContain("Bybit"));
  fireEvent.keyDown(input, { key: "Enter" });
  expect(useChartStore.getState().symbol).toBe("BYBIT:SPOT:GOOGLUSDC");
});

it("accepts Bybit watchlist identifiers without switching between spot and perpetuals", async () => {
  loadCatalog.mockResolvedValueOnce([]);
  loadBybit.mockResolvedValueOnce(["spot", "linear"].map(category => ({
    category, ticker: { pair: "BTCUSDT", turnover: category === "linear" ? 1e8 : 1e6, price: 90000 },
  })));
  useChartStore.setState({ searchOpen: true, searchTarget: "chart" });
  const { container, getByRole } = render(<SymbolSearch />);
  const input = getByRole("textbox", { name: "Symbole suchen" });
  fireEvent.change(input, { target: { value: "BYBIT:BTCUSDT" } });
  await waitFor(() => expect(container.querySelectorAll(".symbol-result")).toHaveLength(2));
  expect(container.querySelector(".highlighted")?.textContent).toContain("Perp");
  fireEvent.change(input, { target: { value: "bybit:linear:BTCUSDT" } });
  expect(container.querySelectorAll(".symbol-result")).toHaveLength(1);
  expect(container.querySelector(".highlighted")?.textContent).toContain("Perp");
  fireEvent.change(input, { target: { value: "BYBIT:SPOT:BTCUSDT" } });
  expect(container.querySelectorAll(".symbol-result")).toHaveLength(1);
  fireEvent.keyDown(input, { key: "Enter" });
  expect(useChartStore.getState().symbol).toBe("BYBIT:SPOT:BTCUSDT");
});

it.each([
  [["/", ..."1000PEPE/USDT"], "1000PEPE/USDT"],
  [[..."BINANCE:GOOX", "Backspace", ..."GL/USDT"], "BINANCE:GOOGL/USDT"],
  [["X", "Backspace", ..."3M Company"], "3M Company"],
  [[..."YF:EURUSD=X"], "YF:EURUSD=X"],
] as const)("keeps edits and separators while the chart search loads: %j", (keys, expected) => {
  useChartStore.setState({ searchOpen: false, drawing: "cursor" });
  window.addEventListener("keydown", typeToSearch);
  try {
    for (const key of keys) fireEvent.keyDown(document.body, { key });
    expect(useChartStore.getState()).toMatchObject({ searchOpen: true, searchTarget: "chart", searchSeed: expected });
  } finally { window.removeEventListener("keydown", typeToSearch); }
});

it("cancels a pending keyboard search without leaking the seed into the next search", () => {
  useChartStore.setState({ searchOpen: false, drawing: "cursor" });
  window.addEventListener("keydown", typeToSearch);
  try {
    fireEvent.keyDown(document.body, { key: "G" });
    expect(fireEvent.keyDown(document.body, { key: "Escape" })).toBe(false);
    expect(useChartStore.getState()).toMatchObject({ searchOpen: false, searchSeed: undefined });
    fireEvent.keyDown(document.body, { key: "B" });
    expect(useChartStore.getState().searchSeed).toBe("B");
  } finally { window.removeEventListener("keydown", typeToSearch); }
});

it.each(["symbols", "rows"])("stops offering additions at the watchlist limit for %s and recovers when space opens", async limit => {
  loadCatalog.mockResolvedValueOnce(SYMBOLS);
  const entries = Array.from({ length: limit === "symbols" ? 999 : 1099 }, (_, i) =>
    limit === "symbols" ? `TEST${i}USDT` : `###Section ${i}`);
  useWatchlistStore.setState({ activeId: "a", lists: [{ id: "a", name: "A", symbols: entries }] });
  useChartStore.setState({ searchOpen: true, searchTarget: "watchlist" });
  const { container, getByRole } = render(<SymbolSearch />);
  await act(async () => {});
  const input = getByRole("textbox", { name: "Symbole suchen" });
  fireEvent.change(input, { target: { value: "BINANCE:BTCUSDT" } });
  const row = container.querySelector<HTMLButtonElement>(".symbol-result.highlighted")!;
  fireEvent.click(row);
  expect(row.querySelector(".lucide-check")).not.toBeNull();
  expect(container.querySelector(".modal-footnote")?.textContent).toContain("Watchlist voll");
  fireEvent.change(input, { target: { value: "BINANCE:ETHUSDT" } });
  expect(container.querySelector(".symbol-result.highlighted")).toBeNull();
  expect(input.hasAttribute("aria-activedescendant")).toBe(false);
  const next = container.querySelector<HTMLButtonElement>(".symbol-result")!;
  expect(next.disabled).toBe(true);
  expect(next.querySelector(".lucide-plus")).toBeNull();
  const before = useWatchlistStore.getState().lists;
  fireEvent.keyDown(input, { key: "Enter" });
  expect(useWatchlistStore.getState().lists).toBe(before);
  act(() => useWatchlistStore.getState().removeSymbol("BTCUSDT"));
  expect(next.disabled).toBe(false);
  expect(container.querySelector(".symbol-result.highlighted")).toBe(next);
  expect(next.querySelector(".lucide-plus")).not.toBeNull();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(useWatchlistStore.getState().lists[0].symbols.at(-1)).toBe("ETHUSDT");
  expect(useChartStore.getState().searchOpen).toBe(true);
});

it("skips existing watchlist members with both arrows and clears selection when none are available", async () => {
  loadCatalog.mockResolvedValue(SYMBOLS);
  useWatchlistStore.setState({ activeId: "active", lists: [{ id: "active", name: "Active", symbols: [] }] });
  useChartStore.setState({ searchOpen: true, searchTarget: "watchlist" });
  const { container, getByLabelText } = render(<SymbolSearch />);
  await act(async () => {});
  const input = getByLabelText("Symbole suchen");
  const rows = container.querySelectorAll<HTMLButtonElement>(".symbol-result");
  const selected = () => container.querySelector(".symbol-result.highlighted");
  fireEvent.click(rows[0]);
  fireEvent.click(rows[2]);
  expect(selected()).toBe(rows[1]);
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(selected()).toBe(rows[3]);
  fireEvent.keyDown(input, { key: "ArrowUp" });
  expect(selected()).toBe(rows[1]);
  fireEvent.keyDown(input, { key: "Enter", repeat: true });
  expect(useWatchlistStore.getState().lists[0].symbols).toHaveLength(2);
  fireEvent.keyDown(input, { key: "Enter" });
  expect(rows[1].disabled).toBe(true);
  expect(selected()).toBe(rows[3]);
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(rows[4].disabled).toBe(true);
  expect(selected()).toBe(rows[5]);
  fireEvent.change(input, { target: { value: "kraken:BTC/USD" } });
  const only = container.querySelectorAll<HTMLButtonElement>(".symbol-result");
  expect(only).toHaveLength(1);
  if (!only[0].disabled) fireEvent.click(only[0]);
  expect(only[0].disabled).toBe(true);
  expect(selected()).toBeNull();
  expect(input.hasAttribute("aria-activedescendant")).toBe(false);
});

it.each([
  ["Aktien", "AAPL", "chart"],
  ["ETFs", "SPY", "watchlist"],
] as const)("uses the enabled equity source after reopening %s with Yahoo disabled", async (tab, ticker, target) => {
  loadCatalog.mockResolvedValue(SYMBOLS);
  useWorkspaceStore.getState().setSearchPreferences({ enabledExchanges: ["alpaca"] });
  useChartStore.setState({ searchOpen: true, searchTarget: target, searchSeed: ticker });
  const { container, getByRole } = render(<SymbolSearch />);
  fireEvent.click(getByRole("tab", { name: tab }));
  const feed = getByRole("combobox", { name: "Kursquelle" }) as HTMLSelectElement;
  expect(feed.value).toBe("iex");
  expect(feed.options[0].disabled).toBe(true);
  await waitFor(() => expect(container.querySelector(".result-exchange")?.textContent).toContain("IEX"));
  act(() => useWorkspaceStore.getState().setSearchPreferences({ enabledExchanges: ["yahoo"] }));
  expect(feed.value).toBe("yahoo");
  expect(container.querySelector(".result-exchange")?.textContent).toContain("Twelve Data");
});

it("temporarily follows the equity provider prefix without overwriting the selected feed", async () => {
  loadCatalog.mockResolvedValue(SYMBOLS);
  useChartStore.setState({ searchOpen: true, searchTarget: "chart" });
  const { container, getByRole } = render(<SymbolSearch />);
  fireEvent.click(getByRole("tab", { name: "Aktien" }));
  const feed = getByRole("combobox", { name: "Kursquelle" }) as HTMLSelectElement;
  fireEvent.change(feed, { target: { value: "sip" } });
  const input = getByRole("textbox", { name: "Symbole suchen" });
  fireEvent.change(input, { target: { value: "twelvedata:AAPL" } });
  expect(feed.value).toBe("yahoo");
  expect(container.querySelector(".result-exchange")?.textContent).toContain("Twelve Data");
  fireEvent.change(input, { target: { value: "AAPL" } });
  expect(feed.value).toBe("sip");
  expect(container.querySelector(".result-exchange")?.textContent).toContain("SIP");
  await act(async () => useWorkspaceStore.getState().setSearchPreferences({ enabledExchanges: ["binance"] }));
  expect(container.querySelector(".symbol-result")).toBeNull();
  expect(container.querySelector(".empty-state")?.textContent).toContain("Twelve Data oder Alpaca");
});

it.each(["wait", "edit", "arrow", "blur", "clear", "timeout", "manual", "repeat", "priority"])("handles Enter before Binance turnover arrives (%s)", async action => {
  let release!: (value: Awaited<ReturnType<typeof snapshot>>) => void;
  snapshot.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  loadCatalog.mockResolvedValueOnce([{ symbol: "GOOGLBUSDT", base: "GOOGLB", name: "GOOGLB", category: "All" }]);
  loadHyperliquid.mockResolvedValueOnce([{ symbol: "HL:xyz:GOOGL", name: "GOOGL", dex: "xyz", dexName: "XYZ", volume: 1e6 }]);
  useChartStore.setState({ searchOpen: true, searchTarget: "chart", symbol: "BTCUSDT" });
  const { container, getByRole } = render(<SymbolSearch />);
  const input = getByRole("textbox", { name: "Symbole suchen" });
  fireEvent.change(input, { target: { value: "GOOGL" } });
  await waitFor(() => expect(container.querySelector(".highlighted")?.textContent).toContain("Hyperliquid"));
  if (action === "manual") fireEvent.mouseMove(container.querySelector(".highlighted")!);
  if (action === "priority") {
    fireEvent.click(container.querySelector(".search-venue-toggle")!);
    fireEvent.click(getByRole("button", { name: "Hyperliquid nach oben" }));
  }
  fireEvent.keyDown(input, { key: "Enter" });
  if (action === "manual" || action === "priority") {
    expect(useChartStore.getState()).toMatchObject({ symbol: "HL:xyz:GOOGL", searchOpen: false });
    return;
  }
  if (action === "repeat") fireEvent.keyDown(input, { key: "Enter", repeat: true });
  expect(useChartStore.getState().symbol).toBe("BTCUSDT");
  if (action === "edit") fireEvent.change(input, { target: { value: "Apple" } });
  if (action === "arrow") fireEvent.keyDown(input, { key: "ArrowDown" });
  if (action === "blur") fireEvent.blur(input);
  if (action === "clear") fireEvent.click(getByRole("button", { name: "Suche leeren" }));
  if (action === "timeout") await waitFor(() => expect(useChartStore.getState().symbol).toBe("HL:xyz:GOOGL"));
  await act(async () => release({ binance: new Map([["GOOGLBUSDT", { price: 250, turnover: 20e6 }]]), kraken: new Map() }));
  const expected = (action === "wait" || action === "repeat") ? "GOOGLBUSDT" : action === "timeout" ? "HL:xyz:GOOGL" : "BTCUSDT";
  expect(useChartStore.getState().symbol).toBe(expected);
});

it("accepts Enter on an explicit Binance search before the catalog arrives", async () => {
  let release!: (rows: unknown[]) => void;
  loadCatalog.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  useChartStore.setState({ searchOpen: true, searchTarget: "chart", symbol: "BTCUSDT" });
  const { getByRole } = render(<SymbolSearch />);
  const input = getByRole("textbox", { name: "Symbole suchen" });
  fireEvent.change(input, { target: { value: "Binance:Alphabet" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(useChartStore.getState().symbol).toBe("BTCUSDT");
  await act(async () => release([{ symbol: "GOOGLBUSDT", base: "GOOGLB", name: "GOOGLB", category: "All" }]));
  expect(useChartStore.getState().symbol).toBe("GOOGLBUSDT");
});

it.each(["submit", "repeat", "edit", "cancel", "empty", "prefix", "expired"] as const)(
  "handles Enter pressed before the chart search mounts (%s)", async scenario => {
    const now = vi.spyOn(Date, "now");
    loadCatalog.mockResolvedValueOnce([{ symbol: "GOOGLBUSDT", base: "GOOGLB", name: "GOOGLB", category: "All" }]);
    useChartStore.setState({ searchOpen: false, drawing: "cursor", symbol: "BTCUSDT" });
    window.addEventListener("keydown", typeToSearch);
    try {
      const input = scenario === "empty" ? "/" : scenario === "prefix" ? "BINANCE:" : "BINANCE:GOOGL";
      for (const key of input) fireEvent.keyDown(document.body, { key });
      fireEvent.keyDown(document.body, { key: "Enter", repeat: scenario === "repeat" });
      if (scenario === "edit") fireEvent.keyDown(document.body, { key: "Backspace" });
      if (scenario === "cancel") {
        fireEvent.keyDown(document.body, { key: "Escape" });
        fireEvent.keyDown(document.body, { key: "B" });
      }
      if (scenario === "expired") now.mockReturnValue(Date.now() + 10_000);
      render(<SymbolSearch />);
      await act(async () => {});
      if (scenario === "submit") {
        expect(useChartStore.getState()).toMatchObject({ symbol: "GOOGLBUSDT", searchOpen: false });
        expect(useChartStore.getState().searchSeed).toBeUndefined();
      } else {
        expect(useChartStore.getState()).toMatchObject({ symbol: "BTCUSDT", searchOpen: true });
      }
    } finally {
      now.mockRestore();
      window.removeEventListener("keydown", typeToSearch);
    }
  },
);

it.each(["submit", "edit", "blur", "repeat", "watchlist"] as const)(
  "keeps an early Enter scoped to a pending Bybit chart query (%s)", async scenario => {
    loadCatalog.mockResolvedValueOnce([]);
    let finish!: (rows: unknown[]) => void;
    loadBybit.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const lists = useWatchlistStore.getState().lists;
    useChartStore.setState({ searchOpen: true, searchTarget: scenario === "watchlist" ? "watchlist" : "chart", symbol: "BTCUSDT" });
    const { getByRole } = render(<SymbolSearch />);
    const input = getByRole("textbox", { name: "Symbole suchen" });
    fireEvent.change(input, { target: { value: "bybit:ZXTEST" } });
    await waitFor(() => expect(loadBybit).toHaveBeenCalled());
    fireEvent.keyDown(input, { key: "Enter", repeat: scenario === "repeat" });
    if (scenario === "edit") fireEvent.change(input, { target: { value: "bybit:ZX" } });
    if (scenario === "blur") fireEvent.blur(input);
    await act(async () => finish([{ category: "linear", ticker: { pair: "ZXTESTUSDT", turnover: 10, price: 1 } }]));
    expect(useChartStore.getState()).toMatchObject(scenario === "submit"
      ? { symbol: "BYBIT:LINEAR:ZXTESTUSDT", searchOpen: false }
      : { symbol: "BTCUSDT", searchOpen: true });
    expect(useWatchlistStore.getState().lists).toEqual(lists);
  },
);

it.each(["automatic", "manual", "timeout", "lower", "priority"] as const)(
  "respects turnover when Enter precedes the last exchange response (%s)", async scenario => {
    let release!: (rows: unknown[]) => void;
    loadCatalog.mockResolvedValueOnce([]);
    loadBybit.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    loadHyperliquid.mockResolvedValueOnce([{ symbol: "HL:xyz:TSLA", name: "TSLA", dex: "xyz", dexName: "XYZ", volume: 30_000_000 }]);
    useChartStore.setState({ searchOpen: true, searchTarget: "chart", symbol: "BTCUSDT" });
    const { getByRole, container } = render(<SymbolSearch />);
    const input = getByRole("textbox", { name: "Symbole suchen" });
    fireEvent.change(input, { target: { value: "TSLA" } });
    await waitFor(() => expect(container.querySelector(".highlighted")?.textContent).toContain("Hyperliquid"));
    if (scenario === "manual") fireEvent.mouseMove(container.querySelector(".highlighted")!);
    if (scenario === "priority") {
      fireEvent.click(container.querySelector(".search-venue-toggle")!);
      fireEvent.click(getByRole("button", { name: "Hyperliquid nach oben" }));
    }
    fireEvent.keyDown(input, { key: "Enter" });
    const immediate = scenario === "manual" || scenario === "priority";
    expect(useChartStore.getState().symbol).toBe(immediate ? "HL:xyz:TSLA" : "BTCUSDT");
    if (scenario === "timeout") await waitFor(() => expect(useChartStore.getState().symbol).toBe("HL:xyz:TSLA"));
    await act(async () => release([{ category: "linear", ticker: {
      pair: "TSLAUSDT", turnover: scenario === "lower" ? 20_000_000 : 45_000_000, price: 432,
    } }]));
    expect(useChartStore.getState().symbol).toBe(scenario === "automatic" ? "BYBIT:LINEAR:TSLAUSDT" : "HL:xyz:TSLA");
  },
);

it.each(["fast", "twice", "already listed", "manual", "switch", "edit", "dismiss", "new query"] as const)(
  "adds the settled turnover leader only to the original watchlist (%s)", async scenario => {
    const winner = "BYBIT:LINEAR:TSLAUSDT", other = "HL:xyz:TSLA";
    let release!: (rows: unknown[]) => void;
    loadCatalog.mockResolvedValueOnce([]);
    loadBybit.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    loadHyperliquid.mockResolvedValueOnce([{ symbol: other, name: "TSLA", dex: "xyz", dexName: "XYZ", volume: 30_000_000 }]);
    const symbols = scenario === "already listed" ? [winner] : [];
    useWatchlistStore.setState({ activeId: "a", lists: [{ id: "a", name: "A", symbols }, { id: "b", name: "B", symbols: [] }] });
    useChartStore.setState({ searchOpen: true, searchTarget: "watchlist", symbol: "BTCUSDT" });
    const { getByRole, container } = render(<SymbolSearch />);
    const input = getByRole("textbox", { name: "Symbole suchen" });
    fireEvent.change(input, { target: { value: "TSLA" } });
    await waitFor(() => expect(container.querySelector(".highlighted")?.textContent).toContain("Hyperliquid"));
    if (scenario === "manual") fireEvent.mouseMove(container.querySelector(".highlighted")!);
    fireEvent.keyDown(input, { key: "Enter" });
    if (scenario === "twice") fireEvent.keyDown(input, { key: "Enter" });
    const read = () => useWatchlistStore.getState().lists.map(list => list.symbols);
    expect(read()).toEqual([scenario === "manual" ? [other] : symbols, []]);
    if (scenario === "switch") act(() => useWatchlistStore.setState({ activeId: "b" }));
    if (scenario === "edit") act(() => { useWatchlistStore.getState().addSymbol("ETHUSDT"); });
    if (scenario === "dismiss") fireEvent.blur(input);
    if (scenario === "new query") fireEvent.change(input, { target: { value: "BTC" } });
    await act(async () => release([{ category: "linear", ticker: { pair: "TSLAUSDT", turnover: 45_000_000, price: 432 } }]));
    const expected = scenario === "fast" || scenario === "twice" ? [winner] : scenario === "already listed" ? [winner, other]
      : scenario === "manual" ? [other] : scenario === "edit" ? ["ETHUSDT"] : [];
    expect(read()).toEqual([expected, []]);
    expect(useChartStore.getState()).toMatchObject({ searchOpen: true, symbol: "BTCUSDT" });
  },
);

it.each(["chart", "watchlist"] as const)("waits for competing Kraken turnover on fast %s Enter", async target => {
  let release!: (value: Awaited<ReturnType<typeof snapshot>>) => void;
  snapshot.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  loadCatalog.mockResolvedValueOnce([{ symbol: "BTCUSDT", base: "BTC", name: "Bitcoin", category: "All" }]);
  useWatchlistStore.setState({ activeId: "a", lists: [{ id: "a", name: "A", symbols: [] }] });
  useChartStore.setState({ searchOpen: true, searchTarget: target, symbol: "ETHUSDT" });
  const { getByRole, container } = render(<SymbolSearch />);
  const input = getByRole("textbox", { name: "Symbole suchen" });
  fireEvent.change(input, { target: { value: "BTC" } });
  await waitFor(() => expect(loadBybit).toHaveBeenCalled());
  await waitFor(() => expect(container.querySelector(".highlighted")?.textContent).toContain("Binance"));
  fireEvent.keyDown(input, { key: "Enter" });
  expect(useChartStore.getState().symbol).toBe("ETHUSDT");
  expect(useWatchlistStore.getState().lists[0].symbols).toEqual([]);
  await act(async () => release({
    binance: new Map([["BTCUSDT", { price: 80000, turnover: 15e6 }]]),
    kraken: new Map([["BTC/USD", { price: 80001, turnover: 45e6 }]]),
  }));
  expect(useChartStore.getState().symbol).toBe(target === "chart" ? kraken : "ETHUSDT");
  expect(useWatchlistStore.getState().lists[0].symbols).toEqual(target === "chart" ? [] : [kraken]);
});

it("finds all NVDA / NVIDIA stocks across Binance (*B), Hyperliquid, Bybit (*X & linear), Kraken, and Yahoo (incl. NVD.DE) regardless of ticker or company name query", async () => {
  loadCatalog.mockResolvedValue([
    ...SYMBOLS,
    { symbol: "NVDABUSDT", base: "NVDAB", name: "NVDAB", category: "Layer 1", seedPrice: 135, color: "#76b900" },
  ]);
  loadHyperliquid.mockResolvedValue([
    { symbol: "HL:xyz:NVDA", name: "NVDA", dex: "xyz", dexName: "XYZ", volume: 50_000_000, mark: 135 },
    { symbol: "HL:xyz:NVDL", name: "NVDL", dex: "xyz", dexName: "XYZ", volume: 18_000_000, mark: 68 },
  ]);
  loadBybit.mockResolvedValue([
    { category: "linear", ticker: { pair: "NVDAUSDT", turnover: 40_000_000, price: 135.2 } },
    { category: "spot", ticker: { pair: "NVDAXUSDT", turnover: 5_000_000, price: 135.1 } },
  ]);
  snapshot.mockResolvedValue({
    binance: new Map([["NVDABUSDT", { price: 135.3, turnover: 12_000_000 }]]),
    kraken: new Map([["NVDAX/USD", { price: 135.0, turnover: 2_000_000 }]]),
  });
  yahooSearch.mockImplementation(async (q = "") =>
    q.toLowerCase().includes("nvidia")
      ? [
          { symbol: "NVDA", name: "NVIDIA Corporation", exchange: "NASDAQ", type: "stock" },
          { symbol: "NVD.DE", name: "NVIDIA Corporation", exchange: "XETRA", type: "stock" },
        ]
      : [
          { symbol: "NVDA", name: "NVIDIA Corporation", exchange: "NASDAQ", type: "stock" },
          { symbol: "NVDL", name: "GraniteShares 2x Long NVDA Daily ETF", exchange: "NASDAQ", type: "etf" },
        ],
  );

  useChartStore.setState({ searchOpen: true, searchTarget: "chart" });
  const { container, getByRole } = render(<SymbolSearch />);
  const input = getByRole("textbox", { name: "Symbole suchen" });
  const textList = () => [...container.querySelectorAll(".symbol-result")].map((r) => r.textContent ?? "");

  // 1. Search by company name "nvidia" -> must surface Binance NVDAB, Hyperliquid, Bybit, Kraken, Yahoo NVDA & Xetra NVD.DE
  fireEvent.change(input, { target: { value: "nvidia" } });
  await waitFor(() => {
    const items = textList();
    expect(items.some((t) => t.includes("NVDAB") && t.includes("Binance · Tokenized"))).toBe(true);
    expect(items.some((t) => t.includes("Hyperliquid · XYZ"))).toBe(true);
    expect(items.some((t) => t.includes("Bybit · Perp"))).toBe(true);
    expect(items.some((t) => t.includes("Bybit · Tokenized"))).toBe(true);
    expect(items.some((t) => t.includes("Kraken · Tokenized"))).toBe(true);
    expect(items.some((t) => t.includes("NASDAQ · Twelve Data"))).toBe(true);
    expect(items.some((t) => t.includes("NVD.DE") && t.includes("XETRA"))).toBe(true);
    expect(items.some((t) => t.includes("Yahoo Finance"))).toBe(false);
    // Exact underlying NVDA on NASDAQ must rank above leveraged 2x ETF NVDL
    const nasdaqIdx = items.findIndex((t) => t.includes("NASDAQ · Twelve Data"));
    const nvdlIdx = items.findIndex((t) => t.includes("NVDL"));
    expect(nasdaqIdx).toBeGreaterThanOrEqual(0);
    expect(nvdlIdx).toBeGreaterThan(nasdaqIdx);
  });

  // 2. Search by ticker "nvda" -> must ALSO discover international Xetra NVD.DE + all tokenized venues
  fireEvent.change(input, { target: { value: "nvda" } });
  await waitFor(() => {
    const items = textList();
    expect(items.some((t) => t.includes("NVDAB") && t.includes("Binance · Tokenized"))).toBe(true);
    expect(items.some((t) => t.includes("Hyperliquid · XYZ"))).toBe(true);
    expect(items.some((t) => t.includes("Bybit · Tokenized"))).toBe(true);
    expect(items.some((t) => t.includes("Kraken · Tokenized"))).toBe(true);
    expect(items.some((t) => t.includes("NVD.DE") && t.includes("XETRA"))).toBe(true);
    const nasdaqIdx = items.findIndex((t) => t.includes("NASDAQ · Twelve Data"));
    const nvdlIdx = items.findIndex((t) => t.includes("NVDL"));
    expect(nasdaqIdx).toBeGreaterThanOrEqual(0);
    expect(nvdlIdx).toBeGreaterThan(nasdaqIdx);
  });
});

it("adds symbols directly into the targeted watchlist section and resets searchSectionIndex on close", async () => {
  loadCatalog.mockResolvedValue([
    { symbol: "BTCUSDT", base: "BTC", name: "Bitcoin", category: "Layer 1", seedPrice: 90000, color: "#f7931a" },
    { symbol: "SOLUSDT", base: "SOL", name: "Solana", category: "Layer 1", seedPrice: 200, color: "#14f195" },
    { symbol: "ETHUSDT", base: "ETH", name: "Ethereum", category: "Layer 1", seedPrice: 3200, color: "#627eea" },
  ]);
  useWatchlistStore.setState({
    activeId: "sec-search",
    lists: [
      {
        id: "sec-search",
        name: "My List",
        symbols: ["###Technologie", "BTCUSDT", "###Krypto 2", "ETHUSDT"],
      },
    ],
  });
  useChartStore.setState({ searchOpen: true, searchTarget: "watchlist", searchSectionIndex: 0 });
  const { getByRole } = render(<SymbolSearch />);

  expect(getByRole("region", { name: "Zu „Technologie“ hinzufügen" })).toBeTruthy();

  const input = getByRole("textbox", { name: "Symbole suchen" });
  fireEvent.change(input, { target: { value: "SOL" } });
  await waitFor(() => {
    const solButton = document.querySelector<HTMLButtonElement>(".symbol-result");
    expect(solButton?.textContent).toContain("SOL");
  });
  fireEvent.click(document.querySelector<HTMLButtonElement>(".symbol-result")!);

  expect(useWatchlistStore.getState().lists[0].symbols).toEqual([
    "###Technologie",
    "BTCUSDT",
    "SOLUSDT",
    "###Krypto 2",
    "ETHUSDT",
  ]);

  // Closing resets searchSectionIndex
  fireEvent.click(getByRole("button", { name: "Close modal" }));
  expect(useChartStore.getState().searchOpen).toBe(false);
  expect(useChartStore.getState().searchSectionIndex).toBeUndefined();
});

it("does not auto-focus the search input on touch devices unless opened with a keyboard seed", () => {
  loadCatalog.mockResolvedValue(SYMBOLS);
  const originalMatchMedia = window.matchMedia;
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === "(pointer: coarse)",
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
  try {
    useChartStore.setState({ searchOpen: true, searchTarget: "chart", searchSeed: undefined });
    const { getByRole, unmount } = render(<SymbolSearch />);
    expect(getByRole("region", { name: "Symbolsuche" }).getAttribute("data-initial-focus")).toBe("");
    unmount();

    useChartStore.setState({ searchOpen: true, searchTarget: "chart", searchSeed: "N" });
    const seeded = render(<SymbolSearch />);
    expect(seeded.getByRole("region", { name: "Symbolsuche" }).getAttribute("data-initial-focus")).toBe(
      'input[aria-label="Symbole suchen"]',
    );
  } finally {
    window.matchMedia = originalMatchMedia;
  }
});

it("ranks connected Alpaca real-time quotes #1 above tokenized stocks with live prices and zero Yahoo Finance branding", async () => {
  useAlpacaStore.setState({ enabled: true });
  loadCatalog.mockResolvedValue([
    { symbol: "NVDABUSDT", base: "NVDAB", name: "NVDAB", category: "All", seedPrice: 135, color: "#76b900" },
  ]);
  loadHyperliquid.mockResolvedValue([
    { symbol: "HL:xyz:NVDA", name: "NVDA", dex: "xyz", dexName: "XYZ", volume: 85_000_000, mark: 135.2 },
  ]);
  loadBybit.mockResolvedValue([
    { category: "linear", ticker: { pair: "NVDAUSDT", turnover: 95_000_000, price: 135.4 } },
  ]);
  snapshot.mockResolvedValue({
    binance: new Map([["NVDABUSDT", { price: 135.1, turnover: 30_000_000 }]]),
    kraken: new Map(),
  });
  yahooSearch.mockResolvedValue([
    { symbol: "NVDA", name: "NVIDIA Corporation", exchange: "NASDAQ", type: "stock" },
  ]);
  yahooQuotes.mockResolvedValue({
    NVDA: { price: 136.42, previous: 134.0, high: 137.0, low: 133.5, time: Date.now() },
  });

  useChartStore.setState({ searchOpen: true, searchTarget: "chart" });
  const { container, getByRole } = render(<SymbolSearch />);
  const input = getByRole("textbox", { name: "Symbole suchen" });
  fireEvent.change(input, { target: { value: "NVDA" } });

  await waitFor(() => {
    const rows = [...container.querySelectorAll(".symbol-result")];
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows[0].querySelector(".result-exchange")?.textContent).toBe("IEX · Alpaca · Live");
    expect(rows[0].textContent).toContain("136.42");
  });
  expect(container.textContent).not.toContain("Yahoo Finance");

  fireEvent.keyDown(input, { key: "Enter" });
  expect(useChartStore.getState()).toMatchObject({ symbol: "IEX:NVDA", searchOpen: false });
});

it("ranks connected Twelve Data real-time quotes at the top with live prices", async () => {
  useTwelveDataStore.setState({ enabled: true });
  loadCatalog.mockResolvedValue([]);
  loadHyperliquid.mockResolvedValue([
    { symbol: "HL:xyz:NVDA", name: "NVDA", dex: "xyz", dexName: "XYZ", volume: 85_000_000, mark: 135.2 },
  ]);
  yahooSearch.mockResolvedValue([
    { symbol: "NVDA", name: "NVIDIA Corporation", exchange: "NASDAQ", type: "stock" },
  ]);
  yahooQuotes.mockResolvedValue({
    NVDA: { price: 137.88, previous: 134.0, high: 138.1, low: 133.5, time: Date.now() },
  });

  useChartStore.setState({ searchOpen: true, searchTarget: "chart" });
  const { container, getByRole } = render(<SymbolSearch />);
  fireEvent.change(getByRole("textbox", { name: "Symbole suchen" }), { target: { value: "NVDA" } });

  await waitFor(() => {
    const rows = [...container.querySelectorAll(".symbol-result")];
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows[0].querySelector(".result-exchange")?.textContent).toBe("NASDAQ · Twelve Data · Live");
    expect(rows[0].textContent).toContain("137.88");
  });
  expect(container.textContent).not.toContain("Yahoo Finance");
});

it.each(["chart", "watchlist"] as const)("opens API key management from the %s search header", async target => {
  loadCatalog.mockResolvedValue(SYMBOLS);
  useChartStore.setState({ searchOpen: true, searchTarget: target });
  useAlpacaStore.setState({ open: false, enabled: false });
  useTwelveDataStore.setState({ enabled: target === "watchlist" });
  const view = render(<><SymbolSearch /><MarketConnections /></>);
  try {
    fireEvent.click(view.getByRole("button", { name: "API-Keys verwalten" }));
    expect(useChartStore.getState().searchOpen).toBe(false);
    expect(view.getByRole("tab", { selected: true }).textContent).toContain(target === "watchlist" ? "Twelve Data" : "Alpaca");
    fireEvent.click(view.getByRole("tab", { selected: false }));
    expect(view.getByRole("tab", { selected: true }).textContent).toContain(target === "watchlist" ? "Alpaca" : "Twelve Data");
    fireEvent.click(view.getByRole("button", { name: "Close modal" }));
    expect(useAlpacaStore.getState().open).toBe(false);
  } finally {
    useAlpacaStore.setState({ open: false, activeTab: "alpaca" });
  }
});

it("hides crypto-broker tokenized equities when 'Ohne Krypto-Aktien' is toggled so AAPL shows only classic exchanges", async () => {
  useAlpacaStore.setState({ enabled: true });
  loadCatalog.mockResolvedValue([
    { symbol: "AAPLBUSDT", base: "AAPLB", name: "AAPLB", category: "All", seedPrice: 228, color: "#999" },
    { symbol: "BTCUSDT", base: "BTC", name: "Bitcoin", category: "Layer 1", seedPrice: 95000, color: "#f7931a" },
  ]);
  loadHyperliquid.mockResolvedValue([
    { symbol: "HL:xyz:AAPL", name: "AAPL", dex: "xyz", dexName: "XYZ", volume: 50_000_000, mark: 228.5 },
  ]);
  yahooSearch.mockResolvedValue([
    { symbol: "AAPL", name: "Apple Inc.", exchange: "NASDAQ", type: "stock" },
  ]);

  useChartStore.setState({ searchOpen: true, searchTarget: "chart" });
  const { container, getByRole } = render(<SymbolSearch />);
  const input = getByRole("textbox", { name: "Symbole suchen" });
  fireEvent.change(input, { target: { value: "AAPL" } });

  await waitFor(() => {
    expect(container.textContent).toContain("Hyperliquid");
    expect(container.textContent).toContain("IEX · Alpaca · Live");
  });

  fireEvent.click(getByRole("button", { name: "Ohne Krypto-Aktien" }));
  await waitFor(() => {
    const venues = [...container.querySelectorAll(".result-exchange")].map((el) => el.textContent ?? "");
    expect(venues.some((v) => v.includes("Alpaca"))).toBe(true);
    expect(venues.some((v) => v.includes("Hyperliquid") || v.includes("Binance"))).toBe(false);
  });

  // Regular crypto like BTC must still appear
  fireEvent.change(input, { target: { value: "BTC" } });
  await waitFor(() => {
    expect(container.textContent).toContain("Binance · Spot");
  });
  window.localStorage.removeItem("affentrader-hide-crypto-stocks");
});

it("adds from chart search once without navigating, then opens the same result", async () => {
  loadCatalog.mockResolvedValue(SYMBOLS);
  useWatchlistStore.setState({ activeId: "my", lists: [{ id: "my", name: "Test", symbols: [] }] });
  useChartStore.setState({ symbol: "BTCUSDT", searchOpen: true, searchTarget: "chart", searchSeed: "binance:SOLUSDT" });
  const { findByRole, container } = render(<SymbolSearch />);
  const add = await findByRole("button", { name: /SOL.*Hinzufügen zu Test/ });
  fireEvent.click(add);
  expect(useWatchlistStore.getState().lists[0].symbols).toEqual(["SOLUSDT"]);
  expect(useChartStore.getState()).toMatchObject({ symbol: "BTCUSDT", searchOpen: true });
  expect((await findByRole("button", { name: /SOL.*Bereits in Test/ })).hasAttribute("disabled")).toBe(true);
  fireEvent.click(container.querySelector(".symbol-result")!);
  expect(useChartStore.getState()).toMatchObject({ symbol: "SOLUSDT", searchOpen: false });
});

it("classifies BTC-USD as crypto and preserves exchange filters when broadening a Forex search", async () => {
  loadCatalog.mockResolvedValue(SYMBOLS);
  useWorkspaceStore.getState().setSearchPreferences({ enabledExchanges: ["yahoo"] });
  const preferences = useWorkspaceStore.getState().searchPreferences;
  useChartStore.setState({ searchOpen: true, searchTarget: "chart", searchSeed: "BTC-USD" });
  const { getByRole, findByRole, container } = render(<SymbolSearch />);
  const kind = () => container.querySelector(".symbol-result .search-kind")?.textContent;
  await waitFor(() => expect(kind()).toBe("Krypto"));
  fireEvent.click(getByRole("tab", { name: "Forex" }));
  const expand = await findByRole("button", { name: "Alle Märkte durchsuchen" });
  expect(kind()).toBeUndefined();
  fireEvent.click(expand);
  expect(kind()).toBe("Krypto");
  expect(useWorkspaceStore.getState().searchPreferences).toEqual(preferences);
  fireEvent.click(getByRole("tab", { name: "Krypto" }));
  expect(kind()).toBe("Krypto");
});
