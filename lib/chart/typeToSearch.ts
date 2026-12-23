import { useChartStore } from "@/stores/useChartStore";

const INTERVAL_KEY = /^[0-9smhdwMt]$/i;

/** Buffer the opening keystrokes while React loads the symbol or interval dialog. */
export function typeToSearch(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return false;
  const store = useChartStore.getState();

  // TradingView-style keyboard timeframe entry: typing a digit (e.g. 60, 60m, 1h, 15, 1d)
  // opens the quick interval dialog and buffers rapid keystrokes until the input mounts.
  const pendingInterval = store.intervalOpen ? store.intervalSeed : undefined;
  const bufferingInterval = pendingInterval !== undefined;
  if (bufferingInterval) {
    const target = event.target;
    if (target instanceof Element && target.closest('input,textarea,select,[contenteditable],[role="textbox"]')) return false;
    if (event.key === "Enter") {
      if (event.repeat || !pendingInterval.trim()) return false;
      event.preventDefault();
      store.set({ intervalSubmitAt: Date.now() });
      return true;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      store.set({ intervalOpen: false, intervalSeed: undefined, intervalSubmitAt: undefined });
      return true;
    }
    if (event.key === "Backspace" || (event.key.length === 1 && INTERVAL_KEY.test(event.key))) {
      event.preventDefault();
      const nextSeed = event.key === "Backspace" ? pendingInterval.slice(0, -1) : pendingInterval + event.key;
      store.set({ intervalOpen: true, intervalSeed: nextSeed, intervalSubmitAt: undefined });
      return true;
    }
    return false;
  }

  // An empty seed is still active after the slash shortcut or deleting the last letter.
  const pending = store.searchOpen && store.searchTarget === "chart" ? store.searchSeed : undefined;
  const buffering = pending !== undefined;
  const shortcut = !store.searchOpen && event.key === "/";
  const digitStart = !store.searchOpen && !store.intervalOpen && store.drawing === "cursor" && /^[0-9]$/.test(event.key);
  if (store.commandPaletteOpen || store.intervalOpen || (store.searchOpen && !buffering)) return false;
  if (buffering) {
    if (event.key === "Enter") {
      if (event.repeat || !pending.trim() || /^[a-z]+\s*:\s*$/i.test(pending.trim())) return false;
    } else if (event.key.length !== 1 && event.key !== "Backspace" && event.key !== "Escape") return false;
  } else if (!shortcut && !digitStart && (store.drawing !== "cursor" || !/^[a-z]$/i.test(event.key))) return false;

  const target = event.target;
  if (!(target instanceof Element) || target.closest('input,textarea,select,[contenteditable],[role="textbox"]')) return false;
  if (!shortcut && !buffering && (target.closest("button,a") || (target !== document.body && !target.closest(".chart-grid")))) return false;
  if (document.querySelector('[role="dialog"],[role="menu"],.tv-popover,.modal-backdrop')) return false;

  event.preventDefault();
  if (digitStart) {
    store.set({ intervalOpen: true, intervalSeed: event.key, intervalSubmitAt: undefined });
    return true;
  }
  if (event.key === "Enter") {
    store.set({ searchSubmitAt: Date.now() });
    return true;
  }
  if (event.key === "Escape") {
    store.set({ searchOpen: false, searchSeed: undefined, searchSubmitAt: undefined });
    return true;
  }
  const previous = pending ?? "";
  const searchSeed = shortcut ? "" : event.key === "Backspace" ? previous.slice(0, -1) : previous + event.key;
  store.set({ searchOpen: true, searchTarget: "chart", searchSeed, searchSubmitAt: undefined });
  return true;
}
