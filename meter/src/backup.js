// The owner's weekly copies (/api/backup/*): project data and every code
// repository, kept in a private R2 bucket (binding BACKUPS). Only the owner's own
// GitHub workflows can use this door. There is no key to store or lose: GitHub
// signs a five-minute pass (an OIDC token) for each run, and this checks the
// signature and who the run belongs to.
//
//   GET  /api/backup/<area>/                    { copies: [{ id, ... }] }, newest first
//   PUT  /api/backup/<area>/<copy>/<file>       create-only; X-Backup-Sha256 is checked by R2
//   GET  /api/backup/<area>/<copy>/<file>
//   POST /api/backup/<area>/<copy>/finish       body: manifest. Marks the copy complete,
//                                               then drops complete copies past the newest KEEP
//
//   <area>  code/<repo>  or  data/<repo>
//   <copy>  yyyy-mm-dd-<GitHub run id>-<attempt>; the date must be today's (UTC)
//
// A run may touch only its own repository's areas; HOME's runs may also write and
// read the code area of any repository, because they copy the public ones.
// A copy counts only once finish has written its manifest.

const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "project-backups";
const OWNER = "cdomotor-g";
const OWNER_ID = "263479453"; // the account's number, so a renamed or reused name is refused
const HOME = "ye_olde_backup";
const EVENTS = new Set(["schedule", "workflow_dispatch", "push"]);
export const KEEP = 8;
const MAX_PART = 90 * 1048576; // Workers take 100 MB a request; writers cut at 64 MiB
const MAX_MANIFEST = 1048576;
const STALE_MS = 3 * 86400e3; // an unfinished copy older than this is a failed run's leftovers

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const parse = (s) => JSON.parse(new TextDecoder().decode(unb64(s)));

let keyCache = { at: 0, keys: [] };
async function signingKey(kid, now) {
  const find = () => keyCache.keys.find((k) => k.kid === kid && k.kty === "RSA");
  if (now - keyCache.at > 3600e3 || (!find() && now - keyCache.at > 60e3)) {
    const r = await fetch(`${ISSUER}/.well-known/jwks`);
    if (!r.ok) throw new Error("GitHub's keys could not be read");
    keyCache = { at: now, keys: (await r.json()).keys || [] };
  }
  return find();
}
export function forgetKeys() { keyCache = { at: 0, keys: [] }; }

// The repository a signed pass belongs to, or null.
export async function whichRepo(req, now = Date.now()) {
  const m = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(req.headers.get("authorization") || "");
  if (!m) return null;
  let head, c, sig;
  try { head = parse(m[1]); c = parse(m[2]); sig = unb64(m[3]); } catch { return null; }
  if (!head || head.alg !== "RS256" || !c) return null;
  const jwk = await signingKey(head.kid, now);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, new TextEncoder().encode(`${m[1]}.${m[2]}`)))) return null;
  const s = now / 1000;
  if (c.iss !== ISSUER || c.aud !== AUDIENCE) return null;
  if (!(c.exp > s) || !(c.nbf <= s + 60)) return null;
  if (c.repository_owner !== OWNER || String(c.repository_owner_id) !== OWNER_ID) return null;
  if (c.ref !== "refs/heads/main" && c.ref !== "refs/heads/master") return null;
  if (!EVENTS.has(c.event_name)) return null;
  const r = /^cdomotor-g\/([\w.-]+)$/.exec(c.repository || "");
  return r ? r[1] : null;
}

const PATH = /^\/api\/backup\/(code|data)\/([A-Za-z0-9_][\w.-]{0,99})\/(?:(\d{4}-\d{2}-\d{2}-\d{1,20}-\d{1,3})\/([A-Za-z0-9][\w.-]{0,150}))?$/;

export function mayUse(repo, kind, target) {
  return repo === target || (repo === HOME && kind === "code");
}

async function listAll(bucket, prefix) {
  const all = [];
  let cursor;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    all.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return all;
}

const copyOf = (key, area) => key.slice(area.length).split("/")[0];
const finished = (objects, area) =>
  objects.filter((o) => o.key.endsWith("/manifest.json")).map((o) => copyOf(o.key, area)).sort().reverse();

