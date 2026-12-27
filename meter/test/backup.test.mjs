import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { handleBackup, forgetKeys, KEEP } from "../src/backup.js";

const NOW = Date.UTC(2026, 11, 28, 1);
const pair = await webcrypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const other = await webcrypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await webcrypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" };
globalThis.fetch = async () => new Response(JSON.stringify({ keys: [jwk] }));

const b64 = (x) => Buffer.from(x).toString("base64url");
async function pass(claims = {}, { key = pair.privateKey, head = {} } = {}) {
  const h = b64(JSON.stringify({ alg: "RS256", kid: "k1", ...head }));
  const c = b64(JSON.stringify({ iss: "https://token.actions.githubusercontent.com", aud: "project-backups", exp: NOW / 1000 + 300, nbf: NOW / 1000 - 300,
    repository: "cdomotor-g/private-one", repository_owner: "cdomotor-g", repository_owner_id: "263479453", ref: "refs/heads/main", event_name: "schedule", ...claims }));
  const sig = await webcrypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${h}.${c}`));
  return `${h}.${c}.${b64(new Uint8Array(sig))}`;
}
const sha = (b) => createHash("sha256").update(b).digest("hex");

function bucket() {
  const m = new Map();
  return { m,
    async head(k) { return m.get(k) || null; },
    async get(k) { const o = m.get(k); return o ? { ...o, body: o.bytes } : null; },
    async put(k, body, opt = {}) {
      if (opt.onlyIf && m.has(k)) return null;
      const bytes = Buffer.from(await new Response(body).arrayBuffer());
      if (opt.sha256 && sha(bytes) !== opt.sha256) throw new Error("checksum");
      const o = { key: k, size: bytes.length, bytes, customMetadata: opt.customMetadata, uploaded: new Date(NOW) };
      m.set(k, o); return o;
    },
    async delete(ks) { for (const k of [].concat(ks)) m.delete(k); },
    async list({ prefix }) { return { objects: [...m.values()].filter((o) => o.key.startsWith(prefix)), truncated: false }; },
  };
}
const call = async (env, method, path, { token, body, headers = {}, now = NOW } = {}) =>
  handleBackup(new Request(`https://x/api/backup/${path}`, { method, body, headers: { authorization: `Bearer ${token ?? (await pass())}`, ...(body ? { "content-length": String(body.length) } : {}), ...headers }, ...(body ? { duplex: "half" } : {}) }), env, now);

test("only the owner's main-branch workflows get in", async () => {
  forgetKeys();
  const env = { BACKUPS: bucket() };
  assert.equal((await call(env, "GET", "data/private-one/")).status, 200);
  const bad = [
    { repository_owner: "someone" }, { repository_owner_id: "1" }, { repository: "someone/private-one" }, { ref: "refs/heads/dev" }, { ref: "refs/pull/1/merge" },
    { event_name: "pull_request" }, { event_name: "pull_request_target" }, { aud: "other" }, { iss: "https://evil" }, { exp: NOW / 1000 - 1 }, { nbf: NOW / 1000 + 600 },
  ];
  for (const c of bad) assert.equal((await call(env, "GET", "data/private-one/", { token: await pass(c) })).status, 401, JSON.stringify(c));
  assert.equal((await call(env, "GET", "data/private-one/", { token: await pass({}, { key: other.privateKey }) })).status, 401);
  assert.equal((await call(env, "GET", "data/private-one/", { token: await pass({}, { head: { alg: "none" } }) })).status, 401);
  assert.equal((await call(env, "GET", "data/private-one/", { token: await pass({}, { head: { kid: "zz" } }) })).status, 401);
  assert.equal((await call(env, "GET", "data/private-one/", { token: "junk" })).status, 401);
});

test("a repository reaches only its own areas; the home one also any code area", async () => {
  const env = { BACKUPS: bucket() };
  const home = await pass({ repository: "cdomotor-g/ye_olde_backup" });
  const game = await pass({ repository: "cdomotor-g/game1" });
  assert.equal((await call(env, "GET", "data/private-one/", { token: home })).status, 403);
  assert.equal((await call(env, "GET", "data/private-one/", { token: game })).status, 403);
  assert.equal((await call(env, "GET", "code/private-one/", { token: game })).status, 403);
  assert.equal((await call(env, "GET", "code/game1/", { token: home })).status, 200);
  assert.equal((await call(env, "GET", "code/game1/", { token: game })).status, 200);
});

test("odd paths are refused", async () => {
  const env = { BACKUPS: bucket() };
  for (const p of ["", "data/", "data/private-one", "data/private-one/../x/", "other/private-one/", "data/private-one/2026-12-28-1-1/a/b", "data/private-one/2026-12-28-1-1/.x"])
    assert.ok([403, 404].includes((await call(env, "GET", p)).status), p);
});

test("put, finish, read back; nothing is overwritten", async () => {
  const env = { BACKUPS: bucket() };
  const id = "2026-12-28-5-1", body = Buffer.from("hello"), s = sha(body);
  const put = (extra = {}) => call(env, "PUT", `data/private-one/${id}/a.part01`, { body, headers: { "x-backup-sha256": s }, ...extra });
  assert.equal((await put({ headers: { "x-backup-sha256": sha("no") } })).status, 400);
  assert.equal((await put({ now: NOW + 86400e3, token: await pass({ exp: NOW / 1000 + 9e5 }) })).status, 400);
  assert.equal((await put()).status, 201);
  assert.equal((await put()).status, 409);
  assert.deepEqual((await (await call(env, "GET", "data/private-one/")).json()).copies, []);
  const fin = (files) => call(env, "POST", `data/private-one/${id}/finish`, { body: Buffer.from(JSON.stringify({ files })) });
  assert.equal((await fin([{ name: "a.part01", size: 6, sha256: s }])).status, 409);
  assert.equal((await fin([{ name: "missing", size: 5, sha256: s }])).status, 409);
  assert.equal((await fin([])).status, 400);
  assert.equal((await fin([{ name: "a.part01", size: 5, sha256: s }])).status, 201);
  assert.equal((await fin([{ name: "a.part01", size: 5, sha256: s }])).status, 409);
  assert.deepEqual((await (await call(env, "GET", "data/private-one/")).json()).copies, [id]);
  assert.equal(await (await call(env, "GET", `data/private-one/${id}/a.part01`)).text(), "hello");
  assert.equal((await call(env, "PUT", `data/private-one/${id}/manifest.json`, { body, headers: { "x-backup-sha256": s } })).status, 400);
});

test(`old copies go only after a newer one is finished, keeping ${KEEP}, and only in the same area`, async () => {
  const env = { BACKUPS: bucket() };
  const body = Buffer.from("x"), s = sha(body);
  for (let i = 1; i <= 10; i++) {
    env.BACKUPS.m.set(`code/private-one/2026-10-${10 + i}-1-1/f`, { key: `code/private-one/2026-10-${10 + i}-1-1/f`, size: 1, uploaded: new Date(NOW - 9 * 86400e3) });
    env.BACKUPS.m.set(`code/private-one/2026-10-${10 + i}-1-1/manifest.json`, { key: `code/private-one/2026-10-${10 + i}-1-1/manifest.json`, size: 1, uploaded: new Date(NOW - 9 * 86400e3) });
  }
  env.BACKUPS.m.set("code/private-one/2026-10-01-1-1/half", { key: "code/private-one/2026-10-01-1-1/half", size: 1, uploaded: new Date(NOW - 9 * 86400e3) });
  env.BACKUPS.m.set("code/private-one-two/2026-01-01-1-1/manifest.json", { key: "code/private-one-two/2026-01-01-1-1/manifest.json", size: 1, uploaded: new Date(0) });
  const id = "2026-12-28-9-1";
  await call(env, "PUT", `code/private-one/${id}/f`, { body, headers: { "x-backup-sha256": s } });
  assert.equal([...env.BACKUPS.m.keys()].filter((k) => k.startsWith("code/private-one/") && k.endsWith("manifest.json")).length, 10);
  await call(env, "POST", `code/private-one/${id}/finish`, { body: Buffer.from(JSON.stringify({ files: [{ name: "f", size: 1, sha256: s }] })) });
  const { copies } = await (await call(env, "GET", "code/private-one/")).json();
  assert.equal(copies.length, KEEP);
  assert.equal(copies[0], id);
  assert.ok(!env.BACKUPS.m.has("code/private-one/2026-10-01-1-1/half"));
  assert.ok(!env.BACKUPS.m.has("code/private-one/2026-10-11-1-1/f"));
  assert.ok(env.BACKUPS.m.has("code/private-one-two/2026-01-01-1-1/manifest.json"));
});

test("says so when the folder is not connected", async () => {
  assert.equal((await call({}, "GET", "data/private-one/")).status, 503);
});
