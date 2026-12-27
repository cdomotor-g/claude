// Claude Meter Worker: stores usage snapshots from the Chrome extension and
// hands them to the dashboard. Static files (dashboard) live in /public.
//
// Bindings: METER (KV).
// Keys: made once by visiting /setup, kept in KV under "keys". (Optional override:
// WRITE_KEY / READ_KEY secrets in Cloudflare take priority if set.)
// One KV write per snapshot keeps us inside the free tier (1,000 writes/day).

import { handleBackup } from "./backup.js";

const STATE_KEY = "state";
const KEYS_KEY = "keys";
const HISTORY_MAX_AGE_MS = 8 * 86400 * 1000; // a bit more than a week
const HISTORY_MAX_POINTS = 4000;

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...extra },
  });

function bearer(req) {
  const h = req.headers.get("authorization") || "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}

// Constant-time-ish compare so a key can't be guessed by timing.
function safeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function randomKey(bytes) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function getKeys(env) {
  const stored = (await env.METER.get(KEYS_KEY, "json")) || {};
  return {
    write: env.WRITE_KEY || stored.write || "",
    read: env.READ_KEY || stored.read || "",
    createdAt: stored.created_at || null,
  };
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type",
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function setupPage(body) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Claude Meter setup</title>
<meta name="robots" content="noindex">
<style>
 :root{--bg:#f5f4ef;--card:#fff;--ink:#1d1d1b;--muted:#6b6a64;--line:#e3e1d9;--ok:#2f8a4f;--okbg:#e3f3e8;--warn:#c2410c;--warnbg:#fde9dc;--accent:#3d6fd8}
 @media (prefers-color-scheme:dark){:root{--bg:#14161a;--card:#1d2026;--ink:#ecebe6;--muted:#9a998f;--line:#2c3038;--ok:#5cc983;--okbg:#1d3326;--warn:#ff9a5c;--warnbg:#3d2618;--accent:#6b9bff}}
 body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
 main{max-width:620px;margin:0 auto;padding:24px 16px 48px} h1{font-size:22px;margin:0 0 12px}
 .card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;margin:12px 0}
 .ok{background:var(--okbg);color:var(--ok)} .warn{background:var(--warnbg);color:var(--warn)}
 code{word-break:break-all;background:var(--bg);padding:2px 6px;border-radius:6px} a{color:var(--accent)}
 .big{display:inline-block;margin-top:8px;padding:10px 16px;border-radius:10px;background:var(--accent);color:#fff;text-decoration:none;font-weight:600}
 .muted{color:var(--muted);font-size:13px}
</style></head><body><main>${body}</main></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

async function handleSetup(req, env) {
  const origin = new URL(req.url).origin;
  const existing = await getKeys(env);
  if (existing.write && existing.read) {
    return setupPage(`<h1>Claude Meter is already set up</h1>
<div class="card">For safety, the keys are only shown once, on the first visit to this page.</div>
<div class="card"><b>Lost them?</b> In Cloudflare: <i>Storage &amp; Databases → Workers KV → claude-meter → KV Pairs</i>,
delete the entry called <code>keys</code>, then reload this page to make new ones.
(The extension and your bookmarked dashboard link will then need the new keys.)</div>`);
  }
  const keys = { write: randomKey(24), read: randomKey(18), created_at: new Date().toISOString() };
  await env.METER.put(KEYS_KEY, JSON.stringify(keys));
  const dash = `${origin}/?k=${keys.read}`;
  return setupPage(`<h1>Claude Meter – setup</h1>
<div id="cm-setup" data-dashboard-url="${esc(origin)}" data-write-key="${esc(keys.write)}" hidden></div>
<div class="card warn" id="cm-ext-status">Waiting for the Chrome extension… If it's installed, this box turns green within a few seconds.
If it doesn't, install the extension (steps in the README), then <b>copy the write key below</b> into the extension's Options.</div>
<div class="card"><b>1. Your dashboard link</b> (keep it private – it's the key to your dashboard)<br>
<a class="big" href="${esc(dash)}">Open my dashboard</a><br><br>
<span class="muted">Or copy it:</span><br><code>${esc(dash)}</code><br><br>
<span class="muted">On your iPhone: open this link in Safari, wait for the dashboard to show, then Share → Add to Home Screen.</span></div>
<div class="card"><b>2. Extension write key</b> <span class="muted">(only needed if the green box above doesn't appear)</span><br>
Dashboard URL: <code>${esc(origin)}</code><br>Write key: <code>${esc(keys.write)}</code></div>
<div class="card"><b>Save this page's details somewhere safe now</b> (e.g. your password manager).
This page only shows them once.</div>`);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

    // The owner's weekly copies: a separate door, see backup.js.
    if (url.pathname.startsWith("/api/backup/")) return handleBackup(req, env);

    if (url.pathname === "/setup" && req.method === "GET") return handleSetup(req, env);

    if (url.pathname === "/api/ingest" && req.method === "POST") {
      const keys = await getKeys(env);
      if (!safeEqual(bearer(req), keys.write)) return json({ error: "bad key" }, 401, CORS);
      let body;
      try { body = await req.json(); } catch { return json({ error: "bad json" }, 400, CORS); }
      if (!body || typeof body.raw !== "object" || body.raw === null) return json({ error: "missing raw" }, 400, CORS);

      const now = Date.now();
      const capturedAt = Date.parse(body.captured_at) || now;
      if (JSON.stringify(body.raw).length > 50000) return json({ error: "too big" }, 413, CORS);

      const prev = (await env.METER.get(STATE_KEY, "json")) || { history: [] };
      // History keeps just the numbers per meter, for the small charts.
      const point = { t: capturedAt, u: {} };
      for (const [k, v] of Object.entries(body.raw)) {
        if (v && typeof v.utilization === "number") point.u[k] = [v.utilization, v.resets_at ?? null];
      }
      const history = (prev.history || [])
        .filter((p) => now - p.t < HISTORY_MAX_AGE_MS)
        .concat(point)
        .slice(-HISTORY_MAX_POINTS);

      await env.METER.put(STATE_KEY, JSON.stringify({
        latest: { captured_at: new Date(capturedAt).toISOString(), received_at: new Date(now).toISOString(),
          org: body.org ?? null, raw: body.raw, agent: body.agent ?? null },
        history,
      }));
      return json({ ok: true, points: history.length }, 200, CORS);
    }

    if (url.pathname === "/api/state" && req.method === "GET") {
      const keys = await getKeys(env);
      if (!keys.read) return json({ error: "not set up", setup: "/setup" }, 409);
      if (!safeEqual(bearer(req), keys.read)) return json({ error: "bad key" }, 401);
      const state = (await env.METER.get(STATE_KEY, "json")) || { latest: null, history: [] };
      return json(state);
    }

    if (url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);

    // Anything else: static dashboard files.
    return env.ASSETS.fetch(req);
  },
};
