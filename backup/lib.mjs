// Shared by every weekly copy: talks to the backup door in meter/src/backup.js.
// Runs only inside the owner's GitHub workflows, which need `id-token: write`:
// GitHub signs a short-lived pass for each request, so there is no key anywhere.
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, openSync, readSync, closeSync, statSync, appendFileSync } from "node:fs";
import { finished } from "node:stream/promises";

export const PART = 64 * 1048576;
export const need = (n) => process.env[n] || fail(`${n} is not set`);
export function fail(msg) { console.error(`::error::${msg}`); process.exit(1); }
export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
export async function sha256File(path) {
  const h = createHash("sha256");
  for await (const c of createReadStream(path)) h.update(c);
  return h.digest("hex");
}
export const mb = (n) => (n < 1e5 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);
export function summary(md) { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n"); }

export async function pass(audience) {
  if (process.env.BACKUP_TEST_PASS) return process.env.BACKUP_TEST_PASS; // the local rehearsal only
  const r = await fetch(`${need("ACTIONS_ID_TOKEN_REQUEST_URL")}&audience=${encodeURIComponent(audience)}`, {
    headers: { authorization: `Bearer ${need("ACTIONS_ID_TOKEN_REQUEST_TOKEN")}` },
  });
  if (!r.ok) throw new Error(`GitHub gave no pass (${r.status})`);
  const { value } = await r.json();
  console.log(`::add-mask::${value}`);
  return value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function door(origin) {
  if (!/^https:\/\/[\w.-]+$/.test(origin) && !process.env.BACKUP_TEST_PASS) fail("BACKUP_ORIGIN must be https:// and a host");
  async function call(method, path, { body, headers = {}, okay = [] } = {}) {
    for (let n = 1; ; n++) {
      let r;
      try {
        r = await fetch(`${origin}/api/backup/${path}`, {
          method, body, redirect: "error", headers: { authorization: `Bearer ${await pass("project-backups")}`, ...headers },
        });
        if (r.ok || okay.includes(r.status)) return { r, body: method === "GET" && !path.endsWith("/") ? Buffer.from(await r.arrayBuffer()) : await r.json() };
      } catch (e) { r = null; if (n === 4) throw new Error(`the backup door did not answer: ${e.cause?.code || e.message}`); }
      if (r && r.status < 500 && r.status !== 429) throw new Error(`the backup door refused ${method} (${r.status}): ${(await r.json().catch(() => ({}))).error || ""}`);
      if (n === 4) throw new Error(`the backup door failed ${method} (${r?.status})`);
      await sleep(3000 * n);
    }
  }
  return {
    copies: async (area) => (await call("GET", `${area}/`)).body.copies,
    manifest: async (area, id) => JSON.parse((await call("GET", `${area}/${id}/manifest.json`)).body.toString()),
    // Sends each local file in parts, then marks the copy finished. 409 on a part
    // means a first try got through; finish checks every size and checksum again.
    async send(area, id, files, about) {
      const parts = [], whole = [];
      for (const { name, path } of files) {
        const size = statSync(path).size;
        const fd = openSync(path, "r");
        const names = [];
        try {
          for (let at = 0, n = 1; at < size; at += PART, n++) {
            const buf = Buffer.alloc(Math.min(PART, size - at));
            for (let got = 0; got < buf.length;) {
              const k = readSync(fd, buf, got, buf.length - got, at + got);
              if (!k) throw new Error("a file changed while it was read");
              got += k;
            }
            const part = { name: `${name}.part${String(n).padStart(3, "0")}`, size: buf.length, sha256: sha256(buf) };
            await call("PUT", `${area}/${id}/${part.name}`, { body: buf, headers: { "x-backup-sha256": part.sha256, "content-type": "application/octet-stream" }, okay: [409] });
            parts.push(part); names.push(part.name);
          }
        } finally { closeSync(fd); }
        whole.push({ name, size, sha256: await sha256File(path), parts: names });
      }
      return (await call("POST", `${area}/${id}/finish`, { body: JSON.stringify({ ...about, made: new Date().toISOString(), whole, files: parts }), headers: { "content-type": "application/json" }, okay: [409] })).body;
    },
    // Brings one file of a finished copy back and proves it is byte for byte the one sent.
    async fetchWhole(area, id, manifest, name, to) {
      const w = manifest.whole.find((x) => x.name === name);
      if (!w) throw new Error("not in that copy");
      const out = createWriteStream(to);
      for (const p of w.parts) {
        const { body } = await call("GET", `${area}/${id}/${p}`);
        if (sha256(body) !== manifest.files.find((f) => f.name === p).sha256) throw new Error("a part came back changed");
        if (!out.write(body)) await new Promise((r) => out.once("drain", r));
      }
      out.end(); await finished(out);
      if (statSync(to).size !== w.size || (await sha256File(to)) !== w.sha256) throw new Error("a file came back changed");
      return w;
    },
  };
}

export const newId = () => `${new Date().toISOString().slice(0, 10)}-${need("GITHUB_RUN_ID")}-${process.env.GITHUB_RUN_ATTEMPT || 1}`;
