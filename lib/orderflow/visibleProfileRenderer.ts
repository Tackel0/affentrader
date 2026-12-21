import { fixedProfileRaster } from "./fixedProfileRaster";
import { placeProfileLabels, profileBand, profileNodeCenter, projectProfileBands } from "./profileGeometry";
import type { RendererLayerArgs } from "@luxalgo/vela";
import { formatVolume } from "@/lib/symbols";
import { VisibleProfileCache, visibleProfileSettings } from "./visibleProfile";
import type { CellContext } from "@/lib/chart/cellContext";
import { executionRangeSource } from "./executionRangeSource";
import type { FixedProfileResult } from "./fixedProfileModel";
import type { VisibleProfileSnapshot } from "./visibleProfileReadout";

export function paintVisibleProfile(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, cache: VisibleProfileCache, getCell?: () => CellContext | undefined, repaint?: () => void, report?: (title: string, message: string) => boolean): VisibleProfileSnapshot | undefined {
  if (!args.data) return;
  const { coords, scale, bounds, theme } = args;
  let message: string, sourceTitle = "OHLCV estimate";
  let snapshot: Omit<VisibleProfileSnapshot, "message"> = {};
  try {
    const style = visibleProfileSettings(args.data as Record<string, unknown>), range = coords.visibleLogicalRange();
    sourceTitle = style.volumeSource;
    const selected = cache.select(args.bars, range.from, range.to);
    snapshot = { style, first: selected[0]?.time, last: selected.at(-1)?.time };
    let result: FixedProfileResult | null, sourceLabel = "", notice: string | undefined;
    if (style.volumeSource === "Classified executions") {
      const select = () => executionRangeSource(getCell?.(), cache.select(args.bars, range.from, range.to)), source = select();
      snapshot.first = source.bars[0]?.time; snapshot.last = source.bars.at(-1)?.time;
      sourceLabel = source.label; const options = { rows: style.rows, valueAreaPct: style.valueAreaPct, developing: false };
      const pending = repaint && source.execution.trades.length > 10000 ? cache.background.read(source.bars, options, source.context, () => { const current = select(); return { ...current, options }; }, repaint, source.execution) : null;
      notice = pending?.notice;
      snapshot.pending = !!notice?.startsWith("Calculating");
      result = pending ? pending.result : cache.executions.read(source.bars, options, source.execution.trades, source.execution.timeframe);
    } else result = cache.read(args.bars, range.from, range.to, style);
    snapshot.result = result;
    if (!result) message = notice ? notice.startsWith("Calculating") ? notice : `Unavailable: ${notice}` : style.volumeSource === "Classified executions" ? "No observed classified executions in this view; missing history is unknown." : "No loaded OHLCV volume in this view.";
    else {
      const { profile } = result, width = Math.max(1, coords.width * style.widthPct / 100);
      const project = (price: number) => coords.priceToY(price, scale, bounds);
      const { bands, visibleMax, edges } = projectProfileBands(profile, project, bounds);
      // Only combine levels narrower than one device pixel. Keep analytical
      // levels, labels and readouts tied to the original price grid.
      const transform = ctx.getTransform?.();
      const raster = transform && bands.some((band, i) =>
        band && Math.abs(edges[i + 1] - edges[i]) * transform.d < 1 - 1e-6)
        ? fixedProfileRaster(profile, edges, bounds, transform) : undefined;
      const histogram = raster?.profile ?? profile;
      const maximum = raster?.profile.maxTotal ?? visibleMax;
      if (style.showHistogram) {
        histogram.rows.forEach((row, index) => {
          const band = raster ? profileBand(raster.yEdges[index], raster.yEdges[index + 1], bounds) : bands[index];
          const total = row.up + row.down;
          if (!band || !(total > 0)) return;
          const { top, height } = band;
          const size = total / maximum * width, up = row.up / total * size, x = coords.width - size;
          ctx.globalAlpha = !style.showValueArea ? .52 : index >= histogram.vaFrom && index <= histogram.vaTo ? .62 : .28;
          if (up > 0) { ctx.fillStyle = style.upColor; ctx.fillRect(x, top, up, height); }
          if (size > up) { ctx.fillStyle = style.downColor; ctx.fillRect(x + up, top, size - up, height); }
        });
      }
      if (style.showValueAreaLines && profile.edges.length > profile.vaTo + 1) {
        ctx.save?.();
        ctx.strokeStyle = theme.textColor;
        ctx.globalAlpha = .45;
        ctx.lineWidth = 1;
        ctx.setLineDash?.([4, 4]);
        for (const edgePrice of [profile.edges[profile.vaFrom], profile.edges[profile.vaTo + 1]]) {
          const y = project(edgePrice);
          if (!Number.isFinite(y) || y < bounds.top || y > bounds.top + bounds.height) continue;
          ctx.beginPath?.();
          ctx.moveTo?.(coords.width - width, Math.floor(y) + .5);
          ctx.lineTo?.(coords.width, Math.floor(y) + .5);
          ctx.stroke?.();
        }
        ctx.restore?.();
      }
      if (style.showPoc) {
        ctx.globalAlpha = .9; ctx.strokeStyle = theme.textColor; ctx.lineWidth = 1;
        const band = bands[profile.poc];
        if (band && band.height >= 2) {
          ctx.strokeRect(coords.width - width + .5, band.top + .5, width - 1, band.height - 1);
        } else if (band) {
          ctx.fillStyle = theme.textColor;
          ctx.fillRect(coords.width - width, band.top, width, band.height);
        }
      }
      if ((style.showHvn || style.showLvn) && profile.rows.length >= 8 && profile.nodes?.length) {
        ctx.save();
        ctx.font = "600 9px ui-monospace, monospace";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.setLineDash([4, 3]);
        const nodeLabels: Array<{ y: number; color: string; kind: string }> = [];
        for (const node of profile.nodes.slice(0, 6)) {
          if (node.kind === "HVN" ? !style.showHvn : !style.showLvn) continue;
          const y = project(profileNodeCenter(profile, node.price));
          if (!Number.isFinite(y) || y < bounds.top + 8 || y > bounds.top + bounds.height - 8) continue;
          const color = node.kind === "HVN" ? style.hvnColor : style.lvnColor;
          ctx.globalAlpha = node.kind === "HVN" ? .55 : .65;
          ctx.strokeStyle = color;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(coords.width - width, Math.floor(y) + .5);
          ctx.lineTo(coords.width, Math.floor(y) + .5);
          ctx.stroke();
          nodeLabels.push({ y: y - 6, color, kind: node.kind });
        }
        if (style.showNodeLabels && nodeLabels.length) {
          placeProfileLabels(nodeLabels, bounds, 13);
          ctx.globalAlpha = .9;
          for (const nl of nodeLabels) {
            if (ctx.measureText(nl.kind).width + 6 > width) continue;
            ctx.fillStyle = nl.color;
            ctx.fillText(nl.kind, coords.width - 3, nl.y);
          }
        }
        ctx.restore();
      }
      message = result.executions !== undefined ? `${sourceLabel} · ${result.executions} trades · buys ${result.buys} · sells ${result.sells} · delta ${result.delta} · volume ${result.total}` : `${result.bars} visible bars · volume ${formatVolume(result.total)}${result.rejected ? ` · ${result.rejected} invalid excluded` : ""}`;
    }
  } catch (error) { snapshot.result = null; snapshot.pending = false; message = `Unavailable: ${error instanceof Error ? error.message : "Invalid profile data."}`; }
  if (report?.(`VRVP · ${sourceTitle}`, message)) return { ...snapshot, message };
  ctx.globalAlpha = 1; ctx.font = "10px sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  const width = Math.max(10, coords.width - 60), lines: string[] = []; let line = "";
  for (const word of message.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  const bottom = bounds.top + bounds.height - 9, top = bottom - lines.length * 12;
  ctx.fillStyle = theme.background; ctx.fillRect(48, top - 13, Math.max(10, coords.width - 52), lines.length * 12 + 21);
  ctx.fillStyle = theme.textColor; ctx.fillText(`VRVP · ${sourceTitle}`, 52, top, width);
  lines.forEach((text, index) => ctx.fillText(text, 52, top + 12 + index * 12, width));
  return { ...snapshot, message };
}
