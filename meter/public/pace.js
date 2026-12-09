// Pace maths shared by the dashboard (browser) and the tests (Node).
// A "meter" is { id, label, utilization (0-100), resets_at (ISO), window_seconds }.

export const ON_PACE_BAND = 5; // percentage points either side of "on pace"

const LABELS = {
  five_hour: "5-hour session",
  seven_day: "Weekly (all models)",
  seven_day_opus: "Weekly – Opus",
  seven_day_sonnet: "Weekly – Sonnet",
  seven_day_oauth_apps: "Weekly – apps",
};

export function windowSecondsFor(id) {
  const k = String(id).toLowerCase();
  const h = k.match(/(\d+)_?hour/);
  if (h) return Number(h[1]) * 3600;
  if (k.includes("five_hour")) return 5 * 3600;
  const d = k.match(/(\d+)_?day/);
  if (d) return Number(d[1]) * 86400;
  if (k.includes("seven_day") || k.includes("week")) return 7 * 86400;
  if (k.includes("month")) return 30 * 86400;
  return 7 * 86400;
}

export function labelFor(id) {
  if (LABELS[id]) return LABELS[id];
  return String(id)
    .replace(/_/g, " ")
    .replace(/\bseven day\b/i, "Weekly –")
    .replace(/\bfive hour\b/i, "5-hour –")
    .replace(/\s+/g, " ")
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/–\s*$/, "")
    .trim();
}

// Turn the raw usage JSON (whatever shape it has) into a list of meters.
// Any object with a numeric `utilization` counts as a meter.
export function normaliseUsage(raw) {
  const meters = [];
  if (!raw || typeof raw !== "object") return meters;
  for (const [id, v] of Object.entries(raw)) {
    if (!v || typeof v !== "object") continue;
    const u = v.utilization ?? v.percent ?? v.used_percent;
    if (typeof u !== "number" || !isFinite(u)) continue;
    meters.push({
      id,
      label: labelFor(id),
      utilization: u,
      resets_at: v.resets_at ?? v.reset_at ?? null,
      window_seconds: v.window_seconds ?? windowSecondsFor(id),
    });
  }
  const order = (m) => (m.id === "five_hour" ? 0 : m.id === "seven_day" ? 1 : 2);
  return meters.sort((a, b) => order(a) - order(b) || a.id.localeCompare(b.id));
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// Core comparison: how far through the window vs how much is used.
export function computePace(meter, nowMs = Date.now()) {
  const used = clamp(Number(meter.utilization) || 0, 0, 100);
  const windowMs = (meter.window_seconds || windowSecondsFor(meter.id)) * 1000;
  const resetMs = meter.resets_at ? Date.parse(meter.resets_at) : NaN;

  if (!isFinite(resetMs)) {
    // Window hasn't started (no reset time yet) – nothing used, no clock running.
    return { used, elapsedPct: null, status: used > 0 ? "unknown" : "idle",
      delta: null, remainingMs: null, runOutMs: null, spareAtReset: null, perHourLeft: null };
  }

  const startMs = resetMs - windowMs;
  const elapsedMs = clamp(nowMs - startMs, 0, windowMs);
  const remainingMs = Math.max(0, resetMs - nowMs);
  const elapsedPct = (elapsedMs / windowMs) * 100;
  const delta = used - elapsedPct; // +ve = ahead of pace (using faster than time)

  let status;
  if (used >= 100) status = "out";
  else if (delta > ON_PACE_BAND) status = "over";
  else if (delta < -ON_PACE_BAND) status = "under";
  else status = "on";

  // Straight-line projection at the average rate so far.
  let runOutMs = null, spareAtReset = null;
  if (used > 0 && elapsedMs > 0) {
    const msPerPct = elapsedMs / used;
    const hitFullAt = startMs + msPerPct * 100;
    if (hitFullAt < resetMs) runOutMs = Math.max(hitFullAt, nowMs);
    else spareAtReset = Math.max(0, 100 - (used * windowMs) / elapsedMs);
  } else if (used === 0) {
    spareAtReset = 100;
  }

  const hoursLeft = remainingMs / 3600000;
  const perHourLeft = hoursLeft > 0 ? (100 - used) / hoursLeft : null;

  return { used, elapsedPct, status, delta, remainingMs, runOutMs, spareAtReset, perHourLeft, startMs, resetMs };
}

export function formatDuration(ms) {
  if (ms == null) return "–";
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60), m = mins % 60;
  if (h < 48) return m ? `${h}h ${m}m` : `${h}h`;
  const d = Math.floor(h / 24), hh = h % 24;
  return hh ? `${d}d ${hh}h` : `${d}d`;
}
