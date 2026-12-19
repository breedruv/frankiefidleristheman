# Dev PC <-> 24/7 PC channel

Files in git replace copy and paste. The dev PC (Claude and Andrew) writes **assignments**; the 24/7 PC writes **reports**.

## Assignments (dev PC -> 24/7 PC)
- Written on `main` as `ops/assignments/<yyyy-mm-dd>-<topic>.md` and pushed (Andrew approves the push).
- The collector runs `git fetch` every 15 minutes (only in a git clone) and sends one ntfy push, "New assignment for the 24/7 PC", for each file it has not announced. It never merges or changes files.
- To act: on the 24/7 PC, start Claude with `claude --agent collector`. The agent runs `git pull --ff-only` first, then does every assignment that has no report yet. The ntfy push only tells you to start it; the collector never changes files itself.
- Format: Goal, Steps, Done when, Do not. Never put secrets in a file here.

## Reports (24/7 PC -> dev PC)
- Written only on the branch `collector-ops`, as `ops/reports/<same file name as the assignment>`. Never on `main`.
- The 24/7 PC uses a second working folder for that branch, so its `main` checkout stays clean:
  `git worktree add ../ffi-ops collector-ops` (first time: `git worktree add -b collector-ops ../ffi-ops origin/main`).
  Write the report in `../ffi-ops/ops/reports/`, then `git add`, `git commit` and `git push origin collector-ops` from that folder.
- Format: Status (done, blocked, partial), What was done, Results (job times, check output, no secrets), Needs from the dev PC.
- The dev PC reads reports with `git fetch origin collector-ops` and `git show origin/collector-ops:ops/reports/<file>`.

## Rules
- Only `ops/reports/` files go to `collector-ops`. App code never does.
- No secrets (keys, ntfy topics, `.env.local` contents) in assignments or reports.
- One assignment per file; a report keeps the same name so they pair up.
