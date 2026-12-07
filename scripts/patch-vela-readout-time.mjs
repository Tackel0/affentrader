import { promises as fs } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const dist = path.dirname(createRequire(import.meta.url).resolve("@luxalgo/vela"));
if (JSON.parse(await fs.readFile(path.join(dist, "../package.json"), "utf8")).version !== "0.11.2") throw new Error("Review the selected-bar timestamp adapter before upgrading Vela.");
const anchor = "return { date: parts.date, time: parts.time, ohlc: this.dataWindowOHLC(bar, pricePane), groups };";
const variants = [anchor, anchor.replaceAll("parts.", "parts8.")].map(original => ({
  original,
  patched: `const last = this.bars[this.bars.length - 1];
    ${original.replace("return { ", `return { /* Affentrader selected-bar timestamp v4 */
      barTime: bar?.time,
      seriesRange: { first: this.bars[0].time, last: last.time, count: this.bars.length, high: last.high, low: last.low, open: last.open, close: last.close, volume: last.volume },
      `)}`,
}));
let found = 0; const changes = [];
for (const name of await fs.readdir(dist)) {
  if (!/\.(?:js|cjs)$/.test(name) || name.endsWith(".min.js")) continue;
  const file = path.join(dist, name), source = await fs.readFile(file, "utf8");
  const variant = variants.find(({ original, patched }) => source.includes(original) || source.includes(patched));
  if (!variant) continue;
  const matches = [variant.original, variant.patched].filter(text => source.includes(text));
  if (matches.length !== 1 || source.split(matches[0]).length !== 2) throw new Error(`Unexpected selected-bar readout in ${name}.`);
  found++; if (matches[0] !== variant.patched) changes.push({ file, source: source.replace(matches[0], variant.patched) });
}
if (found !== 5) throw new Error(`Expected five selected-bar readouts; found ${found}.`);
for (const { file, source } of changes) { const temp = `${file}.affentrader-tmp`; await fs.writeFile(temp, source); await fs.rename(temp, file); }
if (changes.length) process.stdout.write(`Vela selected-bar timestamp: adapted ${changes.length} pinned readouts.\n`);
