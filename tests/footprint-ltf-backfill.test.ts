import { describe, expect, it } from "vitest";
import {
  buildLtfFootprintBars,
  mergeTickAndLtfFootprints,
  parseBinanceLtfRows,
  selectFootprintLtf,
} from "@/lib/orderflow/footprintLtfBackfill";
import type { FootprintBar, OHLCV } from "@/types/trading";

describe("LTF intrabar Footprint history backfill", () => {
  it("picks appropriate lower timeframes for crypto and equities and skips 1m/tick charts", () => {
    expect(selectFootprintLtf("1m", "BTCUSDT")).toBeNull();
    expect(selectFootprintLtf("100T", "BTCUSDT")).toBeNull();
    expect(selectFootprintLtf("15m", "BTCUSDT")).toBe("1m");
    expect(selectFootprintLtf("1h", "BTCUSDT")).toBe("1m");
    expect(selectFootprintLtf("4h", "BTCUSDT")).toBe("5m");
    expect(selectFootprintLtf("1D", "BTCUSDT")).toBe("15m");
    expect(selectFootprintLtf("1W", "BTCUSDT")).toBe("1h");
    expect(selectFootprintLtf("1D", "YF:NVDA")).toBe("15m");
    expect(selectFootprintLtf("1h", "YF:NVDA")).toBe("5m");
  });

  it("parses exact Binance takerBuyBaseVolume from kline rows", () => {
    const parsed = parseBinanceLtfRows([
      [1_700_000_000_000, "100", "104", "99", "103", "200", 1_700_000_059_999, "20400", 150, "140", "14280", "0"],
    ]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.exactTakerVolume).toBe(true);
    expect(parsed[0]?.buyVolume).toBe(140);
    expect(parsed[0]?.sellVolume).toBe(60);
    expect(parsed[0]?.tradesCount).toBe(150);
  });

  it("aggregates LTF sub-bars onto exact parent candle timestamps (including session-offset stocks)", () => {
    const day1 = Date.UTC(2026, 11, 22, 14, 30);
    const day2 = Date.UTC(2026, 11, 23, 14, 30);
    const parentBars: OHLCV[] = [
      { time: day1, open: 100, high: 106, low: 98, close: 105, volume: 1000 },
      { time: day2, open: 105, high: 112, low: 104, close: 110, volume: 1200 },
    ];
    const subBars = parseBinanceLtfRows([
      [day1, "100", "103", "99", "102", "500", day1 + 899_999, "50000", 50, "350", "35000", "0"],
      [day1 + 900_000, "102", "106", "101", "105", "500", day1 + 1_799_999, "52000", 60, "300", "31000", "0"],
      [day2, "105", "112", "104", "110", "1200", day2 + 899_999, "130000", 90, "800", "86000", "0"],
    ]);

    const result = buildLtfFootprintBars(subBars, parentBars, "1D", { step: 2, ratio: 3 });
    expect(result).toHaveLength(2);
    expect(result[0]?.time).toBe(day1);
    expect(result[0]?.volume).toBeCloseTo(1000, 3);
    expect(result[0]?.delta).toBeCloseTo(300, 3); // (350+300) - (150+200) = 650 - 350 = +300
    expect(result[0]?.levels.length).toBeGreaterThanOrEqual(3);
    expect(result[1]?.time).toBe(day2);
    expect(result[1]?.volume).toBeCloseTo(1200, 3);
    expect(result[1]?.delta).toBeCloseTo(400, 3); // 800 - 400
  });

  it("prioritizes real multi-level tick footprints while keeping LTF bars for historical and sparse live candles", () => {
    const ltf: FootprintBar[] = [
      {
        time: 1000,
        volume: 500,
        delta: 100,
        poc: 100,
        levels: [
          { price: 100, upperPrice: 102, buyVolume: 200, sellVolume: 100, imbalance: null },
          { price: 102, upperPrice: 104, buyVolume: 100, sellVolume: 100, imbalance: null },
        ],
      },
      {
        time: 2000,
        volume: 800,
        delta: 200,
        poc: 104,
        levels: [
          { price: 102, upperPrice: 104, buyVolume: 200, sellVolume: 200, imbalance: null },
          { price: 104, upperPrice: 106, buyVolume: 300, sellVolume: 100, imbalance: null },
        ],
      },
    ];
    // Sparse 1-level live tick bar on candle 2000 (tiny volume) should NOT erase the full-day LTF profile
    const sparseTick: FootprintBar[] = [
      {
        time: 2000,
        volume: 5,
        delta: 5,
        poc: 104,
        levels: [{ price: 104, upperPrice: 106, buyVolume: 5, sellVolume: 0, imbalance: null }],
      },
    ];
    const mergedSparse = mergeTickAndLtfFootprints(sparseTick, ltf);
    expect(mergedSparse).toHaveLength(2);
    expect(mergedSparse[1]?.volume).toBe(800);

    // Rich multi-level real tick bar on candle 2000 ALWAYS wins over LTF
    const richTick: FootprintBar[] = [
      {
        time: 2000,
        volume: 600,
        delta: -50,
        poc: 104,
        levels: [
          { price: 102, upperPrice: 104, buyVolume: 100, sellVolume: 200, imbalance: null },
          { price: 104, upperPrice: 106, buyVolume: 175, sellVolume: 125, imbalance: null },
        ],
      },
    ];
    const mergedRich = mergeTickAndLtfFootprints(richTick, ltf);
    expect(mergedRich[0]?.volume).toBe(500);
    expect(mergedRich[1]?.volume).toBe(600);
    expect(mergedRich[1]?.delta).toBe(-50);
  });
});
