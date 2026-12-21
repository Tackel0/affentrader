import { describe, expect, it, vi } from "vitest";
import type { NativeIndicatorContext, RendererLayerArgs, OHLCV } from "@luxalgo/vela";
import { rangePriceGrid } from "@/lib/orderflow/rangePriceGrid";
import { FixedProfileCache } from "@/lib/orderflow/fixedProfileModel";
import { defaultVisibleProfile, VisibleProfileCache, visibleProfileDescriptor, visibleProfileSettings } from "@/lib/orderflow/visibleProfile";
import { paintVisibleProfile } from "@/lib/orderflow/visibleProfileRenderer";
import { INDICATORS } from "@/lib/indicators/catalog";
import { studyArguments } from "@/lib/chart/statusLine";
const bar = (time: number, low: number, high: number, volume = 1): OHLCV => ({ time, low, high, open: low, close: high, volume });
const source = [bar(0, .1, .5, 40), bar(60000, .3, .3, 100)];
describe("fixed and visible OHLCV range profiles", () => {
  it("separates exact decimal boundaries from strictly preceding prices", () => {
    const grid = rangePriceGrid(.1, .5, 4);
    expect(grid.edges).toEqual([.1, .2, .3, .4, .5]); expect(grid.centers).toEqual([.15, .25, .35, .45]);
    expect(grid.allocation(.3, .3).first).toBe(2); expect(grid.allocation(.29999999999999993, .29999999999999993).first).toBe(1);
    expect(grid.allocation(.5, .5).first).toBe(3);
  });
  it("uses rational thirds rather than assigning from rounded projection coordinates", () => {
    const grid = rangePriceGrid(0, 1, 3);
    expect(grid.allocation(.3333333333333333, .3333333333333333).first).toBe(0);
    expect(grid.allocation(.33333333333333337, .33333333333333337).first).toBe(1);
    expect(grid.allocation(0, 1)).toEqual({ first: 0, last: 2, firstFraction: 1 / 3, fullFraction: 1 / 3 });
  });
  it("excludes zero-measure range touches and preserves point candles", () => {
    const grid = rangePriceGrid(.1, .5, 4);
    expect(grid.allocation(.2, .4)).toEqual({ first: 1, last: 2, firstFraction: .5, fullFraction: .5 });
    expect(grid.allocation(.4, .4)).toMatchObject({ first: 3, last: 3, firstFraction: 1 });
  });
  it("avoids high-price subtractive cancellation in overlap fractions", () => {
    const grid = rangePriceGrid(100000000, 100000000.0000002, 4);
    expect(grid.allocation(100000000, 100000000.0000001)).toEqual({ first: 0, last: 1, firstFraction: .5, fullFraction: .5 });
    for (let i = 1; i < grid.edges.length; i++) expect(grid.edges[i]).toBeGreaterThan(grid.edges[i - 1]);
  });
  it("conserves volume and locates the dominant boundary POC and developing levels", () => {
    const result = new FixedProfileCache().read(source, { rows: 4, valueAreaPct: 100, developing: true })!;
    expect(result.profile.rows.map(row => row.up)).toEqual([10, 10, 110, 10]); expect(result.total).toBe(140);
    expect(result.profile.poc).toBe(2); expect(result.developingPoc.at(-1)?.price).toBe(.35);
    expect(result.developingVaHigh.at(-1)?.price).toBe(.5);
  });
  it("centers flat tiny-price candles and rejects collapsed projection rows", () => {
    const result = new FixedProfileCache().read([bar(0, 3e-12, 3e-12, 5)], { rows: 40, valueAreaPct: 70, developing: true })!;
    expect(result.profile.edges[0]).toBeGreaterThan(0); expect(result.profile.centers[0]).toBe(3e-12); expect(result.total).toBe(5);
    for (const count of [0, 501, NaN]) expect(() => rangePriceGrid(0, 1, count)).toThrow();
    expect(() => rangePriceGrid(1e16, 1e16 + 2, 400)).toThrow(/distinguished/);
    expect(() => new FixedProfileCache().read([bar(0, -Number.MAX_VALUE, Number.MAX_VALUE)], { rows: 4, valueAreaPct: 70, developing: false })).toThrow(/distinguished/);
  });
  it("recalculates interior repairs and Replay prefixes with unchanged tail signatures", () => {
    const bars = [bar(0, 0, 4, 1), bar(1, 0, 4, 2), bar(2, 0, 4, 3), bar(3, 0, 4, 4)];
    const cache = new VisibleProfileCache(), style = { ...defaultVisibleProfile(), rows: 4 };
    expect(cache.read(bars, .8, 3.2, style)?.total).toBe(9); bars[2].volume = 21;
    expect(cache.read(bars, .8, 3.2, style)?.total).toBe(27);
    expect(cache.read(bars.slice(0, 2), 0, 10, style)?.total).toBe(3);
    expect(cache.read(bars, 10, 20, style)).toBeNull(); expect(() => cache.read(bars, NaN, 3, style)).toThrow();
  });
  it("validates legacy controls and directs saved catalog entries to the corrected native", () => {
    expect(visibleProfileSettings({ showPoc: false, valueAreaPct: 0 })).toMatchObject({ showPoc: false, valueAreaPct: 0 });
    for (const values of [{ rows: 1 }, { rows: 401 }, { rows: 2.5 }, { widthPct: 91 }, { valueAreaPct: NaN }]) expect(() => visibleProfileSettings(values)).toThrow();
    expect(INDICATORS.find(item => item.id === "vpvr")?.nativeId).toBe("af-visible-profile");
    expect(studyArguments({ rows: 24, widthPct: 20, showPoc: false, upColor: "#ff0000" }, "vpvr")).toBe("24 rows 70%");
  });
  it("retains native schema and suppresses payloads while suspended or stopped", () => {
    const descriptor = visibleProfileDescriptor(), native = descriptor.create(), pushData = vi.fn();
    const context = { id: "native-vrvp", pushData, emit: vi.fn() } as unknown as NativeIndicatorContext;
    expect(descriptor.inputsSchema().map(row => row.key)).toEqual([
      "rows", "widthPct", "valueAreaPct", "volumeSource",
      "showHistogram", "showPoc", "showValueArea", "showValueAreaLines",
      "showHvn", "showLvn", "showNodeLabels",
      "upColor", "downColor", "hvnColor", "lvnColor",
    ]);
    native.setInputs({ rows: 4 }); expect(pushData).not.toHaveBeenCalled();
    native.start(context, { rows: 8 }); expect(pushData).toHaveBeenLastCalledWith({ rows: 8, __afProfileId: "native-vrvp" });
    native.suspend(); expect(pushData).toHaveBeenLastCalledWith(null); native.setInputs({ rows: 12 }); expect(pushData).toHaveBeenCalledTimes(2);
    native.resume(); expect(pushData).toHaveBeenLastCalledWith({ rows: 12, __afProfileId: "native-vrvp" }); native.stop(); native.setInputs({ rows: 16 }); expect(pushData).toHaveBeenLastCalledWith(null);
  });
  it("paints inverted blocks with positive heights, source notice and scoped failures", () => {
    for (const inverted of [false, true]) {
      const rects: number[][] = [], text: string[] = [], outlines: number[][] = [];
      const ctx = { fillRect: (...v: number[]) => rects.push(v), strokeRect: (...v: number[]) => outlines.push(v),
        fillText: (s: string) => text.push(s), measureText: (s: string) => ({ width: s.length * 5 }) } as unknown as CanvasRenderingContext2D;
      const view = { data: { rows: 4 }, bars: source, coords: { width: 500, visibleLogicalRange: () => ({ from: 0, to: 1 }), priceToY: (p: number) => inverted ? p * 300 : 300 - p * 300 },
        bounds: { top: 0, height: 300 }, scale: {}, theme: { background: "#000000", textColor: "#ffffff" } } as unknown as RendererLayerArgs;
      paintVisibleProfile(ctx, view, new VisibleProfileCache());
      expect(rects.every(r => r[2] > 0 && r[3] > 0)).toBe(true); expect(outlines).toHaveLength(1); expect(text).toContain("VRVP · OHLCV estimate");
      expect(text.some(s => s.includes("2 visible bars") && s.includes("140"))).toBe(true);
      rects.length = 0; text.length = 0; outlines.length = 0; view.data = { rows: 401 };
      paintVisibleProfile(ctx, view, new VisibleProfileCache()); expect(outlines).toEqual([]); expect(rects).toHaveLength(1); expect(text.some(s => s.includes("Unavailable"))).toBe(true);
    }
  });
});

