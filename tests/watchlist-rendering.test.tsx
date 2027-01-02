// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MAX_LISTS, MAX_LIST_SYMBOLS } from "@/lib/watchlist";
import { Watchlist } from "@/components/Watchlist";
import { useQuoteRanges } from "@/hooks/useQuoteRanges";
import { useOptionsFlow } from "@/hooks/useOptionsFlow";
import { marketService } from "@/lib/market/service";
import { useChartStore } from "@/stores/useChartStore";
import { useAlpacaStore } from "@/stores/useAlpacaStore";
import { useTwelveDataStore } from "@/stores/useTwelveDataStore";
import { byokHeaders } from "@/lib/market/yahooClient";
import { bybitSymbol } from "@/lib/symbolId";
import { useWatchlistStore } from "@/stores/useWatchlistStore";
import { LIQUID_MARKETS_ID, LIQUID_MARKETS_NAME } from "@/lib/watchlistPresets";
import type { Quote } from "@/types/trading";

vi.mock("@/hooks/useSymbolCatalog", () => ({
  loadSymbolCatalog: async () => [{ symbol: "AAPLBUSDT", base: "AAPLB", name: "Apple" }],
}));
vi.mock("@/hooks/useHyperliquidCatalog", () => ({ hyperliquidCatalog: async () => [] }));
vi.mock("@/hooks/useQuoteRanges", () => ({ useQuoteRanges: vi.fn() }));
vi.mock("@/hooks/useOptionsFlow", () => ({ useOptionsFlow: vi.fn(() => ({ enabled: false, sample: null })) }));

function quote(symbol: string, price: number): Quote {
  return {
    symbol, price, previous: price, change: 0, changePercent: 0,
    high: price, low: price, volume: 0, history: [price], time: 1, simulated: false,
  };
}

const initialChart = useChartStore.getState();
const initialWatchlist = useWatchlistStore.getState();

beforeEach(() => {
  vi.spyOn(marketService, "fetchBars").mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  useChartStore.setState(initialChart);
  useWatchlistStore.setState(initialWatchlist);
  vi.mocked(useOptionsFlow).mockReturnValue({ enabled: false, sample: null });
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("charts only the last 24 hours at a fixed interval, keeping actual trading gaps", async () => {
  const end = Date.UTC(2026, 11, 7, 16, 0);
  const day = 86_400_000, quarterHour = 900_000;
  vi.spyOn(Date, "now").mockReturnValue(end);
  const spy = vi.mocked(marketService.fetchBars);
  spy.mockResolvedValueOnce([
    [end - day - 2 * quarterHour, 50_000],
    [end - day, 100],
    [end - day + quarterHour, 104],
    [end - 2 * quarterHour, 102],
    [end - quarterHour, 106],
  ].map(([time, close]) => ({ time, close, open: close, high: close, low: close, volume: 1 })));
  useChartStore.setState({ symbol: "BTCUSDT", timeframe: "1D" });
  render(<Watchlist />);

  const trend = await screen.findByRole("img", { name: "Price trend, last 24 hours" });
  expect(spy).toHaveBeenCalledExactlyOnceWith("BTCUSDT", "15m", 98, end);
  expect([...trend.querySelectorAll("polyline")].map(line => line.getAttribute("points"))).toEqual([
    "6.06,76.00 9.13,33.33",
    "293.94,54.67 297.00,12.00",
  ]);
  expect(screen.queryByRole("region", { name: "Technicals" })).toBeNull();

  act(() => useChartStore.setState({ timeframe: "1m" }));
  expect(screen.getByRole("img", { name: "Price trend, last 24 hours" })).toBe(trend);
  expect(spy).toHaveBeenCalledTimes(1);

  act(() => useChartStore.setState({ symbol: "ETHUSDT" }));
  expect(screen.queryByRole("img", { name: "Price trend, last 24 hours" })).toBeNull();
  await waitFor(() => expect(screen.getByText("No prices in the last 24h")).toBeTruthy());
  expect(spy).toHaveBeenLastCalledWith("ETHUSDT", "15m", 98, end);
});

it("opens the standard markets from the picker and preserves personal lists and preset edits", () => {
  const personal = { id: "own", name: "Meine Liste", symbols: ["ETHUSDT"], flags: { ETHUSDT: "blue" as const } };
  useWatchlistStore.setState({ activeId: personal.id, lists: [personal] });
  const { container } = render(<Watchlist />);
  const picker = () => container.querySelector<HTMLButtonElement>(".watchlist-select > button")!;

  fireEvent.click(picker());
  expect(useWatchlistStore.getState().lists).toEqual([personal]);
  fireEvent.click(screen.getByRole("button", { name: /US-Märkte & Rohstoffe/ }));
  expect(picker().textContent).toBe(LIQUID_MARKETS_NAME);
  expect(screen.getByText("Magnificent 7")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "NVDA · NASDAQ" }));
  expect(useChartStore.getState().symbol).toBe("YF:NVDA");
  fireEvent.click(screen.getByRole("button", { name: "Remove NVDA" }));
  fireEvent.click(picker());
  fireEvent.click(screen.getByRole("button", { name: /Meine Liste/ }));
  fireEvent.click(picker());
  fireEvent.click(screen.getByRole("button", { name: /US-Märkte & Rohstoffe/ }));

  const { lists } = useWatchlistStore.getState();
  expect(lists).toHaveLength(2);
  expect(lists[0]).toEqual(personal);
  expect(lists[1].id).toBe(LIQUID_MARKETS_ID);
  expect(lists[1].symbols).not.toContain("YF:NVDA");
});

