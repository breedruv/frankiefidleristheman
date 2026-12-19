# Prepare the collector for the daily digest

## Goal
The 24/7 PC has the daily digest code on disk and checked, so Andrew only has to restart the collector.

## Steps
1. `git pull --ff-only` in the main clone (the agent does this first anyway). Note the commit now at `HEAD`.
2. Confirm these files exist: `lib/digest.mjs`, `lib/digestData.js`, `lib/notifyMember.js`, `lib/notificationRules.mjs`.
3. `npm ci` only if `package.json` or `package-lock.json` changed since the last pull. Do not run `pip` unless `python/requirements.txt` changed.
4. `node --check scripts/collector.mjs` (a syntax check only; do not start a second collector).
5. Read-only check with a Supabase REST query (`.env.local` key, never printed): does the table `notification_preferences` exist, and does each member (`Andrew`, `Sam`) have a row with a topic? Report only yes or no per member; never print a topic.
6. Read the `sync_log` row `collector_heartbeat` and say how old it is.
7. Write the report. Under "Needs from the dev PC", say clearly that Andrew must restart the collector from an administrator PowerShell: `Stop-ScheduledTask "FFI Collector"; Start-ScheduledTask "FFI Collector"`.

## Done when
A report named `2026-12-19-prepare-digest.md` is on `collector-ops` and says: the commit pulled, that the four files exist, that the syntax check passed, which members have a topic (yes or no), and the heartbeat age.

## Do not
Restart or stop the collector (it needs an administrator), edit app code, run SQL, print topics or keys, or put secrets in the report.