async function finish(req, bucket, area, id, now) {
  const text = await req.text();
  if (text.length > MAX_MANIFEST) return json({ error: "manifest too big" }, 413);
  let manifest;
  try { manifest = JSON.parse(text); } catch { return json({ error: "bad json" }, 400); }
  if (!manifest || !Array.isArray(manifest.files) || !manifest.files.length) return json({ error: "manifest needs files" }, 400);
  if (await bucket.head(`${area}${id}/manifest.json`)) return json({ error: "already finished" }, 409);
  for (const f of manifest.files) {
    const o = f && typeof f.name === "string" && (await bucket.head(`${area}${id}/${f.name}`));
    if (!o || o.size !== f.size || o.customMetadata?.sha256 !== f.sha256) return json({ error: "a file in the manifest is not kept as described" }, 409);
  }
  await bucket.put(`${area}${id}/manifest.json`, JSON.stringify(manifest), { httpMetadata: { contentType: "application/json" } });

  const objects = await listAll(bucket, area);
  const done = finished(objects, area);
  const drop = new Set(done.slice(KEEP));
  const doomed = objects.filter((o) => {
    const c = copyOf(o.key, area);
    if (c === id) return false;
    return drop.has(c) || (!done.includes(c) && now - new Date(o.uploaded).getTime() > STALE_MS);
  });
  // Manifests go first, so a half-dropped copy never looks complete.
  doomed.sort((a, b) => b.key.endsWith("/manifest.json") - a.key.endsWith("/manifest.json"));
  for (let i = 0; i < doomed.length; i += 1000) await bucket.delete(doomed.slice(i, i + 1000).map((o) => o.key));
  return json({ ok: true, kept: Math.min(done.length, KEEP) }, 201);
}

export async function handleBackup(req, env, now = Date.now()) {
  const url = new URL(req.url);
  if (!env.BACKUPS) return json({ error: "the backup folder is not connected yet" }, 503);
  let repo;
  try { repo = await whichRepo(req, now); } catch { return json({ error: "could not check the pass" }, 503); }
  if (!repo) return json({ error: "for the owner's own workflows only" }, 401);

  const m = PATH.exec(url.pathname);
  if (!m) return json({ error: "no such place" }, 404);
  const [, kind, target, id, file] = m;
  if (!mayUse(repo, kind, target)) return json({ error: "not this repository's area" }, 403);
  const area = `${kind}/${target}/`;
  const bucket = env.BACKUPS;

  if (!id) {
    if (req.method !== "GET") return json({ error: "GET only" }, 405);
    return json({ copies: finished(await listAll(bucket, area), area) });
  }
  const key = `${area}${id}/${file}`;

  if (req.method === "GET") {
    const o = await bucket.get(key);
    if (!o) return json({ error: "not kept" }, 404);
    return new Response(o.body, { headers: { "content-type": "application/octet-stream", "content-length": String(o.size), "cache-control": "no-store" } });
  }

  if (id.slice(0, 10) !== new Date(now).toISOString().slice(0, 10)) return json({ error: "a copy is dated today (UTC)" }, 400);
  if (req.method === "POST" && file === "finish") return finish(req, bucket, area, id, now);
  if (req.method !== "PUT") return json({ error: "GET or PUT" }, 405);
  if (file === "manifest.json" || file === "finish") return json({ error: "use finish" }, 400);

  const len = Number(req.headers.get("content-length"));
  if (!(len > 0)) return json({ error: "content-length needed" }, 411);
  if (len > MAX_PART) return json({ error: "part too big" }, 413);
  const sha = (req.headers.get("x-backup-sha256") || "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha)) return json({ error: "x-backup-sha256 needed" }, 400);
  let o;
  try {
    // Create-only, checked by R2 itself: nothing already kept can be replaced.
    o = await bucket.put(key, req.body, { sha256: sha, customMetadata: { sha256: sha }, onlyIf: new Headers({ "if-none-match": "*" }) });
  } catch { return json({ error: "the upload did not match its checksum" }, 400); }
  if (!o) return json({ error: "already kept" }, 409);
  return json({ size: o.size, sha256: sha }, 201);
}
