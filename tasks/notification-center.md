# Notification center

Builder: Claude. Reviewer: Codex. Status: plan, not approved.

## Decisions (Andrew)
- Only the Andrew and Sam member accounts. Not for other league members yet (revisit when the site opens to everyone drafting and submitting rosters).
- A members-only settings page; preferences live in Supabase; the collector reads them before sending. No access through `/commissioner` PIN.
- Each person has their own ntfy topic, stored per person, never shown to signed-out visitors.
- Job-failure alerts and the heartbeat cannot be turned off. Existing failure alerts keep going to Andrew's topic.

## Categories (each can be switched on or off)
1. Lineup reminder: missing lineup, morning of the 1:00 PM ET lock.
2. Result needing review: a matchup frozen as "needs review", or tied through T2 (urgent).
3. Result decided: a matchup advances or finishes (normal).
4. Model run: failure, or projections older than 36 hours.
5. Daily digest: today's roster games, injuries, heartbeat.

## Per-person settings
On/off per category, priority (urgent, normal, quiet), quiet hours, and a "send me a test" button.

## Success
- Changing a setting changes what the next collector run sends to that person.
- A test notification reaches only the person who pressed the button.
- Failure alerts and heartbeat ignore the switches.

## Steps
1. Migration: `notification_preferences` (member name, ntfy topic, category settings, quiet hours). Row-level access: a member reads and writes only their own row.
2. Settings page and Server Actions with the member check (no PIN).
3. Collector: send through one shared helper that reads preferences, applies quiet hours and priority.
4. Add each category's trigger, one at a time.
5. Tests: preference lookup, quiet hours, forced alerts, access control.
6. Docs: `docs/collector.md`, `docs/season.md`.

## Open questions
- Quiet hours: do urgent items bypass them? (Suggestion: yes.)
- Time zone for quiet hours (suggestion: Eastern).
