# Codex workflow

Applies to Codex only. Shared project rules are in `AGENTS.md`.

- Project-scoped agents are defined in `.codex/agents/`: `frontend_specialist` owns scoped UI implementation; `backend_architect` provides read-only API/data architecture review; `qa_security_critic` provides read-only correctness, security, and test review.
- The main Codex agent remains responsible for requirements, assigning one implementation owner per overlapping files, reconciling reviews, running final checks, and reporting the outcome. Delegate independent exploration, design review, or verification; avoid parallel writes to shared files.
- Use the installed `agent-skills` workflows for planning, implementation, testing, and review, and `ponytail` to keep changes minimal. Apply the specific skill that fits the task rather than invoking every workflow on every change.
