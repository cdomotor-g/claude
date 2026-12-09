# Claude Meter: instructions for Claude Code

A Chrome extension (`extension/`) reads Claude usage meters and posts them to a Cloudflare Worker
(`src/index.js`, KV binding `METER`), which serves the dashboard in `public/`. `README.md` is the
owner's click-by-click guide; `HANDOVER.md` says where things stand.

## Rules
- `public/pace.js` is the pace maths; `extension/pace.js` must be an exact copy (a test checks).
- Only usage numbers ever leave the owner's Chrome — never cookies, tokens or account details.
- This repository is **public**: never commit keys, usage data or account IDs beyond the KV namespace id.
- Keys live in KV under `keys` (made by `/setup`, shown once). Don't add a way to show them again.
- One KV write per sync (free tier allows 1,000/day); keep the extension's minimum interval at 3 min.
- Deploys happen through Cloudflare's GitHub link (Workers Builds, root `meter`) on pushes to `main`;
  the Worker name must stay `claude-meter` to match it.
- Checks before pushing: `npm test` in `meter/`; for dashboard or `/setup` changes, render them with
  sample data at phone width (390 px) with no page errors and no sideways scroll.
- If an extension change needs the owner to reload it, say so in the run summary.
