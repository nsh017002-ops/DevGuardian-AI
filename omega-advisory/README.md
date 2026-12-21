# DevGuardian AI - Omega Multi-Agent Advisory

An advisory workflow powered by Future AGI Omega and local Ollama.

## Architecture

1. DevGuardian performs static JavaScript/TypeScript analysis.
2. The backend constructs filtered finding metadata.
3. The Omega Review Agent generates recommendations.
4. The Omega Validation Agent reviews recommendations.
5. A deterministic output gate checks the returned structure.
6. Accepted advisories appear in the dashboard and PDF/JSON reports.

## Requirements

- Node.js 22.12+ (tested with Node.js 26.7.0)
- Omega CLI 1.8.3
- Ollama
- qwen2.5-coder:1.5b

## Installation

```powershell
npm.cmd install -g @future-agi/omega@1.8.3
ollama pull qwen2.5-coder:1.5b
```

## Validate workflows

Run from the omega-advisory directory:

```powershell
omega.cmd validate --spec omega.agent.json --json
omega.cmd workflow validate omega.workflow.json --json
omega.cmd workflow validate omega.workflow.local.json --json
```

## Backend integration

From the backend directory:

```powershell
$env:OMEGA_CLI_PATH = Join-Path (npm.cmd root -g) '@future-agi\omega\omega-launch.cjs'
$env:OMEGA_ADVISORY_TIMEOUT_MS = '120000'
$env:OMEGA_ADVISORY_MODEL_ID = 'qwen2.5-coder:1.5b'
npm.cmd install
npm.cmd run dev
```

The backend uses omega.workflow.local.json with the local
Ollama endpoint http://127.0.0.1:11434/v1.

## API endpoints

- GET /api/omega/status
- POST /api/omega/advisories

## Privacy and reliability

- Omega receives filtered finding metadata, not raw source code.
- Agent tools and skills are disabled.
- Agent memory and learning are disabled.
- Submitted source code is not executed.
- Output validation rejects malformed or inconsistent advisories.
- At most five static findings are reviewed per request.
- Recommendations require human review.
- Windows sandbox network restrictions are not fully enforceable.
- Credential redaction is best-effort, not guaranteed.

## Testing

Install backend dependencies first, then run from omega-advisory:

```powershell
npm.cmd run test:unit
```

Verified during development:

- 88 backend tests passed.
- 12 Omega unit tests passed.
- Live local Ollama workflow tested.
- Dashboard advisory generation tested.
- Report preview, PDF and JSON exports verified.

Output validation does not guarantee technical correctness.
The echo workflow is retained for smoke testing.
Unused generated scaffold and runtime files are excluded from Git.
