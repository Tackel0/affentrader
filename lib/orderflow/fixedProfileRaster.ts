import type { EstimatedProfile } from "./fixedProfileModel";

/**
 * Dense fixed profiles can have many price levels per device pixel. Average
 * directional volumes over the portion of each physical scanline they cover.
 * This is only a paint projection. POC and VA lines keep their exact prices.
 */
export function fixedProfileRaster(
  profile: EstimatedProfile,
  edges: number[],
  pane: { top: number; height: number },
  transform: Pick<DOMMatrix, "d" | "f">,
) {
  const { d, f } = transform;
  if (!(d > 0) || !Number.isFinite(d) || !Number.isFinite(f) || !(pane.height > 0)) return;
  const bottom = pane.top + pane.height;
  const start = edges[0], end = edges[edges.length - 1];
  const topY = Math.max(pane.top, Math.min(start, end));
  const bottomY = Math.min(bottom, Math.max(start, end));
  if (!(bottomY > topY)) return;
  const first = Math.floor(topY * d + f);
  const last = Math.ceil(bottomY * d + f);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last <= first || last - first > 16384) return;

  const rows = Array.from({ length: last - first }, () => ({ up: 0, down: 0 }));
  let maxTotal = 0;
  for (let i = 0; i < profile.rows.length; i++) {
    const { up, down } = profile.rows[i];
    if (!(up + down > 0)) continue;
    const from = Math.max(topY, Math.min(edges[i], edges[i + 1])) * d + f;
    const to = Math.min(bottomY, Math.max(edges[i], edges[i + 1])) * d + f;
    if (to <= from) continue;
    for (let y = Math.floor(from); y < to; y++) {
      const fraction = Math.min(to, y + 1) - Math.max(from, y);
      const row = rows[y - first];
      row.up += up * fraction;
      row.down += down * fraction;
      maxTotal = Math.max(maxTotal, row.up + row.down);
    }
  }
  // Keep Vela drawing level lines even if the visible rows are all empty.
  const yEdges = Array.from({ length: rows.length + 1 }, (_, i) => (first + i - f) / d);
  const a = edges[profile.vaFrom], b = edges[profile.vaTo + 1];
  const vaFrom = Math.floor(Math.min(a, b) * d + f) - first;
  const vaTo = Math.ceil(Math.max(a, b) * d + f) - first - 1;
  return { yEdges, profile: { rows, maxTotal: maxTotal || profile.maxTotal, vaFrom, vaTo } };
}
