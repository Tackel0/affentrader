import { promises as fs } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const dist = path.dirname(createRequire(import.meta.url).resolve("@luxalgo/vela"));
const info = JSON.parse(await fs.readFile(path.join(dist, "../package.json"), "utf8"));
if (info.version !== "0.11.2") throw new Error("Review drawing clone adaptation before upgrading Vela.");

const hitboxMarker = "/* Affentrader drawing hitboxes v1 */";
const marker = "/* Affentrader drawing clone v1 */";

const changes = [];
let found = 0;

for (const name of await fs.readdir(dist)) {
  if (!/\.(?:js|cjs)$/.test(name) || name.endsWith(".min.js")) continue;
  const file = path.join(dist, name);
  const source = await fs.readFile(file, "utf8");
  const hasMarker = source.includes(marker);
  const hasHitboxMarker = source.includes(hitboxMarker);
  if (!hasMarker && !hasHitboxMarker) continue;

  found++;
  if (hasMarker) continue;

  let next = source;

  // 1. Forward Ctrl/Cmd modifier from PointerController.onDown into drawingsClaim
  const pointerDownClaimRe =
    /if \(e\.button === 0 && this\.drawings && this\.deps\.drawingsClaim\?\.\(x, y\)\) \{/;
  if (!pointerDownClaimRe.test(next)) {
    throw new Error(`Missing PointerController drawingsClaim call in ${name}.`);
  }
  next = next.replace(
    pointerDownClaimRe,
    "if (e.button === 0 && this.drawings && this.deps.drawingsClaim?.(x, y, e.ctrlKey || e.metaKey)) {",
  );

  // 2. Forward `mod` through NativeRenderer -> UserDrawings.claim
  const rendererClaimRe =
    /drawingsClaim: \(x, y\) => this\.userDrawings\?\.claim\(x, y\) \?\? false,/;
  if (!rendererClaimRe.test(next)) {
    throw new Error(`Missing NativeRenderer drawingsClaim wiring in ${name}.`);
  }
  next = next.replace(
    rendererClaimRe,
    "drawingsClaim: (x, y, mod = false) => this.userDrawings?.claim(x, y, mod) ?? false,",
  );

  // 3. Forward `mod` from UserDrawings.claim to DrawingInteraction.claim
  const udClaimRe =
    /^([ \t]*)claim\(x, y\) \{\n\1  if \(this\.measureMode \|\| this\.eraserMode\) return true;\n\1  if \(this\.magnifierChipAt\(x, y\)\) return true;\n\1  return this\.interaction\.claim\(x, y\);\n\1\}/m;
  if (!udClaimRe.test(next)) {
    throw new Error(`Missing UserDrawings.claim anchor in ${name}.`);
  }
  next = next.replace(
    udClaimRe,
    `$1claim(x, y, mod = false) {\n$1  if (this.measureMode || this.eraserMode) return true;\n$1  if (this.magnifierChipAt(x, y)) return true;\n$1  return this.interaction.claim(x, y, mod);\n$1}`,
  );

  // 4. Allow Ctrl/Cmd+Drag to claim any unlocked drawing (even unselected) for drag-cloning,
  //    while keeping plain drag select-first so unselected drawings never steal chart pan.
  const diClaimRe =
    /^([ \t]*)claim\(x, y\) \{\n\1  if \(this\.deps\.activeTool\(\) != null \|\| this\.state\.kind !== "idle"\) return true;\n\1  const hit = this\.hitAt\(x, y\);\n\1  if \(!hit \|\| hit\.locked\) return false;\n\1  return this\.deps\.selectedIds\(\)\.has\(hit\.id\);\n\1\}/m;
  if (!diClaimRe.test(next)) {
    throw new Error(`Missing DrawingInteraction.claim anchor in ${name}.`);
  }
  next = next.replace(
    diClaimRe,
    `$1claim(x, y, mod = false) {\n$1  ${marker}\n$1  if (this.deps.activeTool() != null || this.state.kind !== "idle") return true;\n$1  const hit = this.hitAt(x, y);\n$1  if (!hit || hit.locked) return false;\n$1  if (mod) return true;\n$1  return this.deps.selectedIds().has(hit.id);\n$1}`,
  );

  // 5. On Ctrl/Cmd+pointerdown over a drawing, force body drag (`handle = -1`) so dragging
  //    always clones the whole object even on 1-anchor lines (hline/vline) or near handles.
  const handleDownRe = /const handle = hit\.hitHandle\(x, y, proj, AF_HANDLE_TOLERANCE\(\)\);/;
  if (!handleDownRe.test(next)) {
    throw new Error(`Missing DrawingInteraction.down handle anchor in ${name}.`);
  }
  next = next.replace(
    handleDownRe,
    "const handle = mod ? -1 : hit.hitHandle(x, y, proj, AF_HANDLE_TOLERANCE());",
  );

  changes.push({ file, source: next });
}

if (found !== 5) throw new Error(`Expected five pinned Vela bundles for drawing clone; found ${found}.`);
for (const { file, source } of changes) {
  const temp = `${file}.affentrader-tmp`;
  await fs.writeFile(temp, source);
  await fs.rename(temp, file);
}
if (changes.length) {
  process.stdout.write(`Vela drawing clone: adapted ${changes.length} pinned bundles.\n`);
}
