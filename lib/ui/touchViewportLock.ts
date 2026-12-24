/**
 * Prevents iOS Safari / PWA and mobile touch browsers from dragging or
 * rubber-banding the entire document viewport when swiping inside fixed
 * workspace panels, headers, toolbars, or past the edge of a scroll container.
 */
function canScrollAxis(
  el: HTMLElement,
  axis: "x" | "y",
  delta: number,
): boolean {
  const style = window.getComputedStyle(el);
  const overflow = axis === "y" ? style.overflowY : style.overflowX;
  if (overflow !== "auto" && overflow !== "scroll" && overflow !== "overlay") {
    return false;
  }
  if (axis === "y") {
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll <= 1) return false;
    if (delta > 0 && el.scrollTop <= 0) return false;
    if (delta < 0 && el.scrollTop >= maxScroll - 1) return false;
    return true;
  }
  const maxScroll = el.scrollWidth - el.clientWidth;
  if (maxScroll <= 1) return false;
  if (delta > 0 && el.scrollLeft <= 0) return false;
  if (delta < 0 && el.scrollLeft >= maxScroll - 1) return false;
  return true;
}

function isNativeTouchInteractive(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (
    target.closest(
      "canvas, input, textarea, select, [contenteditable='true'], .vela-container, .chart-section",
    )
  ) {
    return true;
  }
  return false;
}

export function bindTouchViewportLock(root: HTMLElement): () => void {
  let startX = 0;
  let startY = 0;
  let tracking = false;

  const onTouchStart = (event: TouchEvent) => {
    if (event.touches.length !== 1) {
      tracking = false;
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;
    startX = touch.clientX;
    startY = touch.clientY;
    tracking = true;
  };

  const onTouchMove = (event: TouchEvent) => {
    // Multi-touch outside the chart should never pinch-zoom the page shell.
    if (event.touches.length >= 2) {
      if (!isNativeTouchInteractive(event.target) && event.cancelable) {
        event.preventDefault();
      }
      return;
    }
    if (!tracking || event.touches.length !== 1) return;
    if (isNativeTouchInteractive(event.target)) return;

    const touch = event.touches[0];
    if (!touch) return;
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;

    const axis: "x" | "y" = Math.abs(dy) >= Math.abs(dx) ? "y" : "x";
    const delta = axis === "y" ? dy : dx;

    let node: HTMLElement | null =
      event.target instanceof HTMLElement
        ? event.target
        : event.target instanceof Node
          ? event.target.parentElement
          : null;

    while (node && node !== document.documentElement) {
      if (node === document.body) break;
      if (canScrollAxis(node, axis, delta)) {
        return;
      }
      if (node === root) break;
      node = node.parentElement;
    }

    if (event.cancelable) {
      event.preventDefault();
    }
  };

  const onTouchEnd = () => {
    tracking = false;
  };

  root.addEventListener("touchstart", onTouchStart, { passive: true, capture: true });
  root.addEventListener("touchmove", onTouchMove, { passive: false, capture: true });
  root.addEventListener("touchend", onTouchEnd, { passive: true, capture: true });
  root.addEventListener("touchcancel", onTouchEnd, { passive: true, capture: true });

  return () => {
    root.removeEventListener("touchstart", onTouchStart, true);
    root.removeEventListener("touchmove", onTouchMove, true);
    root.removeEventListener("touchend", onTouchEnd, true);
    root.removeEventListener("touchcancel", onTouchEnd, true);
  };
}