it.each([320, 768, 1440])("keeps offscreen extremes out of the visible profile at %ipx", width => {
  const bars = [bar(0, 1, 2, 50000), bar(60000, 100, 101, 10), bar(120000, 101, 102, 20), bar(180000, 900, 950, 80000)];
  const rects: number[][] = [];
  const ctx = { fillRect: (...args: number[]) => rects.push(args), strokeRect() {} } as unknown as CanvasRenderingContext2D;
  const view = { data: { rows: 4, widthPct: 30 }, bars,
    coords: { width, visibleLogicalRange: () => ({ from: .85, to: 2.15 }), priceToY: (p: number) => (102 - p) * 100 },
    bounds: { top: 0, height: 200 }, scale: {}, theme: { textColor: "#fff" } } as unknown as RendererLayerArgs;
  const result = paintVisibleProfile(ctx, view, new VisibleProfileCache(), undefined, undefined, () => true);
  expect(result?.result?.total).toBeCloseTo(30);
  expect(result).toMatchObject({ first: 60000, last: 120000 });
  expect(Math.max(...rects.map(r => r[2]))).toBeCloseTo(width * .3);
});

it("does not invent visible candles after panning beyond history or between centers", () => {
  const cache = new VisibleProfileCache();
  expect(cache.select(source, -3, -.8)).toEqual([]);
  expect(cache.select(source, 1.8, 5)).toEqual([]);
  expect(cache.select(source, .3, .7)).toEqual([]);
  expect(cache.select(source, 0, 1)).toEqual(source);
});

