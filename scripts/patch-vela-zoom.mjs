import { promises as fs } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dist = path.dirname(require.resolve("@luxalgo/vela"));
const info = JSON.parse(await fs.readFile(path.join(dist, "../package.json"), "utf8"));
if (info.version !== "0.11.2") {
  throw new Error(`Review the wheel zoom adapter before using Vela ${info.version}.`);
}

const depsAnchor = "getCoords: () => this.coords,";
const depsPatched = "getCoords: () => this.coords, getTargetBarSpacing: () => this.targetBarSpacing,";

const wheelAnchor = "const target = clampBarSpacing(vp.barSpacing * Math.exp(-e.deltaY * WHEEL_ZOOM_K));";
const wheelMarker = "/* Affentrader wheel zoom normalization v1 */";
const wheelPatched = `${wheelMarker} const normDy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * 320 : (e.ctrlKey || e.metaKey) ? e.deltaY * 5 : e.deltaY; const clampedDy = Math.max(-420, Math.min(420, normDy)); const curTarget = this.deps.getTargetBarSpacing?.(); const zoomBase = typeof curTarget === "number" && Number.isFinite(curTarget) && curTarget > 0 ? curTarget : vp.barSpacing; const target = clampBarSpacing(zoomBase * Math.exp(-clampedDy * WHEEL_ZOOM_K));`;

const changes = [];
let found = 0;

for (const name of await fs.readdir(dist)) {
  if (!/\.(?:js|cjs)$/.test(name) || name.endsWith(".min.js")) continue;
  const file = path.join(dist, name);
  const source = await fs.readFile(file, "utf8");
  const hasWheel = source.includes(wheelAnchor) || source.includes(wheelMarker);
  if (!hasWheel) continue;
  found++;

  let next = source;
  if (!next.includes(depsPatched)) {
    if (next.split(depsAnchor).length !== 2) {
      throw new Error(`Unexpected InputController deps anchor in ${name}.`);
    }
    next = next.replace(depsAnchor, depsPatched);
  }
  if (!next.includes(wheelMarker)) {
    if (next.split(wheelAnchor).length !== 2) {
      throw new Error(`Unexpected wheel zoom anchor in ${name}.`);
    }
    next = next.replace(wheelAnchor, wheelPatched);
  }

  if (next !== source) changes.push({ file, source: next });
}

if (found !== 5) {
  throw new Error(`Expected five Vela 0.11.2 wheel zoom bundles; found ${found}.`);
}

for (const { file, source } of changes) {
  const temporary = `${file}.affentrader-tmp`;
  await fs.writeFile(temporary, source, "utf8");
  await fs.rename(temporary, file);
}

if (changes.length) {
  process.stdout.write(`Vela wheel zoom: adapted ${changes.length} pinned bundles.\n`);
}
