import { expect, it } from "vitest";
import { noiseFacts, followThrough } from "@/lib/terminal/noiseFacts";
import { buildNoiseDataset } from "@/lib/terminal/noiseMeter";

function history(prices: number[]) {
  return buildNoiseDataset(prices.map((close, i) => ({
    session: new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10),
    open: close, high: close, low: close, close, volume: 0,
  }))).observations;
}

it("counts tied losses, excluding the current date and unavailable metrics", () => {
  const facts = noiseFacts(history([100, 90, 100, 80, 100, 90]));
  expect(facts.find(f => f.label === "Tagesrendite")).toMatchObject({
    matches: [0, 2], total: 4, lower: true, frequency: 0.5,
  });
  expect(facts.some(f => f.unit === "volume")).toBe(false);
  expect(facts.some(f => f.label.includes("5 Handelstage"))).toBe(false);
  expect(noiseFacts([])).toEqual([]);
});

it("ranks new extremes first and counts only complete rolling windows", () => {
  const facts = noiseFacts(history([100, 101, 102, 103, 104, 105, 150]));
  expect(facts[0].matches).toEqual([]);
  expect(facts.find(f => f.label.includes("5 Handelstage"))).toMatchObject({ total: 1, matches: [] });
});

it("uses forward closes, excludes incomplete cases and handles even medians", () => {
  const days = history([90, 100, 110, 99, 100, 105, 120]);
  const result = followThrough(days, [0, 1, 5], 1);
  expect(result.cases).toHaveLength(2);
  expect(result.wins).toBe(1);
  expect(result.median).toBeCloseTo(0);
  expect(followThrough(days, [0, 1], 5).median).toBeCloseTo(20);
  expect(followThrough(days, [0, 1], 21).median).toBeNull();
});
