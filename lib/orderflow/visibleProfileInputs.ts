import type { InputSchema } from "@luxalgo/vela";

export function visibleProfileInputs(): InputSchema[] {
  return [
    { key: "rows", title: "Rows", type: "int", defval: 24, min: 2, max: 400, step: 1 },
    { key: "widthPct", title: "Width %", type: "int", defval: 30, min: 5, max: 90, step: 1 },
    { key: "valueAreaPct", title: "Value area %", type: "int", defval: 70, min: 0, max: 100, step: 1 },
    { key: "volumeSource", title: "Volume source", type: "string", defval: "OHLCV estimate", options: ["OHLCV estimate", "Classified executions"] },
    { key: "showHistogram", title: "Histogram", type: "bool", defval: true },
    { key: "showPoc", title: "Point of control (POC)", type: "bool", defval: true },
    { key: "showValueArea", title: "Value area shading", type: "bool", defval: true },
    { key: "showValueAreaLines", title: "Value area lines (VAH / VAL)", type: "bool", defval: false },
    { key: "showHvn", title: "High Volume Nodes (HVN)", type: "bool", defval: false },
    { key: "showLvn", title: "Low Volume Nodes (LVN)", type: "bool", defval: false },
    { key: "showNodeLabels", title: "HVN / LVN labels", type: "bool", defval: true },
    { key: "upColor", title: "Up color", type: "color", defval: "#2962ff", tab: "Style" },
    { key: "downColor", title: "Down color", type: "color", defval: "#f23645", tab: "Style" },
    { key: "hvnColor", title: "HVN color", type: "color", defval: "#38bdf8", tab: "Style" },
    { key: "lvnColor", title: "LVN color", type: "color", defval: "#f59e0b", tab: "Style" },
  ];
}