it("shows options directions and distinguishes stocks without classified samples", () => {
  useWatchlistStore.setState({ activeId: "flow", lists: [{ id: "flow", name: "US Stocks", symbols: ["YF:AAPL", "YF:MSFT", "YF:NVDA"] }] });
  const base = { asOf: Date.now(), newestTrade: Date.now() - 1000, classified: 3, contracts: 4, truncated: false, bullUnits: 0, bearUnits: 0, prints: [] };
  vi.mocked(useOptionsFlow).mockReturnValue({ enabled: true, sample: { key: "fixture", unavailable: {}, result: {
    AAPL: { ...base, ticker: "AAPL", bias: "bullish" }, MSFT: { ...base, ticker: "MSFT", bias: "bearish" },
  } } });
  const { container } = render(<Watchlist />);
  expect([...container.querySelectorAll(".watch-flow")].map(badge => badge.textContent)).toEqual(["↑ Bullisch", "↓ Bärisch", "Flow —"]);
});

it("updates quote cells independently and renders the list again when the sorted order changes", () => {
  useWatchlistStore.setState({
    activeId: "test",
    lists: [{ id: "test", name: "Test list", symbols: ["BTCUSDT", "ETHUSDT"] }],
    columns: ["last"],
    sort: { column: "last", direction: "desc" },
  });
  useChartStore.setState({
    symbol: "BTCUSDT",
    quotes: { BTCUSDT: quote("BTCUSDT", 200), ETHUSDT: quote("ETHUSDT", 100) },
  });
  const { container } = render(<Watchlist />);
  const rows = () => [...container.querySelectorAll(".watchlist-row")].map((row) => row.querySelector(".watch-cell")?.textContent);
  const update = (symbol: string, price: number) => {
    act(() => useChartStore.setState((s) => ({ quotes: { ...s.quotes, [symbol]: quote(symbol, price) } })));
  };
  const renders = () => vi.mocked(useQuoteRanges).mock.calls.length;
  const initialRenders = renders();

  expect(rows()).toEqual(["200.00", "100.00"]);
  update("SOLUSDT", 500);
  update("ETHUSDT", 110);
  update("BTCUSDT", 210);
  expect(rows()).toEqual(["210.00", "110.00"]);
  expect(container.querySelector(".detail-price")?.textContent).toContain("210.00");
  expect(renders()).toBe(initialRenders);

  update("ETHUSDT", 250);
  expect(rows()).toEqual(["250.00", "210.00"]);
  expect(renders()).toBeGreaterThan(initialRenders);
});

it("retains the issuer and token designation after selecting Binance Alphabet", async () => {
  useChartStore.setState({ symbol: "GOOGLBUSDT" });
  const { container } = render(<Watchlist />);
  await screen.findByText("No prices in the last 24h");
  const title = container.querySelector(".detail-title");
  expect(title?.querySelector("h2")?.textContent).toBe("Alphabet Class A");
  expect(title?.querySelector("p")?.textContent).toBe("GOOGLB / USDT · BINANCE · Token");
  act(() => useChartStore.setState({ symbol: "BTCUSDT" }));
  expect(title?.textContent).not.toContain("Token");
});

