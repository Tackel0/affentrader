import type { InputSchema } from "@luxalgo/vela";

export function visibleProfileInputs(): InputSchema[] {
  return [
    { key: "rows", title: "Rows", type: "int", defval: 24, min: 2, max: 400, step: 1 },
    { key: "widthPct", title: "Width %", type: "int", defval: 30, min: 5, max: 90, step: 1 },
    { key: "upColor", title: "Up color", type: "color", defval: "#2962ff" },
    { key: "downColor", title: "Down color", type: "color", defval: "#f23645" },
    { key: "showPoc", title: "Point of control", type: "bool", defval: true },
    { key: "valueAreaPct", title: "Value area %", type: "int", defval: 70, min: 0, max: 100, step: 1 },
    { key: "volumeSource", title: "Volume source", type: "string", defval: "OHLCV estimate", options: ["OHLCV estimate", "Classified executions"] },
  ];
}
