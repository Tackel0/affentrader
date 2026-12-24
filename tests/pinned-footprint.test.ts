import { describe, expect, it } from "vitest";
import type { RendererLayerArgs } from "@luxalgo/vela";
import type { FootprintBar, OHLCV } from "@/types/trading";
import {
  defaultFootprint,
  footprintSettings,
  resolveFootprint,
  resolveFootprintChart,
  validFootprint,
} from "@/lib/orderflow/footprint";
import {
  buildPinnedCurrentBar,
  paintPinnedCurrentFootprint,
  pinnedFootprintGeometry,
  pinnedFootprintStep,
} from "@/lib/orderflow/pinnedFootprint";
import { FootprintHistory } from "@/lib/orderflow/footprintHistory";

function makeCanvas() {
  const ops: { kind: string; text?: string; rect?: number[] }[] = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "middle",
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    clip() {},
    fill() { ops.push({ kind: "fill" }); },
    stroke() { ops.push({ kind: "stroke" }); },
    setLineDash() {},
    measureText(text: string) { return { width: text.length * 5 }; },
    fillRect(...rect: number[]) { ops.push({ kind: "fillRect", rect }); },
    strokeRect(...rect: number[]) { ops.push({ kind: "strokeRect", rect }); },
    fillText(text: string) { ops.push({ kind: "fillText", text }); },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

describe("Pinned fixed-size current Footprint candle", () => {
  it("validates, defaults to false, exposes in Display settings, and round-trips pinCurrentCandle", () => {
    expect(defaultFootprint().pinCurrentCandle).toBe(false);
    expect(validFootprint({ ...defaultFootprint(), pinCurrentCandle: true })).toBe(true);
    expect(validFootprint({ ...defaultFootprint(), pinCurrentCandle: "yes" })).toBe(false);
    expect(resolveFootprint({ pinCurrentCandle: true }).pinCurrentCandle).toBe(true);
    const saved = resolveFootprintChart({ ...defaultFootprint(), pinCurrentCandle: true });
    expect(saved.pinCurrentCandle).toBe(true);
    expect(
      footprintSettings().rows!.find((row) => "key" in row && row.key === "pinCurrentCandle"),
    ).toMatchObject({ kind: "toggle", defval: false });
  });

  it("keeps identical constant geometry and step regardless of chart zoom or pan position", () => {
    const candle: OHLCV = { time: 1_700_000_000_000, open: 90_000, high: 90_300, low: 89_900, close: 90_220, volume: 120 };
    const geomDesktop = pinnedFootprintGeometry({ top: 0, height: 640 }, 1280)!;
    expect(geomDesktop.width).toBe(136);
    expect(geomDesktop.height).toBe(340);
    expect(geomDesktop.x).toBe(1280 - 136 - 12);

    // When VPVR occupies the right 30% on desktop, shifts cleanly to the left of VPVR
    const geomWithVpvr = pinnedFootprintGeometry({ top: 0, height: 640 }, 1280, 384)!;
    expect(geomWithVpvr.width).toBe(136);
    expect(geomWithVpvr.x).toBeLessThan(1280 - 384 - 136);

    const geomPhone = pinnedFootprintGeometry({ top: 0, height: 640 }, 390)!;
    expect(geomPhone.width).toBe(114);
    expect(geomPhone.height).toBe(248);

    const step = pinnedFootprintStep(candle, defaultFootprint(), geomDesktop.plotHeight, 0.01);
    expect(step).toBeGreaterThan(0);
    // Step stays readable (~10-25 rows across $400 range) regardless of how far the main chart is zoomed out
    const approxRows = (candle.high - candle.low) / step;
    expect(approxRows).toBeGreaterThanOrEqual(4);
    expect(approxRows).toBeLessThanOrEqual(30);
  });

  it("renders the pinned current candle with header, side candle, footprint levels, and readable labels", () => {
    const candle: OHLCV = { time: 60_000, open: 100, high: 110, low: 98, close: 108, volume: 40 };
    const history = new FootprintHistory("1m");
    history.add([
      { id: "t1", symbol: "BTCUSDT", price: 100, quantity: 10, side: "buy", time: 61_000, simulated: false },
      { id: "t2", symbol: "BTCUSDT", price: 104, quantity: 15, side: "sell", time: 62_000, simulated: false },
      { id: "t3", symbol: "BTCUSDT", price: 108, quantity: 20, side: "buy", time: 63_000, simulated: false },
    ]);
    const style = { ...defaultFootprint(), pinCurrentCandle: true };
    const bar: FootprintBar = buildPinnedCurrentBar(candle, 2, style, "1m", history, [])!;
    expect(bar.levels.length).toBeGreaterThanOrEqual(3);

    const c = makeCanvas();
    // Simulate extreme zoom-out (pxPerBar = 1px) & scrolled far off-screen (timeToX = -5000)
    const args = {
      bars: [candle],
      bounds: { top: 0, height: 600 },
      scale: { min: 10, max: 10_000 },
      coords: {
        width: 1200,
        pxPerBar: () => 1,
        timeToX: () => -5000,
        priceToY: () => 300,
      },
      theme: { background: "#000000", textColor: "#d1d4dc", fontFamily: "Arial" },
    } as unknown as RendererLayerArgs;

    const geom = paintPinnedCurrentFootprint(c.ctx, args, candle, bar, 2, style, "15m", false);
    expect(geom).not.toBeNull();
    expect(geom!.width).toBe(136);
    const texts = c.ops.filter((op) => op.kind === "fillText").map((op) => op.text);
    expect(texts.some((t) => t?.includes("LIVE · 15m"))).toBe(true);
    expect(texts.some((t) => t?.includes("Δ +15"))).toBe(true);
    expect(c.ops.some((op) => op.kind === "fillRect")).toBe(true);
    expect(c.ops.some((op) => op.kind === "strokeRect")).toBe(true);
  });
});
