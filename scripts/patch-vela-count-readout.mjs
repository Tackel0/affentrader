import { promises as fs } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const dist = path.dirname(createRequire(import.meta.url).resolve("@luxalgo/vela"));
if (JSON.parse(await fs.readFile(path.join(dist, "../package.json"), "utf8")).version !== "0.11.2") throw new Error("Review native count readout formatting before upgrading Vela.");
const original = 'if (pane && model.percentBaseline === "own") {';
const patched = `if (Number.isSafeInteger(value) && afCountModel(model)) { /* Affentrader: keep counts independent of the price scale. */
        formatted = (this.scene.format ?? ENGLISH_FORMAT).price(value, { decimals: 0, mode: "price", surface: fmtSurface });
      } else ${original}`;
const changes = []; let found = 0;
for (const name of await fs.readdir(dist)) {
  if (!/\.(?:js|cjs)$/.test(name) || name.endsWith(".min.js")) continue;
  const file = path.join(dist, name), source = await fs.readFile(file, "utf8");
  const variant = name === "vela.global.js" ? patched.replaceAll("\n", "\n  ") : patched;
  const count = source.split(original).length - 1, ready = source.split(variant).length - 1;
  if (!count) continue;
  if (count !== 1 || ready > 1) throw new Error(`Ambiguous native count readout anchor in ${name}.`);
  found++;
  if (!ready) changes.push({ file, source: source.replace(original, variant) });
}
if (found !== 5) throw new Error(`Expected five native count readout bundles, found ${found}.`);
for (const { file, source } of changes) {
  const temporary = `${file}.affentrader-tmp`;
  await fs.writeFile(temporary, source); await fs.rename(temporary, file);
}
if (changes.length) process.stdout.write(`Vela count readouts: adapted ${changes.length} pinned bundles.\n`);
