"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Bell, Copy, ListPlus, Maximize2, Minus, RotateCcw, Settings2 } from "lucide-react";
import type { Vela } from "@luxalgo/vela";
import { priceAlertDraft } from "@/lib/alerts/priceDraft";
import { isSymbolId } from "@/lib/symbolId";
import { formatPrice } from "@/lib/symbols";
import { useChartStore } from "@/stores/useChartStore";
import { remainingWatchlistSlots, useWatchlistStore } from "@/stores/useWatchlistStore";
import type { Timeframe } from "@/types/trading";

// Keep the compact chart formatting only when it represents the selected price exactly.
const precisePrice = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 12 });
function menuPrice(price: number) {
  const compact = formatPrice(price);
  return Number(compact.replaceAll(",", "")) === price ? compact : precisePrice.format(price);
}

function isPlotEvent(event: MouseEvent | KeyboardEvent) {
  return !event.defaultPrevented && event.target instanceof Element &&
    !event.target.closest('button, input, textarea, select, a[href], [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="dialog"], [role="menu"]');
}

interface MenuPosition {
  x: number;
  y: number;
  price: number | null;
  time: number | null;
  trigger: HTMLElement;
}

export function ChartContextMenu({ host, chart, symbol, timeframe, active = false }: {
  host: RefObject<HTMLDivElement | null>;
  chart: Vela | null;
  symbol: string;
  timeframe: Timeframe;
  active?: boolean;
}) {
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const list = useWatchlistStore(state => position ? state.lists.find(item => item.id === state.activeId) : undefined);
  const canAdd = list && isSymbolId(symbol) && !list.symbols.includes(symbol) && remainingWatchlistSlots(list.symbols) > 0;
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPosition(null);
    const element = host.current;
    if (!chart || !element) return;
    let price: number | null = null;
    let time: number | null = null;
    const unsubscribe = chart.renderer.onCrosshairMove(event => {
      price = event.paneKind === "price" && event.price !== null && Number.isFinite(event.price) && event.price > 0
        ? Number(event.price.toPrecision(12)) : null;
      time = event.time;
    });
    const open = (x: number, y: number, withPrice: boolean) => {
      if (chart.market.symbol !== symbol || chart.market.timeframe !== timeframe) return;
      const focused = document.activeElement;
      setPosition({ x, y, price: withPrice ? price : null, time, trigger: focused instanceof HTMLElement && element.contains(focused) ? focused : element });
    };
    const onContextMenu = (event: MouseEvent) => {
      if (!isPlotEvent(event)) return;
      event.preventDefault();
      open(event.clientX, event.clientY, true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
      if (!isPlotEvent(event)) return;
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      open(bounds.left + 20, bounds.top + 20, false);
    };
    element.addEventListener("contextmenu", onContextMenu);
    element.addEventListener("keydown", onKeyDown);
    return () => {
      unsubscribe();
      element.removeEventListener("contextmenu", onContextMenu);
      element.removeEventListener("keydown", onKeyDown);
    };
  }, [chart, host, symbol, timeframe]);

  useLayoutEffect(() => {
    const element = menu.current;
    if (!position || !element) return;
    const { width, height } = element.getBoundingClientRect();
    element.style.left = `${Math.max(8, Math.min(position.x, window.innerWidth - width - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(position.y, window.innerHeight - height - 8))}px`;
  });

  useLayoutEffect(() => {
    const element = menu.current;
    if (!position || !element) return;
    element.querySelector("button")?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (!element.contains(event.target as Node)) setPosition(null);
    };
    const close = () => setPosition(null);
    document.addEventListener("pointerdown", outside);
    const plot = host.current;
    plot?.addEventListener("wheel", close, { capture: true, passive: true });
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside);
      plot?.removeEventListener("wheel", close, true);
      window.removeEventListener("resize", close);
    };
  }, [host, position]);

  if (!chart || !position) return null;
  const { price, time, trigger } = position;
  const priceLabel = price === null ? "" : menuPrice(price);
  const close = () => {
    setPosition(null);
    trigger.focus({ preventScroll: true });
  };
  const run = (action: () => void) => {
    close();
    if (chart.market.symbol === symbol && chart.market.timeframe === timeframe) action();
  };

  return createPortal(<div ref={menu} className="chart-context-menu" role="menu" aria-label="Chart actions"
    onContextMenu={event => event.preventDefault()}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setPosition(null); }}
    onKeyDown={event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        const items = [...event.currentTarget.querySelectorAll("button")];
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const step = event.key === "ArrowUp" ? -1 : 1;
        const index = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (current + step + items.length) % items.length;
        items[index]?.focus();
      }
    }}>
    {active && <button type="button" role="menuitem" tabIndex={-1} onClick={() => run(() => {
      chart.renderer.set("autoScale", true);
      useChartStore.getState().set({ command: { id: Date.now(), kind: "recent" } });
    })}><RotateCcw size={15} aria-hidden="true" />Reset chart view</button>}
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => run(() => { chart.setVisibleRangePreset("ALL"); })}>
      <Maximize2 size={15} aria-hidden="true" />Fit all loaded bars
    </button>
    {price !== null && <>
      <div role="separator" />
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => run(() => {
        useChartStore.getState().set({ alertDraft: priceAlertDraft(symbol, timeframe, undefined, price) });
      })}><Bell size={15} aria-hidden="true" />Add alert at {priceLabel}</button>
      {active && chart.drawings.supported && <button type="button" role="menuitem" tabIndex={-1} onClick={() => run(() => {
        chart.drawings.add("hline", { paneId: "price", anchors: [{ time: time ?? Date.now(), price }] });
      })}><Minus size={15} aria-hidden="true" />Draw horizontal line</button>}
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => run(async () => {
        try {
          await navigator.clipboard.writeText(precisePrice.format(price).replaceAll(",", ""));
          useChartStore.getState().toast("Price copied", priceLabel, "success");
        } catch {
          useChartStore.getState().toast("Could not copy price", priceLabel, "error");
        }
      })}><Copy size={15} aria-hidden="true" />Copy price <span className="mono">{priceLabel}</span></button>
    </>}
    <div role="separator" />
    {canAdd && <button type="button" role="menuitem" tabIndex={-1} title={`Add ${symbol} to watchlist ${list.name}`}
      onClick={() => run(() => {
        const store = useWatchlistStore.getState();
        if (store.activeId === list.id && store.addSymbols([symbol], list.id)) {
          useChartStore.getState().toast("Added to watchlist", `${symbol} · ${list.name}`, "success");
        }
      })}>
      <ListPlus size={15} aria-hidden="true" />Add to watchlist <span className="chart-watchlist-name">{list.name}</span>
    </button>}
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => run(() => { chart.renderer.openSettings(); })}>
      <Settings2 size={15} aria-hidden="true" />Chart settings
    </button>
  </div>, document.body);
}
