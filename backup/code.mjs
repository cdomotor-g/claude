// Weekly copy of code repositories, each proved by rebuilding it from the copy.
//   node code.mjs <repo> [<repo> ...]     or   node code.mjs --public
// Each repository is saved whole (every branch, tag and commit) as one git
// "bundle" file. Not saved: issues, pull request talk, releases, settings.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { door, need, newId, sha256, mb, summary } from "./lib.mjs";

const OWNER = "cdomotor-g";
const store = door(need("BACKUP_ORIGIN"));
const SOURCE = process.env.BACKUP_TEST_SOURCE || "https://github.com";
const TOKEN = process.env.GITHUB_TOKEN;

const git = (args, opt = {}) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_LFS_SKIP_SMUDGE: "1", ...opt.env } });
const refs = (dir) => git(["-C", dir, "for-each-ref", "--format=%(objectname) %(refname)"]).trim();

async function publicRepos() {
  const names = [];
  for (let page = 1; ; page++) {
    const r = await fetch(`https://api.github.com/users/${OWNER}/repos?type=owner&per_page=100&page=${page}`, { headers: { authorization: `Bearer ${TOKEN}`, "user-agent": "weekly-copy" } });
    if (!r.ok) throw new Error(`GitHub's list of repositories failed (${r.status})`);
    const list = await r.json();
    names.push(...list.filter((x) => !x.private).map((x) => x.name));
    if (list.length < 100) return names;
  }
}

async function one(repo) {
  const area = `code/${repo}`;
  const dir = mkdtempSync(join(tmpdir(), "copy-"));
  try {
    const src = join(dir, "src.git");
    // The pass for a private repository goes in a header set by environment, never in an address or a log.
    const env = TOKEN && !process.env.BACKUP_TEST_SOURCE ? { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader", GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${TOKEN}`).toString("base64")}` } : {};
    git(["clone", "--quiet", "--mirror", `${SOURCE}/${OWNER}/${repo}.git`, src], { env });
    const now = refs(src);
    if (!now) return { repo, state: "⚪ empty, nothing to copy" };
    let lfs = false;
    try { lfs = git(["-C", src, "grep", "-l", "filter=lfs", "HEAD", "--", ".gitattributes", "**/.gitattributes"]).trim() !== ""; } catch { /* none */ }
    const refsSha = sha256(now);
    const commits = Number(git(["-C", src, "rev-list", "--all", "--count"]).trim());

    let id = null, manifest = null, state;
    for (const c of (await store.copies(area)).slice(0, 1)) {
      const m = await store.manifest(area, c);
      if (m.refs_sha256 === refsSha) { id = c; manifest = m; state = "unchanged"; }
    }
    if (!id) {
      id = newId();
      const file = join(dir, "repo.bundle");
      git(["-C", src, "bundle", "create", "--quiet", file, "--all"]);
      await store.send(area, id, [{ name: "repo.bundle", path: file }], { kind: "code", repo, refs_sha256: refsSha, refs: now.split("\n").length, commits });
      rmSync(file);
      manifest = await store.manifest(area, id);
      state = "copied";
    }

    // The restore test: only what came back from the backup folder is used.
    const back = join(dir, "back.bundle"), rebuilt = join(dir, "rebuilt.git");
    const w = await store.fetchWhole(area, id, manifest, "repo.bundle", back);
    git(["clone", "--quiet", "--mirror", back, rebuilt]);
    git(["-C", rebuilt, "fsck", "--connectivity-only", "--no-dangling"]);
    const all = Number(git(["-C", rebuilt, "rev-list", "--all", "--count"]).trim());
    if (refs(rebuilt) !== now || all !== commits) throw new Error("the rebuilt repository differs from the original");
    return { repo, state: `🟢 ${state}, rebuilt and identical${lfs ? " · 🟡 uses LFS, whose large files are not in it" : ""}`, commits, refs: now.split("\n").length, size: w.size, id };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const args = process.argv.slice(2);
const list = args[0] === "--public" ? await publicRepos() : args;
let bad = 0;
summary("| Repository | Result | Commits | Branches and tags | Size | Copy |\n|---|---|---|---|---|---|");
for (const repo of list) {
  let r;
  try { r = await one(repo); } catch (e) {
    bad++;
    const why = String(e.stderr || e.message).trim().split("\n").slice(-1)[0].slice(0, 200);
    r = { repo, state: `🔴 ${why}` };
  }
  const row = `${r.repo} | ${r.state} | ${r.commits ?? ""} | ${r.refs ?? ""} | ${r.size ? mb(r.size) : ""} | ${r.id ?? ""}`;
  console.log(row);
  summary(`| ${row} |`);
}
console.log(`${list.length - bad} of ${list.length} good`);
if (bad || !list.length) { console.error(`::error::${bad} of ${list.length} copies failed`); process.exit(1); }
