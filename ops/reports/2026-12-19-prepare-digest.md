# Report: Prepare the collector for the daily digest

## Status
Covered by the Monday readiness report (`2026-12-19-monday-readiness.md`), done on Dec 21 at about 8:50 AM ET. Partial for the same reason: the code is ready, but the running collector is still the old process.

## Results (same facts)
- **Commit pulled:** `c6e1514`.
- **Files:** `lib/digest.mjs`, `lib/digestData.js`, `lib/notifyMember.js` and `lib/notificationRules.mjs` all exist.
- **Syntax check:** `node --check scripts/collector.mjs` passed. `npm ci` wasn't needed, because the dependencies are unchanged since `873281e`.
- **Topics:** `notification_preferences` exists and has 0 rows. Andrew: no topic. Sam: no topic.
- **Heartbeat:** 0.2 minutes old at 8:48 AM ET, from the old collector process.

## Needs from the dev PC
- Andrew must restart the collector from an administrator PowerShell. Today's `Stop-ScheduledTask` / `Start-ScheduledTask` left the old `node` running, holding the log. Run `Stop-Process -Id 16048 -Force` and the task starts the new code within a minute. Details are in the Monday readiness report.
