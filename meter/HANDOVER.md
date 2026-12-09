# Handover: Claude Meter

For a fresh Claude Code session picking this up. Read `README.md` (what it is, and the owner's click-by-click setup) and `CLAUDE.md` (rules) first.

## Where things stand (9 Dec 2026)

| Piece | State |
|---|---|
| Code | Done and tested (pace maths, Worker run locally, `/setup` key creation, extension key pickup simulated with a mock of Chrome). |
| Cloudflare KV storage | **Exists**: namespace `claude-meter`, id `efe95198938d4561872373a2cd85575c`, already in `wrangler.toml`. |
| Worker online | **Yes** (9 Dec 2026), at `claude-meter.<owner's subdomain>.workers.dev`. |
| Extension in Chrome | **Loaded and first sync done** (9 Dec 2026). A copy of `extension/` (version 0.2.0, with `setup-pickup.js`) is on the owner's PC at `C:\Users\camer\github\claude-meter-extension`. After any change to `meter/extension`, that copy is out of date until it's replaced and reloaded in `chrome://extensions`. |
| Keys | Made by the Worker on the first visit to `/setup`, stored in KV under `keys`. The extension's content script (`setup-pickup.js`) picks up the write key automatically. |
| First real sync | **Happened; raw data not yet checked.** The claude.ai usage endpoint (`/api/organizations/{id}/usage`) has never been checked against the owner's account: Claude in Chrome can't open claude.ai Settings pages. If its shape differs, `normaliseUsage()` in `pace.js` treats any object with a numeric `utilization` as a meter. The dashboard's *Raw data* section shows exactly what arrived. There's a backup source (the Claude Code session `rate_limit_event`, as used by the Atlas *Usage watch*). |

## Phone

The dashboard keeps the read key in the address as `#k=…` (never sent to the server), so iPhone Add to Home Screen keeps it. It used to strip `?k=`, which left home-screen icons asking for the key.

## Likely next steps

1. Help the owner through README Parts 1–4 if anything doesn't match what they see. Cloudflare's menu names move around, so update the README to match the real screens.
2. After the first sync, ask the owner for the *Raw data* JSON. Check that the meter labels and window lengths (`labelFor`, `windowSecondsFor` in `pace.js`) are right, especially per-model weekly meters.
3. Possible later: dashboard alerts (for example a phone notification when going over pace), and a Chrome Web Store-style package so Developer mode isn't needed.

## History

Built in a claude.ai chat on 7 Dec 2026 in repo `cdomotor-g/claude-meter`, then moved here on 9 Dec 2026. The old repo was left in place, with a pointer to this folder.
