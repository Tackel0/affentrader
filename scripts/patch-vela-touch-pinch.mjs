import { promises as fs } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dist = path.dirname(require.resolve("@luxalgo/vela"));
const info = JSON.parse(await fs.readFile(path.join(dist, "../package.json"), "utf8"));
if (info.version !== "0.11.2") {
  throw new Error(`Review the touch pinch adapter before using Vela ${info.version}.`);
}

const marker = "/* Affentrader iOS touch pinch v1 */";

const depsAnchor = "getCoords: () => this.coords,";
const depsPatched =
  "getCoords: () => this.coords, clampBarSpacing: (spacing) => this.clampViewport(spacing, this.coords.getViewport().rightOffset).barSpacing,";

const startRegionAnchor =
  'if (this.touches.size === 1 && this.dragging && (this.region === "data" || this.region === "crosshair")) {';
const startRegionPatched =
  'if (this.touches.size === 1 && this.dragging && (this.region === "data" || this.region === "crosshair" || this.region === "price" || this.region === "time")) {';

const beginDistAnchor = "this.pinchStartDist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));";
const beginDistPatched =
  `${marker} const rawStartDist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)); this.pinchStartDist = rawStartDist; this.pinchSmoothDist = rawStartDist; this.pinchSmoothMidX = (a.x + b.x) / 2;`;

const applyPinchAnchor =
  "const barSpacing = pinchBarSpacing(this.pinchStartBarSpacing, this.pinchStartDist, Math.hypot(a.x - b.x, a.y - b.y));\n    const vp = coords.getViewport();\n    const pitchScale = vp.barSpacing > 0 ? coords.pxPerBar() / vp.barSpacing : 1;\n    const midX = (a.x + b.x) / 2;\n    this.deps.apply({\n      barSpacing,\n      rightOffset: pinchPinnedRightOffset(this.pinchAnchorLogical, coords.barCount, coords.width, midX, barSpacing * pitchScale)\n    });";

const applyPinchAltAnchor = applyPinchAnchor.replaceAll("\n    ", "\n      ");

const makeApplyPinchPatched = (indent) =>
  [
    "const rawDist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));",
    "const rawMidX = (a.x + b.x) / 2;",
    "const smoothDist = typeof this.pinchSmoothDist === \"number\" ? this.pinchSmoothDist * 0.35 + rawDist * 0.65 : rawDist;",
    "const smoothMidX = typeof this.pinchSmoothMidX === \"number\" ? this.pinchSmoothMidX * 0.35 + rawMidX * 0.65 : rawMidX;",
    "this.pinchSmoothDist = smoothDist;",
    "this.pinchSmoothMidX = smoothMidX;",
    "const pad = 36;",
    "const ratio = (smoothDist + pad) / (Math.max(1, this.pinchStartDist) + pad);",
    "const rawBarSpacing = clampBarSpacing(this.pinchStartBarSpacing * ratio);",
    "const barSpacing = this.deps.clampBarSpacing ? this.deps.clampBarSpacing(rawBarSpacing) : rawBarSpacing;",
    "const vp = coords.getViewport();",
    "const pitchScale = vp.barSpacing > 0 ? coords.pxPerBar() / vp.barSpacing : 1;",
    "this.deps.apply({",
    "  barSpacing,",
    "  rightOffset: pinchPinnedRightOffset(this.pinchAnchorLogical, coords.barCount, coords.width, smoothMidX, barSpacing * pitchScale)",
    "});",
  ].join(`\n${indent}`);

const onUpPinchAnchor =
  'this.region = "data";\n          this.verticalPan = false;\n          this.startX = rest.x;';
const onUpPinchAltAnchor = onUpPinchAnchor.replaceAll("\n          ", "\n            ");
const makeOnUpPinchPatched = (indent) =>
  `this.region = "data";\n${indent}this.postPinchUntil = e.timeStamp + 110;\n${indent}this.verticalPan = false;\n${indent}this.startX = rest.x;`;

const onMoveDataAnchor =
  "const coords = this.deps.getCoords();\n          const vp = coords.getViewport();\n          const dx = x - this.startX;";
const onMoveDataAltAnchor = onMoveDataAnchor.replaceAll("\n          ", "\n            ");
const makeOnMoveDataPatched = (indent) =>
  [
    "const coords = this.deps.getCoords();",
    "const vp = coords.getViewport();",
    "if (this.postPinchUntil && e.timeStamp < this.postPinchUntil) {",
    "  this.startX = x; this.startY = y; this.startRightOffset = vp.rightOffset; this.lastX = x; this.lastT = e.timeStamp; this.vx = 0;",
    "  return;",
    "}",
    "const dx = x - this.startX;",
  ].join(`\n${indent}`);

const changes = [];
let found = 0;

for (const name of await fs.readdir(dist)) {
  if (!/\.(?:js|cjs)$/.test(name) || name.endsWith(".min.js")) continue;
  const file = path.join(dist, name);
  const source = await fs.readFile(file, "utf8");
  const isVela = source.includes(beginDistAnchor) || source.includes(marker);
  if (!isVela) continue;
  found++;

  if (source.includes(marker)) continue;

  let next = source;
  if (next.split(depsAnchor).length !== 2) throw new Error(`Unexpected deps anchor in ${name}.`);
  next = next.replace(depsAnchor, depsPatched);

  if (next.split(startRegionAnchor).length !== 2) throw new Error(`Unexpected pinch region anchor in ${name}.`);
  next = next.replace(startRegionAnchor, startRegionPatched);

  if (next.split(beginDistAnchor).length !== 2) throw new Error(`Unexpected beginPinch anchor in ${name}.`);
  next = next.replace(beginDistAnchor, beginDistPatched);

  const isGlobal = name === "vela.global.js";
  const pinchTarget = isGlobal ? applyPinchAltAnchor : applyPinchAnchor;
  if (next.split(pinchTarget).length !== 2) throw new Error(`Unexpected applyPinch anchor in ${name}.`);
  next = next.replace(pinchTarget, makeApplyPinchPatched(isGlobal ? "      " : "    "));

  const upTarget = isGlobal ? onUpPinchAltAnchor : onUpPinchAnchor;
  if (next.split(upTarget).length !== 2) throw new Error(`Unexpected onUp pinch anchor in ${name}.`);
  next = next.replace(upTarget, makeOnUpPinchPatched(isGlobal ? "            " : "          "));

  const moveTarget = isGlobal ? onMoveDataAltAnchor : onMoveDataAnchor;
  if (next.split(moveTarget).length !== 2) throw new Error(`Unexpected onMove data anchor in ${name}.`);
  next = next.replace(moveTarget, makeOnMoveDataPatched(isGlobal ? "            " : "          "));

  if (next !== source) changes.push({ file, source: next });
}

if (found !== 5) {
  throw new Error(`Expected five Vela 0.11.2 touch pinch bundles; found ${found}.`);
}

for (const { file, source } of changes) {
  const temporary = `${file}.affentrader-tmp`;
  await fs.writeFile(temporary, source, "utf8");
  await fs.rename(temporary, file);
}

if (changes.length) {
  process.stdout.write(`Vela touch pinch: adapted ${changes.length} pinned bundles.\n`);
}
