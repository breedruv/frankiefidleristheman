# Ops channel (dev PC <-> 24/7 PC through git)

Builder: Claude. Reviewer: qa-reviewer. Status: built on branch `ops-channel` (2026-12-19); not yet tried on the 24/7 PC.

## Decisions (Andrew)
- Files in the repo: assignments in `ops/assignments/` on `main`; reports in `ops/reports/` on the `collector-ops` branch.
- The collector fetches every 15 minutes and sends an ntfy push for new assignments; a person starts the PC session.
- The collector agent may push only report files to `collector-ops`.

## Needs
- The 24/7 PC runs from a git clone (the zip package has no `.git`, so the inbox job skips there).
- The 24/7 PC's GitHub login can push to `collector-ops` (Andrew confirmed it has a GitHub connection).
