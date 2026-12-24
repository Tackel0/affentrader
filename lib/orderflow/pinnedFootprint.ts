import type { RendererLayerArgs } from "@luxalgo/vela";
import type { FootprintBar, FootprintLevel, OHLCV } from "@/types/trading";
import type { ResolvedFootprintPreferences } from "./footprint";
import { footprintDisplayBar, footprintSizes } from "./footprintCells";
import { footprintModeRects } from "./footprintModes";
import { footprintNumber, paintFootprintText, planFootprintText } from "./footprintText";
import { footprintTextColor } from "./footprintTheme";
import { paintFootprintStructure } from "./footprintStructure";
import { executionPriceGrid } from "./priceGrid";
import { footprintRows } from "./math";
import { tpoColorRgba } from "./tpoTimeColors";
import type { FootprintHistory } from "./footprintHistory";
import { buildLtfFootprintBars, mergeTickAndLtfFootprints, type LtfSubBar } from "./footprintLtfBackfill";

export type PinnedCandleInput = Pick<OHLCV, "time" | "open" | "high" | "low" | "close"> & {
  volume?: number;
};

export interface PinnedFootprintGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  headerHeight: number;
  plotTop: number;
  plotHeight: number;
  candleX: number;
  slotLeft: number;
  slotRight: number;
  slotCenter: number;
  slotHalf: number;
}

/**
 * Computes a constant-size floating Footprint candle positioned cleanly in the open
 * right area of the chart (automatically shifted left of VPVR / Visible Range Profile
 * when active). Completely independent of chart zoom (`barSpacing`) and scroll.
 */
export function pinnedFootprintGeometry(
  bounds: { top: number; height: number },
  viewportWidth: number,
  rightProfileWidthPx = 0,
): PinnedFootprintGeometry | null {
  if (!(viewportWidth >= 180) || !(bounds.height >= 130)) return null;
  const compact = viewportWidth < 520;
  const width = compact ? 114 : 136;
  const targetHeight = compact ? 248 : 340;
  const topMargin = compact ? 52 : 34;
  const bottomMargin = compact ? 56 : 52;
  const availableHeight = Math.max(110, bounds.height - topMargin - bottomMargin);
  const height = Math.min(targetHeight, availableHeight);

  const safeRightProfile =
    !compact && rightProfileWidthPx > 0
      ? Math.min(Math.round(viewportWidth * 0.34), Math.round(rightProfileWidthPx) + 14)
      : 0;
  const rightInset = safeRightProfile > 0 ? safeRightProfile : 12;
  const x = Math.max(8, viewportWidth - width - rightInset);
  const y = Math.round(bounds.top + topMargin + Math.max(0, (availableHeight - height) / 2));

  const headerHeight = 22;
  const padY = 6;
  const plotTop = y + headerHeight + padY;
  const plotHeight = Math.max(64, height - headerHeight - padY * 2);
  const candleX = x + 6;
  const slotLeft = x + 12;
  const slotRight = x + width - 4;
  const slotCenter = (slotLeft + slotRight) / 2;
  const slotHalf = Math.max(10, (slotRight - slotLeft) / 2);

  return {
    x,
    y,
    width,
    height,
    headerHeight,
    plotTop,
    plotHeight,
    candleX,
    slotLeft,
    slotRight,
    slotCenter,
    slotHalf,
  };
}

/**
 * Computes a readable, zoom-independent price row step sized specifically for
 * the pinned candle's constant vertical height and its own price range (~12-18 rows).
 */
export function pinnedFootprintStep(
  candle: Pick<OHLCV, "open" | "high" | "low" | "close">,
  style: ResolvedFootprintPreferences,
  plotHeight: number,
  priceTick?: number,
): number {
  if (style.rowSize > 0) return style.rowSize;
  const tick =
    priceTick && priceTick > 0 && Number.isFinite(priceTick)
      ? priceTick
      : Math.max(1e-6, (candle.high - candle.low) / 12 || candle.close * 0.0005 || 0.01);
  if (style.rowMode === "manual") {
    const manual = Math.max(1, Math.min(64, Math.round(Number.isFinite(style.rowTicks) ? style.rowTicks : 4)));
    return executionPriceGrid(tick).row(manual).lower;
  }
  const rawSpan = Math.max(candle.high - candle.low, tick * 6);
  const paddedSpan = rawSpan * 1.12;
  const pxPerTick = plotHeight / (paddedSpan / tick);
  let multiple = 1;
  if (pxPerTick > 0 && Number.isFinite(pxPerTick)) {
    while (pxPerTick * multiple < 18 && multiple < 131072) multiple *= 2;
  }
  return executionPriceGrid(tick).row(multiple).lower;
}

