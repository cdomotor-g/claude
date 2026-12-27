# Weekly copies

A second copy of every one of my code repositories, kept outside GitHub and rebuilt from the copy every time to prove it works. The same door also takes the weekly copy of one private project's data.

> **Not running yet.** Everything here is written and tested. The weekly runs start once the private folder exists.

## How it works

```
GitHub, once a week            the door (part of the Claude Meter Worker)        Cloudflare R2
copy the whole repository ──▶  checks GitHub's signature on the run        ──▶   private folder
rebuild from the copy     ◀──  lets a repository reach only its own copies ◀──   newest 8 kept
compare with the original
```

- **No keys anywhere.** GitHub signs a pass that lasts a few minutes for each run. The door (`meter/src/backup.js`) accepts only runs of my own repositories, on their main branch.
- **Nothing kept can be overwritten.** The newest 8 finished copies of each repository stay; older ones are dropped only after a new one is complete.
- **An unchanged repository isn't stored again**, but its kept copy is still fetched and rebuilt each week.
- A copy that can't be rebuilt, or differs from the original in any branch, tag or commit, turns the run red.

## What is in it

Every commit, branch and tag. **Not** in it: issues, pull request conversations, releases, wikis, settings, and secrets saved in GitHub or elsewhere.

## Files

| File | What it does |
|---|---|
| `code.mjs` | Copies repositories, fetches them back, rebuilds and compares |
| `lib.mjs` | Talks to the door; also used by the private project's data copy |
| `../.github/workflows/project-copy.yml` | The weekly job the private repositories call |

Public repositories are found by themselves, new ones included. A new **private** repository needs its own small workflow file that calls `project-copy.yml`.

## Getting a repository back

In Cloudflare: **R2 → the backup folder → `code/<repository>/`**, open the newest folder that has a `manifest.json`, and download its parts. Then:

```bash
cat repo.bundle.part* > repo.bundle
git clone --mirror repo.bundle repo.git
```

Push `repo.git` to a new empty repository with `git -C repo.git push --mirror <address>`.
