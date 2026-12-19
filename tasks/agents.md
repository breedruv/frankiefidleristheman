# Claude agents

Builder: Claude. Plan check: Codex. Status: `frontend`, `backend`, `qa-reviewer` built on branch `claude-agents` (2026-12-18). Manager guide and brief templates: `docs/claude-agents.md`. `draft` and `roster` later. Agents load only when a session starts (or via /agents), so they cannot be called in the session that created them.

## Goal
Project agents in `.claude/agents/`, matching the Codex ones in `.codex/agents/`. `AGENTS.md` stays the single rulebook; each tool uses its own folder. Agents are called during sessions (not unattended).

## Agents
| Agent | Job | Writes code? |
|---|---|---|
| `frontend` | UI work, following `docs/season.md` and the access rules in `AGENTS.md` | Yes, only files assigned to it |
| `backend` | Data, Supabase, ingest, scoring rules | Read-only unless assigned a task |
| `qa-reviewer` | Correctness, security, access control, tests | No. Never reviews code its own tool wrote |
| `collector` | Operator on the 24/7 PC: data gathering, health, notifications, model runs | Config only |
| `draft` (later) | `docs/draft.md`, `docs/draft-workspace.md` | Yes, scoped |
| `roster` (later) | Trades, lineups, injuries, player stats | Yes, scoped |

## Success
- Each agent file states scope, the docs to read first, and what it must not touch.
- A trial task per agent produces work that follows the plan, build, review flow.

## Steps
1. Read `.codex/agents/*.toml` and copy each role's intent into `.claude/agents/<name>.md`.
2. Build `frontend`, `backend`, `qa-reviewer`. Try each on one small real task.
3. Adjust, then add `draft` and `roster`.

## Open questions
- None yet.