it.each([320, 768, 1440])("centers volume nodes on their bands and contains labels at %ipx", width => {
  const bars = [bar(0, 0, 10), bar(60000, 2.5, 2.5, 100), bar(120000, 7.5, 7.5, 90)];
  for (const inverted of [false, true]) for (const [height, widthPct] of [[400, 30], [40, 30], [400, 5]]) {
    const top = 60;
    const lines: number[] = [], labels: number[] = [];
    const ctx = {
      save() {}, restore() {}, setLineDash() {}, beginPath() {}, stroke() {}, lineTo() {}, fillRect() {}, strokeRect() {},
      moveTo: (_x: number, y: number) => lines.push(y),
      fillText: (_text: string, _x: number, y: number) => labels.push(y),
      measureText: () => ({ width: 18 }),
    } as unknown as CanvasRenderingContext2D;
    const priceToY = (p: number) => top + (inverted ? p : 10 - p) * height / 10;
    const view = { data: { rows: 10, widthPct, showHvn: true, showLvn: true }, bars, bounds: { top, height },
      coords: { width, visibleLogicalRange: () => ({ from: 0, to: 2 }), priceToY },
      scale: {}, theme: { textColor: "#fff" } } as unknown as RendererLayerArgs;
    const snapshot = paintVisibleProfile(ctx, view, new VisibleProfileCache(), undefined, undefined, () => true);
    expect(snapshot?.result?.profile.nodes).toHaveLength(3);
    expect(lines).toHaveLength(3);
    for (const price of [2.5, 4.5, 7.5]) {
      expect(lines.some(y => Math.abs(y - priceToY(price)) <= .5)).toBe(true);
    }
    expect(labels).toHaveLength(width * widthPct / 100 < 24 ? 0 : height === 400 ? 3 : 2);
    expect(labels.every(y => y >= top + 8 && y <= top + height - 8)).toBe(true);
  }
});

it("lets VPVR toggle HVN, LVN, node labels, histogram, and value area lines independently", () => {
  const bars = [bar(0, 0, 10), bar(60000, 2.5, 2.5, 100), bar(120000, 7.5, 7.5, 90)];
  const paint = (data: Record<string, unknown>) => {
    const lines: number[] = [], labels: string[] = [], rects: number[][] = [];
    const ctx = {
      save() {}, restore() {}, setLineDash() {}, beginPath() {}, stroke() {}, lineTo() {}, strokeRect() {},
      fillRect: (...r: number[]) => rects.push(r),
      moveTo: (_x: number, y: number) => lines.push(y),
      fillText: (text: string) => labels.push(text),
      measureText: () => ({ width: 18 }),
    } as unknown as CanvasRenderingContext2D;
    const view = { data: { rows: 10, widthPct: 30, ...data }, bars, bounds: { top: 0, height: 400 },
      coords: { width: 800, visibleLogicalRange: () => ({ from: 0, to: 2 }), priceToY: (p: number) => (10 - p) * 40 },
      scale: {}, theme: { textColor: "#fff" } } as unknown as RendererLayerArgs;
    paintVisibleProfile(ctx, view, new VisibleProfileCache(), undefined, undefined, () => true);
    return { lines, labels, rects };
  };

  // Defaults keep HVN & LVN off for a clean chart
  expect(paint({}).lines).toHaveLength(0);
  expect(paint({}).labels).toHaveLength(0);

  // HVN-only vs LVN-only vs labels off
  const hvnOnly = paint({ showHvn: true, showLvn: false });
  expect(hvnOnly.labels.every(l => l === "HVN")).toBe(true);
  expect(hvnOnly.labels.length).toBeGreaterThan(0);

  const lvnOnly = paint({ showHvn: false, showLvn: true });
  expect(lvnOnly.labels.every(l => l === "LVN")).toBe(true);
  expect(lvnOnly.labels.length).toBeGreaterThan(0);

  const noLabels = paint({ showHvn: true, showLvn: true, showNodeLabels: false });
  expect(noLabels.lines).toHaveLength(3);
  expect(noLabels.labels).toHaveLength(0);

  // Value area lines & histogram toggle
  const vaLines = paint({ showHistogram: false, showValueAreaLines: true });
  expect(vaLines.rects).toHaveLength(0);
  expect(vaLines.lines).toHaveLength(2);
});