/**
 * Resolves the single current candle's FootprintBar at the pinned candle's dedicated
 * constant row step without allocating a new multi-bar view inside FootprintHistory.
 */
export function buildPinnedCurrentBar(
  candle: PinnedCandleInput,
  step: number,
  style: ResolvedFootprintPreferences,
  timeframe: string,
  history: FootprintHistory | undefined,
  ltfSubBars: readonly LtfSubBar[],
): FootprintBar | null {
  const tickBar = history
    ? history.readVisible(
        {
          step,
          ratio: style.imbalanceRatio,
          minimumVolume: style.imbalanceMinVolume,
          ignoreZeroOpposite: style.ignoreZeroOpposite,
        },
        [candle.time],
      )
    : null;

  const ltfBars =
    ltfSubBars.length > 0
      ? buildLtfFootprintBars(ltfSubBars, [candle], timeframe, {
          step,
          ratio: style.imbalanceRatio,
          minimumVolume: style.imbalanceMinVolume,
          ignoreZeroOpposite: style.ignoreZeroOpposite,
        })
      : [];

  const merged = mergeTickAndLtfFootprints(tickBar ? [tickBar] : [], ltfBars);
  const raw = merged[0] ?? null;
  if (!raw || raw.levels.length === 0) {
    return {
      time: candle.time,
      levels: [],
      delta: 0,
      volume: 0,
      poc: candle.close,
    };
  }
  const grid = executionPriceGrid(step);
  const normalizedLevels = new Map<number, FootprintLevel>();
  for (const level of raw.levels) {
    const idx = level.rowIndex ?? grid.index(level.price);
    normalizedLevels.set(idx, { ...level, rowIndex: idx });
  }
  const canonical = footprintRows(candle.time, normalizedLevels, style.imbalanceRatio, {
    minimumVolume: style.imbalanceMinVolume,
    ignoreZeroOpposite: style.ignoreZeroOpposite,
  });
  return footprintDisplayBar(canonical, step, style);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Paints a fixed-size, zoom- and pan-independent Footprint candle with crisp
 * candle-direction border, horizontal row gridlines, vertical Bid|Ask divider,
 * and always-readable volume numbers.
 */
export function paintPinnedCurrentFootprint(
  ctx: CanvasRenderingContext2D,
  args: RendererLayerArgs,
  candle: PinnedCandleInput,
  bar: FootprintBar,
  step: number,
  style: ResolvedFootprintPreferences,
  timeframe: string,
  replay = false,
  rightProfileWidthPx = 0,
): PinnedFootprintGeometry | null {
  const geom = pinnedFootprintGeometry(args.bounds, args.coords.width, rightProfileWidthPx);
  if (!geom) return null;

  const background = args.theme.background ?? "#131722";
  const [br, bg, bb] = tpoColorRgba(background);
  const isLight = 0.2126 * br + 0.7152 * bg + 0.0722 * bb >= 128;
  const family = args.theme.fontFamily ?? "Arial";
  const bullish = candle.close >= candle.open;
  const candleColor = bullish ? style.buyColor : style.sellColor;

  // Vertical price domain strictly sized to the current candle & its footprint levels
  let minPrice = Math.min(candle.low, candle.open, candle.close);
  let maxPrice = Math.max(candle.high, candle.open, candle.close);
  for (const level of bar.levels) {
    if (level.filtered) continue;
    minPrice = Math.min(minPrice, level.price);
    maxPrice = Math.max(maxPrice, level.upperPrice ?? level.price + step);
  }
  const baseSpan = Math.max(maxPrice - minPrice, step * 2);
  const padPrice = baseSpan * 0.06;
  const domainMin = minPrice - padPrice;
  const domainMax = maxPrice + padPrice;
  const domainSpan = Math.max(1e-9, domainMax - domainMin);

  const priceToY = (price: number) =>
    geom.plotTop + ((domainMax - price) / domainSpan) * geom.plotHeight;

  ctx.save();

  // Subtle translucent footprint-candle shell with candle-colored outer border (green/red)
  drawRoundedRect(ctx, geom.x, geom.y, geom.width, geom.height, 8);
  ctx.fillStyle = isLight ? "rgba(255, 255, 255, 0.78)" : "rgba(12, 16, 24, 0.62)";
  ctx.fill();
  ctx.save();
  ctx.strokeStyle = candleColor;
  ctx.globalAlpha = 0.78;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Clip interior contents neatly inside the candle frame
  ctx.save();
  drawRoundedRect(ctx, geom.x, geom.y, geom.width, geom.height, 8);
  ctx.clip();

  // Compact header strip
  ctx.fillStyle = isLight ? "rgba(15, 23, 42, 0.05)" : "rgba(255, 255, 255, 0.05)";
  ctx.fillRect(geom.x, geom.y, geom.width, geom.headerHeight);
  ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.14)" : "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(geom.x, geom.y + geom.headerHeight);
  ctx.lineTo(geom.x + geom.width, geom.y + geom.headerHeight);
  ctx.stroke();

  const headerMidY = geom.y + geom.headerHeight / 2;
  ctx.textBaseline = "middle";
  ctx.font = `700 9.5px ${family}`;
  ctx.textAlign = "left";
  ctx.fillStyle = isLight ? "#0f172a" : "#e2e8f0";
  ctx.fillText(`${replay ? "REPLAY" : "LIVE"} · ${timeframe}`, geom.x + 7, headerMidY);

  const deltaColor = bar.delta > 0 ? style.buyColor : bar.delta < 0 ? style.sellColor : args.theme.textColor;
  ctx.font = `700 9.5px ${family}`;
  ctx.textAlign = "right";
  ctx.fillStyle = deltaColor;
  const deltaText = bar.levels.length > 0 ? `Δ ${bar.delta >= 0 ? "+" : ""}${footprintNumber(bar.delta)}` : "…";
  ctx.fillText(deltaText, geom.x + geom.width - 7, headerMidY);

  // Side OHLC candle bar hugging the left inner edge
  const yHigh = priceToY(candle.high);
  const yLow = priceToY(candle.low);
  const yOpen = priceToY(candle.open);
  const yClose = priceToY(candle.close);
  ctx.strokeStyle = candleColor;
  ctx.fillStyle = candleColor;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(geom.candleX, yHigh);
  ctx.lineTo(geom.candleX, yLow);
  ctx.stroke();
  ctx.fillRect(geom.candleX - 2, Math.min(yOpen, yClose), 4, Math.max(2, Math.abs(yOpen - yClose)));

  // Footprint levels & crisp cell grid inside the pinned candle
  const mode = style.volumeMode;
  const shapes = bar.levels.map((level) =>
    level.filtered ? { buy: 0, sell: 0 } : footprintSizes(level, style.averageTradeSize),
  );
  const maximum = shapes.reduce(
    (max, value) =>
      Math.max(
        max,
        mode === "total"
          ? (value.sell ?? 0) + (value.buy ?? 0)
          : mode === "delta" || mode === "absolute-delta"
            ? Math.abs((value.buy ?? 0) - (value.sell ?? 0))
            : Math.max(value.sell ?? 0, value.buy ?? 0),
      ),
    0,
  );
  const textColor = footprintTextColor(style, args.theme);
  const slot = { left: geom.slotLeft, right: geom.slotRight, axis: geom.slotCenter };
  const rawPlan = planFootprintText(
    ctx,
    style,
    bar.levels,
    slot,
    (row) => Math.max(1, Math.abs(priceToY(row.upperPrice ?? row.price + step) - priceToY(row.price)) - 1),
    family,
  );
  // If a single long outlier suppressed the uniform plan, allow per-cell shrinking so numbers stay readable
  const effectiveStyle = rawPlan === 0 ? { ...style, textFit: true } : style;
  const textPlan = rawPlan === 0 ? null : rawPlan;

  const rowDividerColor = isLight ? "rgba(15, 23, 42, 0.14)" : "rgba(255, 255, 255, 0.16)";

  for (const [index, level] of bar.levels.entries()) {
    if (level.filtered) continue;
    const shape = shapes[index]!;
    const bid = shape.sell ?? 0;
    const ask = shape.buy ?? 0;
    const top = priceToY(level.upperPrice ?? level.price + step);
    const bottom = priceToY(level.price);
    const height = Math.abs(bottom - top);
    const yMid = (top + bottom) / 2;
    const rowTop = Math.min(top, bottom);
    const h = Math.max(2, height - 1);

    for (const rect of footprintModeRects(mode, ask, bid, maximum, geom.slotCenter, geom.slotHalf, style, background)) {
      ctx.fillStyle = rect.color;
      ctx.globalAlpha = Math.min(0.85, rect.alpha * 1.1);
      ctx.fillRect(rect.x, rowTop, rect.width, h);
    }
    ctx.globalAlpha = 1;

    // Clean horizontal grid divider at the bottom of each price row
    ctx.strokeStyle = rowDividerColor;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(geom.slotLeft, Math.max(top, bottom));
    ctx.lineTo(geom.slotRight, Math.max(top, bottom));
    ctx.stroke();

    const sellFlag = level.sellImbalance ?? level.imbalance === "sell";
    const buyFlag = level.buyImbalance ?? level.imbalance === "buy";
    if (style.imbalanceVisible && maximum > 0 && h > style.imbalanceWidth) {
      const stroke = style.imbalanceWidth;
      const inset = stroke / 2;
      const outlineWidth = geom.slotHalf - (mode === "bid-ask-ladder" ? stroke : inset);
      ctx.lineWidth = stroke;
      if (mode === "bid-ask-ladder" || outlineWidth > 0) {
        if (sellFlag) {
          ctx.strokeStyle = style.imbalanceBidColor;
          ctx.strokeRect(geom.slotLeft + inset, rowTop + inset, outlineWidth, h - stroke);
        }
        if (buyFlag) {
          ctx.strokeStyle = style.imbalanceAskColor;
          ctx.strokeRect(
            mode === "bid-ask-ladder" ? geom.slotCenter + inset : geom.slotCenter,
            rowTop + inset,
            outlineWidth,
            h - stroke,
          );
        }
      }
    }

    paintFootprintText(ctx, level, effectiveStyle, slot, h, yMid, maximum, family, textColor, 1, textPlan);
  }

  // Crisp vertical center divider separating Bid (left) & Ask (right)
  if (bar.levels.length > 0 && (mode === "bid-ask" || mode === "bid-ask-ladder" || mode === "delta")) {
    const first = bar.levels[0]!;
    const last = bar.levels[bar.levels.length - 1]!;
    ctx.save();
    ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.35)" : "rgba(255, 255, 255, 0.34)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(geom.slotCenter, priceToY(last.upperPrice ?? last.price + step));
    ctx.lineTo(geom.slotCenter, priceToY(first.price));
    ctx.stroke();
    ctx.restore();
  }

  // POC & Value Area structure using a local synthetic coords projection for the pinned candle
  const localCoords = Object.assign(
    Object.create(Object.getPrototypeOf(args.coords)),
    args.coords,
    { priceToY: (p: number) => priceToY(p) },
  ) as RendererLayerArgs["coords"];
  const localArgs: RendererLayerArgs = {
    ...args,
    bounds: { top: geom.plotTop, height: geom.plotHeight },
    coords: localCoords,
  };
  paintFootprintStructure(ctx, localArgs, bar, step, style, geom.slotLeft, geom.slotRight, 1, candle);

  // Subtle dashed live-price line across the pinned candle
  ctx.save();
  ctx.strokeStyle = candleColor;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 2]);
  ctx.beginPath();
  ctx.moveTo(geom.x + 3, yClose);
  ctx.lineTo(geom.x + geom.width - 3, yClose);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
  ctx.restore();
  return geom;
}