it("drops hidden selections and clears text and flag filters when switching lists", () => {
  const symbols = ["BTCUSDT", "ETHUSDT", ...Array.from({ length: 12 }, (_, i) => `TEST${i}USDT`)];
  useWatchlistStore.setState({ activeId: "one", lists: [
    { id: "one", name: "First", symbols, flags: { ETHUSDT: "red" } },
    { id: "two", name: "Second", symbols: ["SOLUSDT"] },
  ] });
  const { container } = render(<Watchlist />);
  const assets = container.querySelectorAll(".watchlist-asset");
  fireEvent.click(assets[0], { ctrlKey: true });
  fireEvent.click(assets[1], { ctrlKey: true });
  fireEvent.change(screen.getByLabelText("Filter watchlist"), { target: { value: "ETH" } });
  expect(container.querySelector(".selection-bar strong")?.textContent).toBe("1 selected");
  fireEvent.click(screen.getByLabelText("Show red flagged"));
  fireEvent.click(container.querySelector(".watchlist-select > button")!);
  fireEvent.click(screen.getByRole("button", { name: /Second/ }));
  expect(container.querySelector(".watchlist-asset strong")?.textContent).toBe("SOL");
  expect(container.querySelector(".selection-bar")).toBeNull();
  expect(screen.queryByLabelText("Filter watchlist")).toBeNull();
});

it("keeps the selection available after a full destination and allows retrying elsewhere", () => {
  useWatchlistStore.setState({ activeId: "one", lists: [
    { id: "one", name: "First", symbols: ["BTCUSDT"] },
    { id: "full", name: "Full", symbols: Array.from({ length: MAX_LIST_SYMBOLS }, (_, i) => `TEST${i}USDT`) },
    { id: "other:list", name: "Other", symbols: [] },
  ] });
  const { container } = render(<Watchlist />);
  fireEvent.click(container.querySelector(".watchlist-asset")!, { ctrlKey: true });
  const picker = screen.getByLabelText("Move or copy to list") as HTMLSelectElement;
  fireEvent.change(picker, { target: { value: "move:full" } });
  expect(picker.value).toBe("");
  expect(useChartStore.getState().toasts.at(-1)?.title).toBe("Watchlists unverändert");
  expect(container.querySelector(".selection-bar strong")?.textContent).toBe("1 selected");
  fireEvent.change(picker, { target: { value: "move:other:list" } });
  expect(container.querySelector(".selection-bar")).toBeNull();
  expect(useWatchlistStore.getState().lists[2].symbols).toEqual(["BTCUSDT"]);
});

it("keeps duplicate imports open and lets the user retry with a new symbol", () => {
  useWatchlistStore.setState({ activeId: "a", lists: [{ id: "a", name: "A", symbols: ["BTCUSDT"] }] });
  render(<Watchlist />);
  fireEvent.click(screen.getByRole("button", { name: "Watchlist options" }));
  fireEvent.click(screen.getByText("Import list…"));
  const input = screen.getByLabelText("Symbols to import");
  const submit = screen.getByRole("button", { name: "Import" });
  fireEvent.change(input, { target: { value: "BTC" } });
  fireEvent.click(submit);
  expect(screen.getByRole("alert").textContent).toContain("already in this watchlist");
  fireEvent.change(input, { target: { value: "BTC,ETH" } });
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(submit);
  expect(screen.queryByLabelText("Symbols to import")).toBeNull();
  expect(useWatchlistStore.getState().lists[0].symbols).toEqual(["BTCUSDT", "ETHUSDT"]);
});

