/** Preserve fractional rows at low zoom. An enforced 1px minimum stacks adjacent bins. */
export function profileBand(a: number, b: number, bounds: { top: number; height: number }) {
  const span = Math.abs(b - a);
  const gap = span >= 4 ? 1 : 0;
  const top = Math.max(bounds.top, Math.min(a, b) + gap / 2);
  const bottom = Math.min(bounds.top + bounds.height, Math.max(a, b) - gap / 2);
  if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom <= top) return;
  return { top, height: bottom - top };
}
