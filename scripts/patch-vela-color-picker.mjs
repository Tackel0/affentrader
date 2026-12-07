import { promises as fs } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const entry = require.resolve("@luxalgo/vela");
const dist = path.dirname(entry);
const { version } = JSON.parse(await fs.readFile(path.join(dist, "../package.json"), "utf8"));
if (version !== "0.11.2") throw new Error(`Review color-picker adapter for Vela ${version}.`);
const uiDist = path.dirname(createRequire(entry).resolve("@luxalgo/vela-ui/color-picker"));
const bundle = await build({ entryPoints: ["lib/chart/colorPickerEnhancement.ts"], bundle: true, write: false,
  format: "iife", globalName: "affentraderColorPicker", minify: true, target: "es2020" });
const begin = "/* Affentrader color fields begin */", end = "/* Affentrader color fields end */";
const helper = `${begin}${bundle.outputFiles[0].text.trim()}${end}`;
const files = [path.join(dist, "vela.global.js"), ...(await fs.readdir(uiDist))
  .filter(name => /^chunk-.*\.js$/.test(name)).map(name => path.join(uiDist, name))];
const changes = [];
let pickers = 0, popovers = 0;
for (const file of files) {
  const name = path.basename(file), original = await fs.readFile(file, "utf8");
  let source = original;
  const indent = name === "vela.global.js" ? "    " : "  ";
  const replace = (before, after) => {
    before = before.replaceAll("\n  ", `\n${indent}`);
    after = after.replaceAll("\n  ", `\n${indent}`);
    if (source.includes(after)) return;
    if (source.split(before).length !== 2) throw new Error(`Unexpected color-picker anchor in ${name}: ${before.slice(0, 70)}`);
    source = source.replace(before, after);
  };
  if (original.includes("this.onReflow = onReflow;")) {
    popovers++;
    replace(
      "      ev.stopPropagation();\n      this.hide();\n    };\n    const onReflow",
      "      markPopoverDismiss(ev); /* Affentrader: keep Escape scoped to the popover. */\n      ev.stopImmediatePropagation();\n      this.hide();\n      this.trigger.focus({ preventScroll: true });\n    };\n    const onReflow",
    );
  }
  if (original.includes("function buildColorPicker(color, theme, onChange, options = {})")) {
    pickers++;
    if (source.includes(begin)) {
      const start = source.indexOf(begin), finish = source.indexOf(end, start);
      if (finish < start || source.split(begin).length !== 2) throw new Error(`Invalid color helper in ${name}.`);
      source = source.slice(0, start) + helper + source.slice(finish + end.length);
    } else {
      const parsed = source.slice(source.indexOf("function buildColorPicker(")).match(/const (parsed\d*) = splitColor\(color\);/)?.[1];
      if (!parsed) throw new Error(`Missing native color parser in ${name}.`);
      const anchor = `  const ${parsed} = splitColor(color);\n  let curHex = ${parsed}.hex6;\n  let curAlpha = ${parsed}.alpha;`;
      replace(anchor, `${anchor}\n  ${helper}\n  let enhancedPicker = null;`);
    }
    replace('      sw.style.position = on ? "relative" : "";\n    }\n  };', '      sw.style.position = on ? "relative" : "";\n    }\n    enhancedPicker?.sync();\n  };');
    replace("      recentSwatches.appendChild(sw);\n    }\n  };", "      recentSwatches.appendChild(sw);\n    }\n    enhancedPicker?.sync();\n  };");
    replace('    pctBox.value = `${Math.round(curAlpha * 100)}%`;\n  };', '    pctBox.value = `${Math.round(curAlpha * 100)}%`;\n    enhancedPicker?.sync();\n  };');
    const connect = name === "vela.global.js" ? "connect6" : "zagSlider.connect";
    replace("  root.append(grid, recentRow, opLabel, opRow);\n  return root;", `  root.append(grid, recentRow, opLabel, opRow);
  enhancedPicker = affentraderColorPicker.installColorPickerFields(root, {
    swatches, recentSwatches, recentColors: () => recents, pctBox, customInput,
    read: () => ({ hex: curHex, alpha: curAlpha }),
    commit: ({ hex, alpha }) => {
      curHex = hex;
      curAlpha = alpha;
      customInput.value = hex;
      paintSelection();
      paintOpacity();
      addRecent(hex);
      renderRecents();
      ${connect}(slider.service, normalizeProps).setValue([alpha]);
      emit();
    }
  });
  return root;`);
    replace("    onChange(combineColor(curHex, curAlpha));", "    onChange(affentraderColorPicker.explicitPickerColor(combineColor(curHex, curAlpha)));");
  }
  if (source !== original) changes.push({ file, source });
}
if (pickers !== 2 || popovers !== 2) throw new Error(`Expected two Vela color pickers and popovers; found ${pickers}/${popovers}.`);
for (const { file, source } of changes) {
  const temporary = `${file}.affentrader-color-tmp`;
  await fs.writeFile(temporary, source, "utf8"); await fs.rename(temporary, file);
}
if (changes.length) process.stdout.write(`Vela color picker: adapted ${changes.length} pinned bundles.\n`);
