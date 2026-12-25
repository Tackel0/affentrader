import {promises as fs} from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url),dist=path.dirname(require.resolve("@luxalgo/vela"));
const info=JSON.parse(await fs.readFile(path.join(dist,"../package.json"),"utf8"));
if(info.version!=="0.11.2")throw new Error(`Review the native viewport adapter before using Vela ${info.version}.`);
const original="var MIN_BAR_SPACING = 0.5;",legacy="/* Affentrader: fit the bounded 20000-bar window on narrow charts. */ var MIN_BAR_SPACING = 0.01;",patched="/* Affentrader: fit the bounded 20000-bar window on narrow charts. */ var MIN_BAR_SPACING = 0.001;";
const clamp = "const bs = Math.max(MIN_BAR_SPACING, Math.min(maxBs, barSpacing));";
const bounded = "const minBs = Math.max(MIN_BAR_SPACING, Math.min(maxBs, W / ((n + 6) * scale)));";
const relaxedBounded = "const minBs = Math.max(MIN_BAR_SPACING, Math.min(maxBs, W / (Math.max(n * 1.35, n + 40) * scale)));";
const changes=[];let found=0;
for(const name of await fs.readdir(dist)){
  if(!/\.(?:js|cjs)$/.test(name)||name.endsWith(".min.js"))continue;
  const file=path.join(dist,name),source=await fs.readFile(file,"utf8");
  const count=source.split(original).length-1,ready=source.split(patched).length-1,previous=source.split(legacy).length-1;
  if(count+ready+previous===0)continue;
  if(count+ready+previous!==1)throw new Error(`Unexpected viewport anchor count in ${name}.`);
  found++;
  let updated = count || previous ? source.replace(count ? original : legacy, patched) : source;
  const clamped = updated.split(bounded).length - 1;
  const relaxedClamped = updated.split(relaxedBounded).length - 1;
  const unclamped = updated.split(clamp).length - 1;
  if (clamped + relaxedClamped + unclamped !== 1) throw new Error(`Unexpected zoom-out clamp in ${name}.`);
  if (relaxedClamped) updated = updated.replace(relaxedBounded, bounded);
  else if (unclamped) updated = updated.replace(clamp, `${bounded} /* Affentrader: zoom out to loaded bars plus six slots. */\n${name === "vela.global.js" ? "      " : "    "}const bs = Math.max(minBs, Math.min(maxBs, barSpacing));`);
  if (updated !== source) changes.push({file,source:updated});
}
if(found!==5)throw new Error(`Expected five Vela 0.11.2 viewport bundles; found ${found}.`);
for(const {file,source} of changes){
  // Replace the directory entry instead of modifying a potentially shared package hardlink.
  const temporary=`${file}.affentrader-tmp`;
  await fs.writeFile(temporary,source,"utf8");await fs.rename(temporary,file);
}
if(changes.length)process.stdout.write(`Vela viewport: adapted ${changes.length} pinned bundles.\n`);
await import("./patch-vela-readout.mjs");
await import("./patch-vela-color-picker.mjs");
await import("./patch-vela-fixed-profile.mjs");
await import("./patch-vela-touch-pinch.mjs");
await import("./patch-vela-anchored-vwap.mjs");
await import("./patch-vela-settings-navigation.mjs");
await import("./patch-vela-profile-worker.mjs");
await import("./patch-vela-profile-caption.mjs");
await import("./patch-vela-readout-time.mjs");
await import("./patch-vela-study-axis-labels.mjs");
await import("./patch-vela-drawing-paint.mjs");
await import("./patch-vela-layer-animation.mjs");
await import("./patch-vela-count-readout.mjs");
await import("./patch-vela-count-axis.mjs");
await import("./patch-vela-axis-cache.mjs");
await import("./patch-vela-candle-repair.mjs");
await import("./patch-vela-request-paint.mjs");
await import("./patch-vela-canvas-density.mjs");
await import("./patch-vela-indicator-status.mjs");
await import("./patch-vela-drawing-hitboxes.mjs");
await import("./patch-vela-drawing-clone.mjs");
await import("./patch-pine-worker-lifecycle.mjs");