it.each([360, 390, 768, 1440])("scales visible price bands without moving the actual POC at %ipx", width => {
  const bars = [bar(0, 100, 104, 4), bar(60000, 100.5, 100.5, 99999),
    bar(120000, 102.5, 102.5, 19), bar(180000, 103.5, 103.5, 9)];
  const cache = new VisibleProfileCache();
  for (const inverted of [false, true]) for (const low of [102, 100, 105]) {
    const rects: number[][] = [], outlines: number[][] = [];
    const ctx = { fillRect: (...v: number[]) => rects.push(v), strokeRect: (...v: number[]) => outlines.push(v) } as unknown as CanvasRenderingContext2D;
    const view = { data: { rows: 4, widthPct: 35 }, bars, bounds: { top: 35, height: 200 },
      coords: { width, visibleLogicalRange: () => ({ from: 0, to: 3 }),
        priceToY: (p: number) => 35 + (inverted ? p - low : low + 2 - p) * 100 },
      scale: {}, theme: { textColor: "#fff" } } as unknown as RendererLayerArgs;
    const snapshot = paintVisibleProfile(ctx, view, cache, undefined, undefined, () => true);
    expect(snapshot?.result?.profile).toMatchObject({ poc: 0, maxTotal: 100000 });
    expect(outlines).toHaveLength(low === 100 ? 1 : 0);
    if (low === 105) {
      expect(rects).toHaveLength(0);
      continue;
    }
    expect(rects).toHaveLength(2);
    expect(rects[0][2]).toBeCloseTo(width * .35);
    if (low === 102) expect(rects[1][2]).toBeCloseTo(width * .175);
  }
});

it.each([1, 1.25, 2, 3])("combines dense visible levels per physical row at scale %d without moving the POC", d => {
  const bars = [bar(0, 100, 104, 4), bar(60000, 100.5, 100.5, 9),
    bar(120000, 101.5, 101.5, 9), bar(180000, 102.5, 102.5, 18)];
  const cache = new VisibleProfileCache();
  for (const inverted of [true, false]) for (const width of [320, 768, 1440]) {
    const rects: number[][] = [];
    const ctx = { getTransform: () => ({ d, f: .25 }), fillRect: (...r: number[]) => rects.push(r) } as unknown as CanvasRenderingContext2D;
    const view = { data: { rows: 4, widthPct: 35, showPoc: false }, bars, bounds: { top: 0, height: 100 },
      coords: { width, visibleLogicalRange: () => ({ from: 0, to: 3 }),
        priceToY: (p: number) => (49.75 + (inverted ? p - 100 : 104 - p) * .5) / d },
      scale: {}, theme: { textColor: "#fff" } } as unknown as RendererLayerArgs;
    const snapshot = paintVisibleProfile(ctx, view, cache, undefined, undefined, () => true);
    expect(snapshot?.result?.profile).toMatchObject({ poc: 2, maxTotal: 19 });
    expect(snapshot?.result?.profile.rows).toHaveLength(4);
    // 10 + 10 and 19 + 1 have the same combined volume.
    expect(rects).toHaveLength(2);
    rects.forEach(([x, y, w, h], i) => {
      expect(x).toBeCloseTo(width * .65);
      expect(w).toBeCloseTo(width * .35);
      expect(y * d + .25).toBeCloseTo(50 + i);
      expect(h * d).toBeCloseTo(1);
    });
  }
});
