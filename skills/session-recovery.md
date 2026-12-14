# Skill — session-recovery

**Trigger.** Any of these, at any point in a turn:

- "The Cloud runner restarted…", "Your session ended or changed", "the turn moved to a new runner".
- A `failed_turn` block in the conversation.
- A tool result that is empty or `exitCode 137` (killed) while a command was running.
- You are about to redo work you have no memory of doing.

**Goal.** Continue exactly where the previous attempt stopped, without redoing finished work
and without losing uncommitted changes.

## Checklist

### 0. Read the durable state first

```bash
node scripts/agent-loop.mjs    # status, heartbeat age, entry in progress, next entry
```

This file (`docs/agent-loop.md`) is committed, so it survives a killed runner, a closed
session and a fresh clone. Three cases:

- `status: running`, heartbeat **stale** → the previous session died mid-cycle. Resume **that**
  entry first, from whatever survived on disk (step 1), then `--beat`. Do not start the next
  backlog entry and do not restart the current one from zero.
- `status: running`, heartbeat **fresh** → another session is working right now. Do not run a
  parallel cycle on the same repo: report it and stop.
- `status: idle` / `blocked` → nothing half-done; go on with the user's request.

### 1. Find out what survived (30 seconds, do not skip)

```bash
git status --short            # uncommitted work from the previous attempt is still on disk
git log --oneline -5          # did the previous attempt commit?
git diff --stat               # how far did it get?
ss -ltnp | grep 3000 || echo 'dev server down'
```

Anything listed as modified/untracked **is already done**: re-read those files before editing
them, and never replay the edit that produced them.

### 2. Rebuild the environment

Dependencies and processes do not survive a restart; files do.

```bash
ls node_modules >/dev/null 2>&1 || npm ci          # never upgrade, never touch the lockfile
```

Headless Chromium needs system libraries this VM does not ship with. If they were extracted
earlier they live in `/tmp/sysroot`; if `/tmp` was wiped, re-extract them, or skip browser
screenshots and say so.

```bash
LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu \
  node scripts/smoke.mjs
```

Preview panel: serve the **built** app, not the dev server. The dev server transforms each
TypeScript module on demand, and behind the preview proxy a slow transform comes back as a
504 (`src/render/bike.ts` seen) that leaves the loading screen up: the panel then looks broken
or crawls. The build loads in one request and runs at the real frame rate.

```bash
npm run build
nohup npm run preview > preview-server.log 2>&1 &
sleep 4 && ss -ltnp | grep 3000
```

`vite.config.ts` already allows the preview host families, so no environment variable is
needed. Rebuild after every change the user should see in the panel.

If Vite answers 403 to the preview host, add its domain to `server.allowedHosts` in
`vite.config.ts` instead of passing `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS`: that variable
takes one host only, and the preview hostname changes at every session.

Then call `cloud_show_dev_server` with the listening port so the Browser panel reconnects.
A preview that was shown before the restart is gone: re-show it, do not tell the user it is fine.

### 2b. Do not judge the frame rate in the preview browser

The cloud browser that shows the panel has no usable graphics card: it reports
`ANGLE (Intel, Intel(R) Iris(R) Xe Graphics ... Direct3D11)` but renders on the
CPU. Measured in this VM with a bare WebGL page (one draw call, flat colour,
1280×720, `readPixels` to force a sync): 100 000 triangles = 68 ms per frame,
2.7 M = 838 ms. A game cannot reach 60 fps there.

So a frozen or 1 fps preview does **not** prove the game is slow, and `1 fps` in
the panel is not a bug to chase. Measure the scene cost instead
(`__sp95.debug.triangles`, `drawCalls`), cut what is genuinely heavy, and give
the player the build to run on their own machine — `main` is deployed to GitHub
Pages.

### 3. Resume the plan

- Rebuild the to-do list from the request: mark everything that is visible on disk as done.
- Continue at the **first unfinished** item only.
- If the previous attempt committed, `git fetch` and check whether the push landed before
  pushing again (`git rev-list --left-right --count FETCH_HEAD...HEAD`).

### 4. Close the loop

- Run the checks that cover what changed: `npx tsc --noEmit`, `npm test`, `npm run build`.
- Commit coherent work early: a restart costs nothing if the work is committed.
- Close the interrupted cycle with `--finish --commit <sha> --note "…"` if it was in fact done,
  or `--abort --note "…"` if it was not. Never close it twice: check `docs/agent-loop.md`'s
  journal for the cycle number before writing a row.
- When reporting, say what was verified **after** the restart, not what was verified before it.
