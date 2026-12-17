import { useChartStore } from "@/stores/useChartStore";

/** Buffer the opening keystrokes while React loads the symbol dialog. */
export function typeToSearch(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return false;
  const store = useChartStore.getState();
  // An empty seed is still active after the slash shortcut or deleting the last letter.
  const pending = store.searchOpen && store.searchTarget === "chart" ? store.searchSeed : undefined;
  const buffering = pending !== undefined;
  const shortcut = !store.searchOpen && event.key === "/";
  if (store.commandPaletteOpen || (store.searchOpen && !buffering)) return false;
  if (buffering) {
    if (event.key === "Enter") {
      if (event.repeat || !pending.trim() || /^[a-z]+\s*:\s*$/i.test(pending.trim())) return false;
    } else if (event.key.length !== 1 && event.key !== "Backspace" && event.key !== "Escape") return false;
  } else if (!shortcut && (store.drawing !== "cursor" || !/^[a-z]$/i.test(event.key))) return false;

  const target = event.target;
  if (!(target instanceof Element) || target.closest('input,textarea,select,[contenteditable],[role="textbox"]')) return false;
  if (!shortcut && !buffering && (target.closest("button,a") || (target !== document.body && !target.closest(".chart-grid")))) return false;
  if (document.querySelector('[role="dialog"],[role="menu"],.tv-popover,.modal-backdrop')) return false;

  event.preventDefault();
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
