# Instructions for Claude Code

This repository is a collection: one folder per Claude-related thing, each with its own `README.md`
and, where Claude Code works on it, its own `CLAUDE.md`. Read the folder's `CLAUDE.md` before
working in it. Keep the table in the root `README.md` up to date when a folder is added or changes state.

- `meter/`: Claude Meter. See `meter/CLAUDE.md` and `meter/HANDOVER.md`.

This repository is **public**: no keys, passwords, personal data or usage figures in any file.

## Atlas
This repo is **`claude`** on the Atlas (it replaced the `claude-meter` entry). Its `atlas.json` is in
the root; its components are per folder (`meter-…`). Update it when a folder is added or its state changes.

<!-- shared:start · written by tools/shared.mjs in cdomotor-g/atlas; the rules themselves live in its shared/ folder -->
## Shared instructions — loaded from the Atlas
The rules every one of my repositories shares live in one file in the Atlas: how to end a run (the run summary), pushing to `main`, plain words, private data, who clears what, and issue titles — <https://github.com/cdomotor-g/atlas/blob/main/shared/instructions.md>. This repository is on the Atlas map, so <https://github.com/cdomotor-g/atlas/blob/main/shared/on-the-atlas.md> holds as well.
`.claude/settings.json` loads them when a session starts. If they are not in front of you, fetch them before you reply (`curl -fsS https://raw.githubusercontent.com/cdomotor-g/atlas/main/shared/instructions.md`, and the same for `on-the-atlas.md`) and follow them. Where this file says something different, this file wins.
<!-- shared:end -->
