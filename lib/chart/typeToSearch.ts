import { useChartStore } from "@/stores/useChartStore";

/** Buffer the opening keystrokes while React loads the symbol dialog. */
export function typeToSearch(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return false;
  const store = useChartStore.getState();
  const buffering = store.searchOpen && store.searchTarget === "chart" && Boolean(store.searchSeed);
  if (!/^[a-z]$/i.test(event.key) && !(buffering && /^[0-9.:-]$/.test(event.key))) return false;
  if (store.drawing !== "cursor" || (store.searchOpen && !buffering) || store.commandPaletteOpen) return false;
  const target = event.target;
  if (!(target instanceof Element) || (target !== document.body && !target.closest(".chart-grid"))) return false;
  if (target.closest('input,textarea,select,button,a,[contenteditable],[role="textbox"]')) return false;
  if (document.querySelector('[role="dialog"],[role="menu"],.tv-popover,.modal-backdrop')) return false;
  event.preventDefault();
  useChartStore.getState().set({
    searchOpen: true, searchTarget: "chart", searchSeed: (buffering ? store.searchSeed : "") + event.key,
  });
  return true;
}
