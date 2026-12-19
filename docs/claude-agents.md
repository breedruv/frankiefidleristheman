# Claude agents

Applies to Claude Code. Shared project rules are in `AGENTS.md`. Codex has its own agents in `.codex/agents/` (`docs/codex.md`).

## The manager and the agents
The main Claude session is the **manager**. It owns requirements, the task file in `tasks/`, which agent does what, merging the results, running the final checks and reporting. The agents in `.claude/agents/` do scoped work:

| Agent | Use it to | Edits files? |
|---|---|---|
| `frontend` | Build or change screens and components | Yes, only the files assigned |
| `backend` | Trace data flow and design the smallest safe data change | No |
| `qa-reviewer` | Review a finished change independently | No |

The `collector` agent is different: it runs in its own session on the 24/7 PC (`docs/collector.md`, "The collector agent"), not under the manager.

Rules for the manager:
- One writer per set of files at a time. Do not run two editing agents on overlapping files.
- Agents are used on request or when the plan calls for them (plan, build, review as in `AGENTS.md`). The `qa-reviewer` reviews code the builder wrote, never its own. For high-stakes work (scoring, lineups, access control, database changes), Codex also reviews.
- The task file is the handoff. Put the findings in it; agents do not rely on chat history.
- Agents do not commit or push. The manager commits locally; Andrew approves any push.

## Brief template
Every agent starts cold, so each prompt is a complete brief:

```
Goal: <one sentence: what should exist when you are done>
Read first: tasks/<feature>.md, <docs file>, <the files you need>
Scope: you may edit <paths>; do not touch <paths>
Success: <checks that must pass; behavior to confirm>
Constraints: <rules from AGENTS.md that apply: access, scoring, dates, lock>
Return: <changed files, behavior, checks run, open questions>
```

## Example briefs

**frontend**
```
Goal: after the 1:00 PM ET lock, the lineup editor on /matchup is read-only and shows the lock time.
Read first: tasks/lineup-lock-1pm.md, docs/season.md, app/matchup/page.jsx, app/components/LineupSelector.jsx
Scope: edit those two files only; lib/lineupLock.mjs already exists, do not change it.
Success: npm test and npm run build pass; page shows locked and unlocked states.
Constraints: Eastern time; the server check in saveLineup stays.
Return: changed files, behavior, checks run.
```

**backend**
```
Goal: design how projections reach the matchup page without touching scoring.
Read first: tasks/projections-matchup.md, docs/data.md, lib/queries.js
Scope: read-only.
Return: data flow, failure modes, smallest safe design, tests needed.
```

**qa-reviewer**
```
Goal: review branch <name> against tasks/<feature>.md.
Read first: the task file, then git diff main...<name>
Scope: read-only; run npm test (and npm run test:db if SQL changed).
Return: findings first, most severe first, CONFIRMED or PLAUSIBLE, with file:line.
```

## Later
`draft` (draft rules and screens) and `roster` (trades, lineups, injuries, player stats) once these three prove useful. Unattended scheduled agents are a separate, later decision (`tasks/todo.md`).
