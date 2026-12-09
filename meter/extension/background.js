// Claude Meter – background worker.
// Every few minutes: read usage from claude.ai (using your existing sign-in in this
// Chrome), then send ONLY the usage numbers to your dashboard. Your login never leaves Chrome.

import { normaliseUsage, computePace } from "./pace.js";

const DEFAULTS = { dashboardUrl: "", writeKey: "", intervalMin: 5, orgId: "" };
const ALARM = "claude-meter-sync";

async function settings() {
  return { ...DEFAULTS, ...(await chrome.storage.sync.get(Object.keys(DEFAULTS))) };
}

async function schedule() {
  const s = await settings();
  const period = Math.max(3, Number(s.intervalMin) || 5); // ≥3 min keeps Cloudflare's free tier happy
  await chrome.alarms.clear(ALARM);
  chrome.alarms.create(ALARM, { periodInMinutes: period, delayInMinutes: 0.1 });
}

// --- Reading usage -----------------------------------------------------------

// Runs either here, or inside an open claude.ai tab (fallback) – so it must be self-contained.
async function readUsageInPage(orgOverride) {
  const get = async (path) => {
    const r = await fetch("https://claude.ai" + path, { credentials: "include", headers: { accept: "application/json" } });
    if (!r.ok) throw new Error(`${path} → ${r.status}`);
    return r.json();
  };
  // Source 1: the data behind Settings → Usage (all meters, always current).
  let orgId = orgOverride, orgName = null, firstErr;
  try {
    if (!orgId) {
      const orgs = await get("/api/organizations");
      const list = Array.isArray(orgs) ? orgs : [];
      if (!list.length) throw new Error("No Claude organisations found – are you signed in?");
      const pick = list.find((o) => (o.capabilities || []).includes("chat")) || list[0];
      orgId = pick.uuid; orgName = pick.name || null;
    }
    const raw = await get(`/api/organizations/${orgId}/usage`);
    if (raw && typeof raw === "object") return { orgId, orgName, raw: { ...raw, _source: "usage-page" } };
  } catch (e) { firstErr = e; }

  // Source 2 (backup): the limit record each Claude Code session keeps – the same one
  // the Atlas "Usage watch" uses. Only as fresh as your latest Claude Code turn.
  const h = { credentials: "include", headers: { "anthropic-version": "2023-06-01" } };
  const j = async (u) => { const r = await fetch("https://claude.ai" + u, h); if (!r.ok) throw new Error(`${u} → ${r.status}`); return r.json(); };
  const sessions = (await j("/v1/code/sessions?limit=5")).data || [];
  for (const s of sessions) {
    const ev = await j(`/v1/code/sessions/${s.id}/events?limit=300`).catch(() => ({ data: [] }));
    const rl = (ev.data || []).filter((e) => e.event_type === "rate_limit_event")
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
    const wins = rl?.payload?.rate_limit_info?.unifiedWindows;
    if (!wins) continue;
    const raw = { _source: "code-session", _as_of: rl.created_at };
    for (const [k, w] of Object.entries(wins)) {
      if (w && typeof w.utilization === "number") {
        raw[k] = { utilization: w.utilization <= 1 ? w.utilization * 100 : w.utilization,
          resets_at: w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : null };
      }
    }
    return { orgId: orgId || null, orgName, raw };
  }
  throw new Error(`Couldn't read usage (${firstErr ? firstErr.message : "no source"}; no recent Claude Code limit record either)`);
}

async function readUsage(orgOverride) {
  try {
    return { ...(await readUsageInPage(orgOverride)), via: "direct" };
  } catch (directErr) {
    // Fallback: ask an open claude.ai tab to do the same request from inside the site.
    const tabs = await chrome.tabs.query({ url: "https://claude.ai/*" });
    if (!tabs.length) throw new Error(`${directErr.message}. Tip: keep a claude.ai tab open as a fallback.`);
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tabs[0].id }, func: readUsageInPage, args: [orgOverride || ""], world: "MAIN",
    });
    if (!res?.result) throw new Error(`Couldn't read usage (direct: ${directErr.message})`);
    return { ...res.result, via: "tab" };
  }
}

// --- Badge (the little number on the toolbar icon) ---------------------------

const BADGE_COLOURS = { under: "#2f8a4f", on: "#8a7a1f", over: "#c2410c", out: "#b91c1c" };

function setBadge(raw) {
  const m = normaliseUsage(raw).find((x) => x.id === "five_hour") || normaliseUsage(raw)[0];
  if (!m) return chrome.action.setBadgeText({ text: "" });
  const p = computePace(m);
  chrome.action.setBadgeText({ text: String(Math.round(p.used)) });
  chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOURS[p.status] || "#666" });
  const time = p.elapsedPct == null ? "not started" : `${Math.round(p.elapsedPct)}% through`;
  chrome.action.setTitle({ title: `Claude Meter – ${m.label}: ${Math.round(p.used)}% used, ${time}` });
}

// --- Sync --------------------------------------------------------------------

async function sync(reason = "timer") {
  const s = await settings();
  const status = { at: new Date().toISOString(), reason, ok: false, message: "" };
  try {
    const { orgId, orgName, raw, via } = await readUsage(s.orgId);
    status.raw = raw; status.via = via;
    setBadge(raw);
    if (!s.dashboardUrl || !s.writeKey) {
      status.message = "Read usage OK, but the dashboard isn't set up yet (open Options).";
    } else {
      const r = await fetch(s.dashboardUrl.replace(/\/+$/, "") + "/api/ingest", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + s.writeKey },
        body: JSON.stringify({ captured_at: status.at, org: { id: orgId, name: orgName }, raw,
          agent: { name: "claude-meter-extension", version: chrome.runtime.getManifest().version, via } }),
      });
      if (r.status === 401) throw new Error("Dashboard rejected the write key – check Options.");
      if (!r.ok) throw new Error("Dashboard error " + r.status);
      status.ok = true; status.message = "Synced.";
    }
  } catch (e) {
    status.message = String(e.message || e);
    chrome.action.setBadgeText({ text: "!" });
    chrome.action.setBadgeBackgroundColor({ color: "#888" });
  }
  await chrome.storage.local.set({ lastStatus: status });
  return status;
}

chrome.runtime.onInstalled.addListener(() => { schedule(); });
chrome.runtime.onStartup.addListener(() => { schedule(); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) sync("timer"); });
chrome.storage.onChanged.addListener((changes, area) => { if (area === "sync" && changes.intervalMin) schedule(); });

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === "sync-now") { sync("manual").then(reply); return true; }

  // From setup-pickup.js on your dashboard's /setup page: save the address and key.
  if (msg?.type === "setup-pickup") {
    let origin;
    try { origin = new URL(sender.url || sender.tab?.url || "").origin; } catch { return; }
    const okHost = /^https:\/\/claude-meter\.[a-z0-9-]+\.workers\.dev$/i.test(origin);
    if (!okHost || msg.dashboardUrl !== origin || typeof msg.writeKey !== "string" || msg.writeKey.length < 20) return;
    chrome.storage.sync.set({ dashboardUrl: origin, writeKey: msg.writeKey })
      .then(() => sync("setup")).then(reply);
    return true;
  }
});