it("prevents stale input from being submitted after a file error", async () => {
  render(<Watchlist />);
  fireEvent.click(screen.getByRole("button", { name: "Watchlist options" }));
  fireEvent.click(screen.getByText("Import list…"));
  const input = screen.getByLabelText("Symbols to import");
  const file = document.querySelector('input[type="file"]')!;
  fireEvent.change(input, { target: { value: "ETH" } });
  fireEvent.change(file, { target: { files: [{ size: 2_000_000 }] } });
  expect(screen.getByRole("alert").textContent).toContain("2 MB");
  expect((screen.getByRole("button", { name: "Import" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(file, { target: { files: [{ size: 20, text: vi.fn().mockRejectedValue(new Error()) }] } });
  await screen.findByText(/Could not read this file/);
  expect((input as HTMLTextAreaElement).value).toBe("");
});

it("imports the selected CSV file using the symbol and flag columns", async () => {
  useWatchlistStore.setState({ activeId: "a", lists: [{ id: "a", name: "A", symbols: ["BTCUSDT"] }] });
  render(<Watchlist />);
  fireEvent.click(screen.getByRole("button", { name: "Watchlist options" }));
  fireEvent.click(screen.getByText("Import list…"));
  const file = document.querySelector('input[type="file"]')!;
  const csv = 'Name,Flag,Symbol\n"Alphabet, Inc.",purple,SIP:GOOGL';
  fireEvent.change(file, { target: { files: [{ size: csv.length, text: async () => csv }] } });
  await waitFor(() => expect((screen.getByLabelText("Symbols to import") as HTMLTextAreaElement).value).toBe(csv));
  fireEvent.click(screen.getByRole("button", { name: "Import" }));
  expect(useWatchlistStore.getState().lists[0]).toMatchObject({
    symbols: ["BTCUSDT", "SIP:GOOGL"], flags: { "SIP:GOOGL": "purple" },
  });
});

it.each(["Create watchlist", "Rename watchlist"])("focuses the name and blocks empty submissions for %s", action => {
  useWatchlistStore.setState({ activeId: "a", lists: [{ id: "a", name: "Original", symbols: ["BTCUSDT"] }] });
  render(<Watchlist />);
  fireEvent.click(screen.getByRole("button", { name: "Watchlist options" }));
  fireEvent.click(screen.getByText(action));
  const input = screen.getByLabelText("Watchlist name") as HTMLInputElement;
  expect(document.activeElement).toBe(input);
  if (action === "Rename watchlist") expect(input.value.slice(input.selectionStart!, input.selectionEnd!)).toBe("Original");
  const submit = screen.getByRole("button", { name: action === "Create watchlist" ? action : "Save name" }) as HTMLButtonElement;
  fireEvent.change(input, { target: { value: "  " } });
  expect(submit.disabled).toBe(true);
  fireEvent.change(input, { target: { value: "  Markets  " } });
  fireEvent.click(submit);
  const { lists, activeId } = useWatchlistStore.getState();
  expect(lists.find(list => list.id === activeId)?.name).toBe("Markets");
  expect(lists).toHaveLength(action === "Create watchlist" ? 2 : 1);
  expect(lists[0].symbols).toEqual(["BTCUSDT"]);
});

it("disables creation and copying at the list limit while retaining rename", () => {
  const lists = Array.from({ length: MAX_LISTS }, (_, i) => ({ id: String(i), name: String(i), symbols: [] }));
  useWatchlistStore.setState({ activeId: "0", lists });
  render(<Watchlist />);
  fireEvent.click(screen.getByRole("button", { name: "Watchlist options" }));
  for (const name of ["Create watchlist", "Make a copy", "Rename watchlist"]) {
    expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(name !== "Rename watchlist");
  }
});

it("hands the mobile detail view over to a single price alert for the displayed symbol", () => {
  useChartStore.setState({ symbol: "BTCUSDT", timeframe: "15m", alertDraft: null, quotes: {
    BTCUSDT: quote("BTCUSDT", 92000), ETHUSDT: quote("ETHUSDT", 2500),
  } });
  render(<Watchlist phone />);
  fireEvent.click(screen.getByRole("button", { name: "Symbol-Details" }));
  expect(screen.getByRole("dialog", { name: "Symbol-Details" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Create price alert" }));
  expect(useChartStore.getState().alertDraft).toMatchObject({ symbol: "BTCUSDT", price: 92000, timeframe: "15m" });
  expect(screen.queryByRole("dialog", { name: "Symbol-Details" })).toBeNull();
  expect(screen.getByRole("button", { name: "Symbol-Details" })).toBeTruthy();
});

it("round-trips a symbol-only watchlist after hiding all optional columns", async () => {
  const { createWorkspaceBackup } = await import("@/lib/workspaceBackup");
  const { parseWorkspace } = await import("@/lib/workspace");
  const { container } = render(<Watchlist />);
  fireEvent.click(screen.getByRole("button", { name: "Choose columns" }));
  const checked = container.querySelectorAll<HTMLInputElement>(".watchlist-more-menu input:checked");
  expect(checked.length).toBeGreaterThan(0);
  for (const checkbox of checked) fireEvent.click(checkbox);
  expect(container.querySelectorAll(".watchlist-columns > button")).toHaveLength(1);
  expect(useWatchlistStore.getState().columns).toEqual([]);
  const saved = parseWorkspace(JSON.stringify(createWorkspaceBackup()));
  expect(saved.watchlists.state.columns).toEqual([]);
  fireEvent.click(checked[0]);
  expect(container.querySelectorAll(".watchlist-columns > button")).toHaveLength(2);
});

it.each(["ctrlKey", "metaKey"] as const)("selects a range from price cells with %s and Shift without switching charts", key => {
  useWatchlistStore.setState({ activeId: "a", lists: [{ id: "a", name: "A", symbols: ["BTCUSDT", "ETHUSDT", "SOLUSDT"] }],
    columns: ["last"], sort: null });
  useChartStore.setState({ symbol: "BNBUSDT" });
  const { container } = render(<Watchlist />);
  const cells = container.querySelectorAll(".watch-cell-button");
  fireEvent.click(cells[0], { [key]: true });
  fireEvent.click(cells[2], { shiftKey: true });
  expect(useChartStore.getState().symbol).toBe("BNBUSDT");
  expect(screen.getByText("3 selected")).toBeTruthy();
  fireEvent.click(cells[1], { [key]: true });
  expect(screen.getByText("2 selected")).toBeTruthy();
  fireEvent.click(cells[1]);
  expect(useChartStore.getState().symbol).toBe("ETHUSDT");
});

it("reveals a saved hidden sort and restores manual order without changing column choices", () => {
  useWatchlistStore.setState({ columns: ["last"], sort: { column: "volume", direction: "desc" } });
  const { container } = render(<Watchlist />);
  const row = () => container.querySelector<HTMLElement>(".watchlist-row")!;
  expect(row().draggable).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Choose columns" }));
  fireEvent.click(screen.getByRole("button", { name: /Clear sort.*Volume/ }));
  expect(useWatchlistStore.getState()).toMatchObject({ sort: null, columns: ["last"] });
  expect(row().draggable).toBe(true);
});

it("removes only the targeted section when two headings have the same name", () => {
  useWatchlistStore.setState({ activeId: "a", lists: [{ id: "a", name: "A",
    symbols: ["###Core", "BTCUSDT", "###Core", "ETHUSDT"] }], sort: null });
  render(<Watchlist />);
  fireEvent.click(screen.getAllByRole("button", { name: "Remove section Core" })[1]);
  expect(useWatchlistStore.getState().lists[0].symbols).toEqual(["###Core", "BTCUSDT", "ETHUSDT"]);
});

it("removes a watchlist selection in one update and keeps unrelated flags and headings", () => {
  useWatchlistStore.setState({ activeId: "a", lists: [{ id: "a", name: "A",
    symbols: ["###Core", "BTCUSDT", "ETHUSDT", "SOLUSDT"], flags: { BTCUSDT: "red", SOLUSDT: "blue" } }], sort: null });
  const { container } = render(<Watchlist />);
  const rows = container.querySelectorAll(".watchlist-asset");
  fireEvent.click(rows[0], { ctrlKey: true });
  fireEvent.click(rows[1], { ctrlKey: true });
  const changed = vi.fn();
  const unsubscribe = useWatchlistStore.subscribe(changed);
  try {
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  } finally {
    unsubscribe();
  }
  expect(changed).toHaveBeenCalledOnce();
  expect(useWatchlistStore.getState().lists[0]).toMatchObject({ symbols: ["###Core", "SOLUSDT"], flags: { SOLUSDT: "blue" } });
  expect(useWatchlistStore.getState().lists[0].flags?.BTCUSDT).toBeUndefined();
});

it("navigates watchlist symbols across virtual rows and headings without opening the chart", () => {
  const symbols = ["###Start", "BTCUSDT", "###Group", "ETHUSDT", ...Array.from({ length: 90 }, (_, n) => `COIN${n}USDT`), "SOLUSDT", "###Done"];
  useWatchlistStore.setState({ activeId: "nav", lists: [{ id: "nav", name: "Test", symbols }], sort: null });
  useChartStore.setState({ symbol: "BTCUSDT" });
  const { container } = render(<Watchlist />);
  const first = container.querySelector<HTMLButtonElement>(".watchlist-asset")!;
  first.focus();
  for (const [key, expected] of [["ArrowDown", "ETH"], ["End", "SOL"], ["ArrowDown", "SOL"], ["ArrowUp", "COIN89"], ["Home", "BTC"], ["ArrowUp", "BTC"]]) {
    expect(fireEvent.keyDown(document.activeElement!, { key })).toBe(false);
    expect(document.activeElement?.querySelector("strong")?.textContent).toBe(expected);
    expect(useChartStore.getState().symbol).toBe("BTCUSDT");
  }
  expect(fireEvent.keyDown(document.activeElement!, { key: "ArrowDown", shiftKey: true })).toBe(true);
  expect(fireEvent.keyDown(container.querySelector(".watchlist-flag")!, { key: "End" })).toBe(true);
  expect(useWatchlistStore.getState().lists[0].symbols).toEqual(symbols);
});

it("follows the filtered, sorted order when navigating watchlist symbols", () => {
  useWatchlistStore.setState({ activeId: "nav", lists: [{ id: "nav", name: "Test", symbols: ["SOLUSDT", "ETHUSDT", "BTCUSDT", ...Array.from({ length: 12 }, (_, i) => `COIN${i}USDC`)] }],
    sort: { column: "symbol", direction: "asc" } });
  const { container } = render(<Watchlist />);
  fireEvent.change(container.querySelector(".watchlist-filter input")!, { target: { value: "USDT" } });
  const first = container.querySelector<HTMLButtonElement>(".watchlist-asset")!;
  first.focus();
  fireEvent.keyDown(first, { key: "ArrowDown" });
  expect(document.activeElement?.querySelector("strong")?.textContent).toBe("ETH");
});

it("matches Binance equity names and aliases without treating other pairs as tokenized shares", () => {
  const symbols = ["GOOGLBUSDT", "AAPLBUSDT", "GOOGLBUSDC", ...Array.from({ length: 12 }, (_, n) => `COIN${n}USDT`)];
  useWatchlistStore.setState({ activeId: "filter", lists: [{ id: "filter", name: "Test", symbols }], sort: null });
  const { container } = render(<Watchlist />);
  const input = container.querySelector<HTMLInputElement>(".watchlist-filter input")!;
  for (const [query, expected] of [["Alphabet", "GOOGLB"], [" google ", "GOOGLB"], ["Apple", "AAPLB"]]) {
    fireEvent.change(input, { target: { value: query } });
    expect([...container.querySelectorAll(".watchlist-asset strong")].map(el => el.textContent)).toEqual([expected]);
  }
});

it("moves from the filter to matching prices and back without losing the query or changing the chart", () => {
  const symbols = ["###Start", "BTCUSDT", ...Array.from({ length: 80 }, (_, n) => `COIN${n}USDT`), "SOLUSDT"];
  useWatchlistStore.setState({ activeId: "filter", lists: [{ id: "filter", name: "Test", symbols }], sort: null });
  useChartStore.setState({ symbol: "BTCUSDT" });
  const { container, getByRole } = render(<Watchlist />);
  const input = container.querySelector<HTMLInputElement>(".watchlist-filter input")!;
  input.focus();
  fireEvent.change(input, { target: { value: "coin7" } });
  for (const [key, expected] of [["ArrowUp", "COIN79"], ["ArrowDown", "COIN7"]]) {
    expect(fireEvent.keyDown(input, { key, isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(input, { key, altKey: true })).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(fireEvent.keyDown(input, { key })).toBe(false);
    expect(document.activeElement?.querySelector("strong")?.textContent).toBe(expected);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("coin7");
  }
  fireEvent.keyDown(input, { key: "Escape" });
  expect(input.value).toBe("");
  fireEvent.change(input, { target: { value: "nomatches" } });
  const clear = getByRole("button", { name: "Clear watchlist filter" });
  clear.focus();
  fireEvent.click(clear);
  expect(document.activeElement).toBe(input);
  expect(useChartStore.getState().symbol).toBe("BTCUSDT");
});

it("pages through watchlist symbols with one row of overlap and skips headings at both edges", () => {
  const symbols = ["###Start", "BTCUSDT", "ETHUSDT", "SOLUSDT", "###Next", "ADAUSDT", "XRPUSDT", "###End"];
  useWatchlistStore.setState({ activeId: "pages", lists: [{ id: "pages", name: "Test", symbols }], sort: null });
  useChartStore.setState({ symbol: "BTCUSDT" });
  const { container } = render(<Watchlist />);
  const rows = container.querySelector(".watchlist-rows")!;
  Object.defineProperty(rows, "clientHeight", { value: 154 });
  Object.defineProperty(rows.querySelector(".watchlist-columns"), "offsetHeight", { value: 34 });
  container.querySelector<HTMLButtonElement>(".watchlist-asset")!.focus();
  for (const [key, expected] of [["PageDown", "ADA"], ["PageDown", "XRP"], ["PageDown", "XRP"],
    ["PageUp", "SOL"], ["PageUp", "BTC"], ["PageUp", "BTC"]]) {
    expect(fireEvent.keyDown(document.activeElement!, { key })).toBe(false);
    expect(document.activeElement?.querySelector("strong")?.textContent).toBe(expected);
    expect(useChartStore.getState().symbol).toBe("BTCUSDT");
  }
  expect(fireEvent.keyDown(document.activeElement!, { key: "PageDown", ctrlKey: true })).toBe(true);
});

it("creates, renames, populates, and drops symbols into named watchlist sections", () => {
  useWatchlistStore.setState({
    activeId: "sec-ui",
    lists: [{ id: "sec-ui", name: "My List", symbols: ["BTCUSDT", "ETHUSDT"] }],
    sort: null,
  });
  useChartStore.setState({ symbol: "BTCUSDT", searchOpen: false, searchSectionIndex: undefined });
  render(<Watchlist />);

  // Open Watchlist options -> Add section opens modal with default suggestion
  fireEvent.click(screen.getByRole("button", { name: "Watchlist options" }));
  fireEvent.click(screen.getByRole("button", { name: "Add section" }));
  const input = screen.getByRole("textbox", { name: "Section name" }) as HTMLInputElement;
  expect(input.value).toBe("Section 1");

  // Empty name disables submit; cancel closes without adding
  fireEvent.change(input, { target: { value: "   " } });
  const submit = screen.getByRole("button", { name: "Add section" }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(useWatchlistStore.getState().lists[0].symbols).toEqual(["BTCUSDT", "ETHUSDT"]);

  // Add named section "Halbleiter"
  fireEvent.click(screen.getByRole("button", { name: "Watchlist options" }));
  fireEvent.click(screen.getByRole("button", { name: "Add section" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Section name" }), { target: { value: "Halbleiter" } });
  fireEvent.click(screen.getByRole("button", { name: "Add section" }));
  expect(useWatchlistStore.getState().lists[0].symbols).toEqual(["BTCUSDT", "ETHUSDT", "###Halbleiter"]);

  // Rename section "Halbleiter" -> "Technologie"
  fireEvent.click(screen.getByRole("button", { name: "Rename section Halbleiter" }));
  const renameInput = screen.getByRole("textbox", { name: "Section name" }) as HTMLInputElement;
  expect(renameInput.value).toBe("Halbleiter");
  fireEvent.change(renameInput, { target: { value: "Technologie" } });
  fireEvent.click(screen.getByRole("button", { name: "Save name" }));
  expect(useWatchlistStore.getState().lists[0].symbols).toEqual(["BTCUSDT", "ETHUSDT", "###Technologie"]);

  // Section + button opens watchlist search targeted at section index 2
  fireEvent.click(screen.getByRole("button", { name: "Add symbol to section Technologie" }));
  expect(useChartStore.getState()).toMatchObject({
    searchOpen: true,
    searchTarget: "watchlist",
    searchSectionIndex: 2,
  });

  // Regular + Add symbol button clears searchSectionIndex
  fireEvent.click(screen.getByRole("button", { name: "Add symbol" }));
  expect(useChartStore.getState()).toMatchObject({
    searchOpen: true,
    searchTarget: "watchlist",
    searchSectionIndex: undefined,
  });

  // Drag & drop BTCUSDT onto section Technologie moves it to the end of that section
  const sectionRow = screen.getByText("Technologie").closest(".watchlist-section")!;
  fireEvent.dragOver(sectionRow, { dataTransfer: { getData: () => "BTCUSDT" } });
  expect(sectionRow.className).toContain("drag-over");
  fireEvent.drop(sectionRow, { dataTransfer: { getData: () => "BTCUSDT" } });
  expect(screen.getByText("Technologie").closest(".watchlist-section")!.className).not.toContain("drag-over");
  expect(useWatchlistStore.getState().lists[0].symbols).toEqual(["ETHUSDT", "###Technologie", "BTCUSDT"]);
});


it.each(["alpaca", "twelve"])("switches saved preset equities on %s connect and disconnect", async provider => {
  const personal = { id: "own", name: "Personal", symbols: ["AAPLBUSDT"] };
  const preset = {
    id: LIQUID_MARKETS_ID, name: LIQUID_MARKETS_NAME,
    symbols: ["###Stocks", "AAPLBUSDT", "HL:xyz:SP500", bybitSymbol("linear", "NVDAUSDT"), "CATUSDT", "HL:xyz:GOLD"],
    flags: { AAPLBUSDT: "green" as const },
  };
  useWatchlistStore.setState({ activeId: preset.id, lists: [personal, preset] });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
  const lists = () => useWatchlistStore.getState().lists;
  const view = render(<Watchlist />);
  try {
    await act(async () => {
      if (provider === "alpaca") useAlpacaStore.getState().connect({ key: "FIXTURE_KEY", secret: "FIXTURE_SECRET" });
      else await useTwelveDataStore.getState().connect("FIXTURE_KEY");
    });
    expect(byokHeaders()[provider === "alpaca" ? "X-Alpaca-Key" : "X-TwelveData-Api-Key"]).toBe("FIXTURE_KEY");
    expect(lists()[0]).toEqual(personal);
    expect(lists()[1].symbols).toEqual(["###Stocks", "YF:AAPL", "YF:SPY", "YF:NVDA", "CATUSDT", "HL:xyz:GOLD"]);
    expect(lists()[1].flags).toEqual({ "YF:AAPL": "green" });
    expect(JSON.stringify(lists())).not.toContain("FIXTURE");
    act(() => {
      useAlpacaStore.getState().disconnect();
      useTwelveDataStore.getState().disconnect();
    });
    await waitFor(() => expect(lists()[1].flags).toEqual({ AAPLBUSDT: "green" }));
  } finally {
    view.unmount();
    useAlpacaStore.getState().disconnect();
    useTwelveDataStore.getState().disconnect();
    vi.unstubAllGlobals();
  }
});

it("filters a short desktop list and restores it without switching the chart", () => {
  useWatchlistStore.setState({ activeId: "test", lists: [{ id: "test", name: "Test", symbols: ["BTCUSDT", "ETHUSDT"] }] });
  useChartStore.setState({ symbol: "BTCUSDT" });
  const { container } = render(<Watchlist />);
  const toggle = screen.getByRole("button", { name: "Watchlist filtern" });
  fireEvent.click(toggle);
  const input = screen.getByLabelText("Filter watchlist");
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: "ETH" } });
  expect(container.querySelectorAll(".watchlist-row")).toHaveLength(1);
  fireEvent.click(toggle);
  expect(container.querySelectorAll(".watchlist-row")).toHaveLength(2);
  expect(useChartStore.getState().symbol).toBe("BTCUSDT");
});

it("collapses details and shows only a valid price range for the current symbol", () => {
  useChartStore.setState({ symbol: "BTCUSDT", quotes: {
    BTCUSDT: { ...quote("BTCUSDT", 110), low: 100, high: 140 },
    ETHUSDT: quote("ETHUSDT", 200),
  } });
  render(<Watchlist />);
  expect(screen.getByRole("meter").firstElementChild?.getAttribute("style")).toContain("25%");
  fireEvent.click(screen.getByRole("button", { name: "Kursdetails einklappen" }));
  expect(screen.queryByRole("meter")).toBeNull();
  act(() => useChartStore.setState({ symbol: "ETHUSDT" }));
  fireEvent.click(screen.getByRole("button", { name: "Kursdetails anzeigen" }));
  expect(screen.queryByRole("meter")).toBeNull();
  expect(screen.getByRole("button", { name: "Create price alert" })).toBeTruthy();
});
