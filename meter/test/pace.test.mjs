import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computePace, normaliseUsage, windowSecondsFor, formatDuration } from "../public/pace.js";

const H = 3600e3;
const NOW = Date.parse("2026-12-07T07:00:00Z");

test("your example: 2h into 5h, 60% used → over pace by 20 pts", () => {
  const p = computePace({ id: "five_hour", utilization: 60, resets_at: new Date(NOW + 3 * H).toISOString() }, NOW);
  assert.equal(Math.round(p.elapsedPct), 40);
  assert.equal(Math.round(p.delta), 20);
  assert.equal(p.status, "over");
  // 60% in 2h → 100% after 3h20m from start → 1h20m from now, 1h40m before reset
  assert.equal(Math.round((p.runOutMs - NOW) / 60000), 80);
  assert.equal(p.spareAtReset, null);
  assert.equal(Math.round(p.perHourLeft), 13); // 40% over 3h
});

test("under pace projects spare at reset", () => {
  const p = computePace({ id: "seven_day", utilization: 20, resets_at: new Date(NOW + 3.5 * 24 * H).toISOString() }, NOW);
  assert.equal(Math.round(p.elapsedPct), 50);
  assert.equal(p.status, "under");
  assert.equal(p.runOutMs, null);
  assert.equal(Math.round(p.spareAtReset), 60);
});

test("within ±5 pts is on pace; 100% is out", () => {
  const r = new Date(NOW + 2.5 * H).toISOString();
  assert.equal(computePace({ id: "five_hour", utilization: 53, resets_at: r }, NOW).status, "on");
  assert.equal(computePace({ id: "five_hour", utilization: 100, resets_at: r }, NOW).status, "out");
});

test("no reset time = window not started", () => {
  const p = computePace({ id: "five_hour", utilization: 0, resets_at: null }, NOW);
  assert.equal(p.status, "idle");
  assert.equal(p.elapsedPct, null);
});

test("normalises the usage JSON and ignores non-meters", () => {
  const m = normaliseUsage({
    seven_day_opus: { utilization: 5, resets_at: "2026-12-10T00:00:00Z" },
    five_hour: { utilization: 12.5, resets_at: "2026-12-07T09:00:00Z" },
    seven_day: { utilization: 30, resets_at: "2026-12-10T00:00:00Z" },
    extra_usage: { is_enabled: false },
    seven_day_sonnet: null,
  });
  assert.deepEqual(m.map((x) => x.id), ["five_hour", "seven_day", "seven_day_opus"]);
  assert.equal(m[0].label, "5-hour session");
  assert.equal(m[2].label, "Weekly – Opus");
});

test("window lengths and durations", () => {
  assert.equal(windowSecondsFor("five_hour"), 5 * 3600);
  assert.equal(windowSecondsFor("seven_day_fable"), 7 * 86400);
  assert.equal(windowSecondsFor("24_hour"), 24 * 3600);
  assert.equal(formatDuration(80 * 60000), "1h 20m");
  assert.equal(formatDuration(3 * 24 * H + 2 * H), "3d 2h");
});

test("extension copy of pace.js matches the dashboard's", () => {
  const a = readFileSync(new URL("../public/pace.js", import.meta.url), "utf8");
  const b = readFileSync(new URL("../extension/pace.js", import.meta.url), "utf8");
  assert.equal(a, b, "run: cp public/pace.js extension/pace.js");
});
