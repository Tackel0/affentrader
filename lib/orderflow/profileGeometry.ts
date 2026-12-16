/** Preserve fractional rows at low zoom. An enforced 1px minimum stacks adjacent bins. */
export function profileBand(a: number, b: number, bounds: { top: number; height: number }) {
  const span = Math.abs(b - a);
  const gap = span >= 4 ? 1 : 0;
  const top = Math.max(bounds.top, Math.min(a, b) + gap / 2);
  const bottom = Math.min(bounds.top + bounds.height, Math.max(a, b) - gap / 2);
  if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom <= top) return;
  return { top, height: bottom - top };
}

/** Node detection reports the lower edge. Draw at the canonical price center of that row. */
export function profileNodeCenter(profile: { edges: number[]; centers: number[] }, lower: number) {
  return profile.centers[profile.edges.indexOf(lower)] ?? lower;
}

/** Callers supply labels in priority order, before sorting by projected price. */
export function placeProfileLabels(labels: { y: number }[], bounds: { top: number; height: number }, spacing: number) {
  const first = bounds.top + 8, last = bounds.top + bounds.height - 8;
  const capacity = Math.max(0, 1 + Math.floor((last - first) / spacing));
  if (labels.length > capacity) labels.length = capacity;
  labels.sort((a, b) => a.y - b.y);
  let next = first;
  for (let i = 0; i < labels.length; i++) {
    const limit = last - (labels.length - 1 - i) * spacing;
    labels[i].y = Math.min(limit, Math.max(next, labels[i].y));
    next = labels[i].y + spacing;
  }
}
