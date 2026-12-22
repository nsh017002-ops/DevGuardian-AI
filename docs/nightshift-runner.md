# NightShift runner (read-only)

NightShift is a production-conscious, read-only runner for DevGuardian-AI that sequentially analyzes source files and (when supported findings are detected) validates Omega advisories.

## What it does
- Builds a deterministic task queue from **Git-tracked** source files across:
  - `backend/` and `backend/src/`
  - `frontend/` and `frontend/src/`
  - `omega-advisory/`
  - `scripts/`
- Eligible files include:
  - TypeScript: `.ts`, `.tsx`
  - JavaScript: `.js`, `.jsx`, `.mjs`, `.cjs`
  - Excludes `.d.ts`, generated/build artifacts, and env/secret-like files.
- Calls backend APIs sequentially:
  - `POST /api/analyze`
  - `POST /api/omega/advisories` only when supported `ruleFindings` are detected.
- **TSX/JSX gating:** before queueing `.tsx/.jsx`, the runner probes the backend with a minimal snippet via `/api/analyze`. If parsing fails (syntaxErrors present), those files are excluded.
- **Checkpoint recovery:** completed tasks are skipped on restart only if the file content hash matches. If a file changed, the task is re-queued automatically.
- Generates morning reports (JSON + Markdown) and writes per-run JSONL logs.

## Commands
From repo root:

### Smoke test (max 3 tasks)
```powershell
node scripts/nightshift-runner.mjs --smoke
```

### Full run
```powershell
node scripts/nightshift-runner.mjs --full
```

### Deterministic task list (useful for tests)
```powershell
# task-list.json must contain a JSON array of repo-relative paths
node scripts/nightshift-runner.mjs --full --task-list .nightshift/task-list.json
```

### Custom state/log directory
```powershell
node scripts/nightshift-runner.mjs --full --state-dir .nightshift/nightshift-runner-test
```

## Startup/shutdown/restart/recovery
- **Shutdown gracefully:** `Ctrl+C` (SIGINT) or `SIGTERM`. In-progress tasks are marked **interrupted**.
- **Restart:** re-run the same command (`--smoke` or `--full`).
- **Recovery artifacts (default):**
  - `./.nightshift/nightshift-runner/checkpoint.json`
  - `./.nightshift/nightshift-runner/run.jsonl`
  - `./.nightshift/nightshift-runner/reports/`

## Exit codes
- `0` — no failed tasks
- `1` — at least one task failed
- `2` — at least one task was interrupted

## Tests
NightShift runner tests (mock API, deterministic task lists):

```powershell
node scripts/nightshift-runner.test.mjs
```
