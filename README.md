# DevGuardian-AI

## Project highlights

- **Omega multi-agent advisory workflow** powered by Future AGI
- **100 passing automated tests** (88 backend + 12 Omega)

- **Static bug & defensive security detection** (AST-only; no code execution)
- **Local AI recommendations** via Ollama (loopback-restricted)
- **Grounded/advisory labeling + conservative validation**
- **PDF + JSON report export**

**DevGuardian-AI** helps you review JavaScript/TypeScript code safely by combining:

- **static bug + defensive security detection** (AST-only; no code execution)
- **local AI suggestions** (optional, via Ollama on your machine)
- professional **PDF/JSON report export**

> ⚠️ Not a guaranteed security product. Static detection and AI suggestions are best-effort heuristics and must be reviewed by a human.

## Table of contents

- [Omega multi-agent integration](#omega-multi-agent-integration)
- [Problem statement](#problem-statement)
- [Proposed solution](#proposed-solution)
- [Key features](#key-features)
- [Supported languages](#supported-languages)
- [Technology stack](#technology-stack)
- [System architecture](#system-architecture)
- [Complete project folder structure](#complete-project-folder-structure)
- [Installation prerequisites (Windows)](#installation-prerequisites-windows)
- [Windows installation & startup (step-by-step)](#windows-installation--startup-step-by-step)
- [Ollama setup & model configuration](#ollama-setup--model-configuration)
- [API endpoint documentation](#api-endpoint-documentation)
- [Static bug & security detection capabilities](#static-bug--security-detection-capabilities)
- [Code quality and safety scoring methodology](#code-quality-and-safety-scoring-methodology)
- [AI recommendation workflow and validation limitations](#ai-recommendation-workflow-and-validation-limitations)
- [PDF and JSON report export features](#pdf-and-json-report-export-features)
- [Testing instructions & latest recorded results](#testing-instructions--latest-recorded-results)
- [Performance optimization details](#performance-optimization-details)
- [Privacy and security design](#privacy-and-security-design)
- [Known limitations](#known-limitations)
- [Future scope](#future-scope)
- [Hackathon demonstration workflow](#hackathon-demonstration-workflow)


## Omega multi-agent integration

DevGuardian-AI integrates Future AGI Omega 1.8.3 with a local Ollama model to provide an additional advisory workflow.

### How it works

1. The backend performs static JavaScript/TypeScript analysis.
2. A trusted metadata filter selects up to five detected findings.
3. The Omega Review Agent generates defensive recommendations.
4. The Omega Validation Agent assesses the recommendations.
5. A deterministic output gate checks the final structured response.
6. Accepted advisories appear in the dashboard and PDF/JSON reports.

```mermaid
flowchart TD
    A["Submitted JavaScript / TypeScript"] --> B["Static Analysis Engine"]
    B --> C["Trusted Finding Metadata"]
    C --> D["Omega Review Agent"]
    D --> E["Omega Validation Agent"]
    E --> F["Deterministic Output Gate"]
    F -->|Accepted| G["Omega Advisory Dashboard"]
    F -->|Rejected| H["Safe Error State"]
    G --> I["PDF and JSON Reports"]
```

### Omega setup on Windows

Install Omega and prepare the local model:

```powershell
npm.cmd install -g @future-agi/omega@1.8.3
ollama pull qwen2.5-coder:1.5b
```

From the project root, configure and start the backend:

```powershell
cd backend
npm.cmd install
$env:OMEGA_CLI_PATH = Join-Path (npm.cmd root -g) '@future-agi\omega\omega-launch.cjs'
$env:OMEGA_ADVISORY_TIMEOUT_MS = '120000'
$env:OMEGA_ADVISORY_MODEL_ID = 'qwen2.5-coder:1.5b'
npm.cmd run dev
```

Start the frontend in a separate terminal.

### Omega API endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | /api/omega/status | Reports CLI configuration and model settings |
| POST | /api/omega/advisories | Analyzes source and generates filtered advisories |

The POST endpoint accepts sourceCode and language. It does not accept client-supplied findings.

### Privacy and reliability

- Raw submitted source code is not forwarded to Omega.
- Omega receives allowlisted static finding metadata.
- The configured workflow uses a local Ollama endpoint.
- Agent tools, skills, memory and learning are disabled.
- Submitted code is never executed.
- Invalid or incomplete advisory output is rejected.
- Output validation does not guarantee technical correctness.
- Windows sandbox network isolation is not fully enforceable.
- Human review remains necessary.

### Omega verification

From the project root, after installing backend dependencies:

```powershell
cd omega-advisory
npm.cmd install
npm.cmd run validate
npm.cmd run validate:local
npm.cmd run typecheck
npm.cmd run test:unit
```

Latest recorded results:

- 88 backend tests passed.
- 12 Omega unit tests passed.
- 100 total automated tests passed.
- Omega agent and workflow specifications validated.
- Omega TypeScript check passed.
- Live Omega advisory generation tested.
- PDF and JSON advisory exports tested.
- Frontend production build successful.

See [Omega integration documentation](omega-advisory/README.md) for additional details.


## Problem statement

Teams need fast feedback on potential bugs and security issues during development, but full runtime scanning is often expensive or unsafe (requires executing code). Traditional linters alone may miss deeper reasoning cues, while cloud AI tools can raise privacy concerns.

## Proposed solution

DevGuardian-AI provides an interactive dashboard that:

1. Runs **in-memory static analysis** using the TypeScript compiler API.
2. Applies a curated set of **bug and defensive security detectors** (no execution).
3. Optionally requests **local AI recommendations** from an Ollama model.
4. Returns advisory suggestions with conservative **grounding/validation**.
5. Exports a structured **report snapshot** to PDF and JSON.

## Key features

- **Static analysis (JavaScript + TypeScript)**
- **13 static detection rules** (8 bug + 5 security rules)
- **Heuristic code quality & safety scoring** with documented limitations
- **Local AI suggestions** (Ollama loopback-only) + JSON schema validation
- **Rule/line grounding validation** so the UI distinguishes validated vs unverified recommendations
- **PDF + JSON report export** (sanitized for credential-like literals)
- **Premium dark cybersecurity theme** + responsive dashboard UI

## Supported languages

- `typescript`
- `javascript`

## Technology stack

### Frontend

- React + TypeScript
- Vite (build tool)
- Tailwind CSS
- Charts: `recharts`
- PDF export: `jspdf`

### Backend

- Node.js
- Express
- TypeScript
- Static analysis: TypeScript compiler API + AST traversal

### Local AI integration

- Ollama (`/api/tags` and `/api/generate`)
- **Loopback-only** requests (local machine)

## System architecture

```mermaid
flowchart TD
  U["User / Browser"] --> F["Frontend: React + Vite + Tailwind"]
  F -->|GET /api/health| B["Backend: Express"]
  F -->|POST /api/analyze| E["Analysis engine"]

  E --> D1["Bug detectors (AST)"]
  E --> D2["Security detectors (AST + static patterns)"]
  D1 --> C["Consolidation"]
  D2 --> C
  E --> Q["Quality scoring (heuristic)"]

  F -->|GET /api/ai/status| O["OllamaService (health check)"]
  F -->|POST /api/ai/suggestions| G["AISuggestionService"]
  G --> E
  G --> P["Prompt builder + credential redaction"]
  G --> L["Ollama /api/generate (local)"]
  L --> M["Model JSON"]
  M --> V["JSON parse + schema validation + grounding checks"]

  F --> R["Report preview"]
  R --> J["Export JSON"]
  R --> P2["Export PDF"]
```

## Complete project folder structure

```text
.

├─ backend/
│  ├─ src/
│  │  ├─ app.ts
│  │  ├─ server.ts
│  │  ├─ routes/
│  │  │  ├─ healthRoutes.ts
│  │  │  ├─ analyzeRoutes.ts
│  │  │  └─ aiRoutes.ts
│  │  ├─ analyzers/
│  │  │  ├─ analyzeEngine.ts
│  │  │  └─ detectors/
│  │  ├─ ai/
│  │  │  ├─ aiSuggestionService.ts
│  │  │  └─ aiSuggestionsSchema.ts
│  │  └─ ollama/
│  │     └─ ollamaService.ts
│  ├─ package.json
│  └─ tsconfig.json
├─ frontend/
│  ├─ src/
│  │  ├─ dashboard/
│  │  │  ├─ panels/
│  │  │  ├─ components/
│  │  │  │  └─ ReportPreview.tsx
│  │  │  ├─ reportPdfExporter.ts
│  │  │  └─ reportModel.ts
│  │  ├─ components/
│  │  └─ services/
│  ├─ package.json
│  └─ tsconfig.json
├─ docs/
│  ├─ ARCHITECTURE.md
│  └─ DEMO_GUIDE.md
├─ .env.example
└─ README.md
```

## Installation prerequisites (Windows)

- **Windows**
- **Node.js 22.12+ (tested with 26.7.0)** (Vite 8 requirement)
- Optional: **Ollama** installed and running locally

## Windows installation & startup (step-by-step)

> Tip: Use two terminals—one for backend and one for frontend.

### 1) Backend

```powershell
cd backend
npm install
npm run dev
```

Backend default: **http://localhost:5000**

### 2) Frontend

```powershell
cd frontend
npm install
npm run dev
```

Frontend default: **http://localhost:5173**

#### PowerShell troubleshooting (npm.cmd)

If PowerShell says it can’t find `npm` / `npm.cmd`:

- Confirm Node.js is installed (it ships with npm): `node --version`
- In a new terminal, run:
  - `where.exe npm`
  - `where.exe npm.cmd`
- If nothing is found, ensure the Node installation directory (commonly `C:\Program Files\nodejs\`) is on PATH.
- Restart the terminal after changing PATH and retry `npm install`.

### 3) Verify

- Open **http://localhost:5173**
- The homepage queries **GET `/api/health`** to show backend connectivity.

## Ollama setup & model configuration

DevGuardian-AI’s AI integration is local-only (loopback requests).

### 1) Configure environment variables

Copy the safe example:

```powershell
copy .env.example .env
```

Then update values only if needed.

Key variables:

- `OLLAMA_BASE_URL` (default: `http://127.0.0.1:11434`)
- `OLLAMA_MODEL` (default: `qwen2.5-coder:1.5b`)
- `OLLAMA_REQUEST_TIMEOUT_MS` (default: `180000`)
- `OLLAMA_DEFAULT_NUM_PREDICT` (default: `768`)
- `OLLAMA_TEMPERATURE` (default: `0.2`)

AI suggestion throughput and output caps:

- `AI_SUGGESTIONS_MAX_CONCURRENCY` (default: `2`)
- `AI_SUGGESTIONS_MAX_SOURCE_CHARS` (default: `12000`)
- `AI_SUGGESTIONS_MAX_OUTPUT_CHARS` (default: `40000`)

### 2) Ollama connectivity check

- `GET /api/ai/status` reports:
  - whether Ollama is reachable
  - whether the configured model is available

If Ollama is unavailable, the static analysis remains fully functional.

## API endpoint documentation

### GET `/api/health`

- Returns: `{ status: 'ok' }`

### POST `/api/analyze`

Request body:

```json
{
  "sourceCode": "...",
  "filename": "example.ts",
  "language": "typescript" 
}
```

Response:

- If syntax errors: HTTP **422** with `{ syntaxErrors: [...] }` (1-based line/column)
- Otherwise: HTTP **200** with:
  - `metrics`
  - `quality`
  - `ruleFindings`

Supported languages: `typescript`, `javascript`

### GET `/api/ai/status`

Checks local Ollama availability and configured model presence.

### POST `/api/ai/suggestions`

Restricted to local loopback requests only.

Request body:

```json
{
  "sourceCode": "...",
  "filename": "example.ts",
  "language": "typescript"
}
```

Returns:

- `metrics`, `quality`, `ruleFindings` (same as `/api/analyze`)
- `ai`: AI suggestions snapshot with:
  - `summary`
  - `suggestions`
  - `limitations`

Common error behavior (backend):

- **422**: invalid input syntax (`syntaxErrors`)
- **502**: Ollama output truncated or not valid JSON/schema
- **503**: Ollama unavailable or configured model missing

## Static bug & security detection capabilities

DevGuardian-AI uses AST-based detectors and static pattern heuristics.

### Bug detection rules (8)

- `BUG-UNREACHABLE-CODE`
- `BUG-EMPTY-CATCH`
- `BUG-DUPLICATE-SWITCH-CASE`
- `BUG-SUSPICIOUS-ASSIGNMENT-IN-CONDITION`
- `BUG-SWITCH-FALLTHROUGH`
- `BUG-SUSPICIOUS-EQUALITY-COMPARISON`
- `BUG-DUPLICATE-DECLARATION`
- `BUG-UNUSED-VARIABLE`

### Defensive security rules (5)

- `SEC-HARDCODED-CREDENTIALS`
- `SEC-UNSAFE-DYNAMIC-CODE`
- `SEC-INSECURE-CRYPTO-ALGORITHM`
- `SEC-UNSAFE-HTML-INSERTION`
- `SEC-SENSITIVE-INFO-IN-LOGS`

## Code quality and safety scoring methodology

DevGuardian-AI computes a **heuristic quality score (0..100)**.

### Quality components

- **Readability**: comment ratio, function length penalties
- **Maintainability**: cyclomatic complexity and nesting depth
- **Complexity**: cyclomatic complexity penalty
- **Safety**: derived from consolidated *security-category* findings

### Safety scoring

- Baseline safety score starts at **95**.
- Deductions per security finding severity:
  - `high`: -20 each
  - `medium`: -10 each
  - `low`: -5 each

### Scoring limitations (important)

- Metrics are heuristic approximations based on static AST traversal.
- Complexity/nesting/comment counts may differ from compiler or lint tool implementations.
- Safety is **not** a full security scanner and is **not** a guarantee.

## AI recommendation workflow and validation limitations

When AI suggestions are enabled:

1. Backend runs static analysis first (same as `/api/analyze`).
2. Backend builds a prompt containing:
   - a credential-redacted source excerpt
   - allowed `relatedRuleId` values (from detected static findings)
   - consolidated static findings
3. Backend requests local Ollama generation (loopback-only) and asks for **valid JSON**.
4. Backend parses and strictly validates the JSON response against the expected schema.
5. Backend performs grounding checks:
   - `relatedRuleId` is only kept if it matches known static `ruleId` values.
   - `lineNumber` is only kept if it is valid (within the 1-based line range).
   - When both `relatedRuleId` + `lineNumber` match a static finding, the backend validates that the recommendation is consistent with that finding.
   - For partially grounded suggestions, the UI distinguishes rule association vs validated line references.

### Known validation limitations

- Recommendation consistency uses heuristic text checks and may still produce false positives/negatives.
- Best-effort credential redaction is not guaranteed to catch all sensitive strings.
- AI output accuracy is not guaranteed.
- Recommendations are **advisory**: the UI and exports avoid claiming the source was actually modified, and clearly distinguish validated references (when present) vs unverified AI recommendations.

## PDF and JSON report export features

AI and analysis results are exportable from the report preview modal.

### JSON export

- Downloads a structured JSON snapshot containing:
  - static findings
  - quality components/metrics
  - heuristic limitations
  - AI summary, suggestions, and AI limitations (when available)

### PDF export

- Uses `jspdf` to generate a paginated PDF.
- Includes:
  - static findings
  - quality score and components
  - AI summary and advisory language
  - sanitized credential-like literals (best-effort)

## Testing instructions & latest recorded results

### Backend regression tests

Run:

```powershell
cd backend
npm test
```

Latest recorded results (from your verification):

- ✅ **88 backend tests passed**

### Frontend build verification

- ✅ **Frontend production build successful**
- ✅ **Main JavaScript bundle approximately 217.72 kB**

### Other verified results

- ✅ JavaScript and TypeScript static analysis
- ✅ 13 static detection rules
- ✅ Local Ollama integration using `qwen2.5-coder:1.5b`
- ✅ PDF and JSON export successfully tested
- ✅ Desktop and mobile navigation tested

> These results are the most recent *recorded* verification values; they are not derived automatically during this documentation update.

## Performance optimization details

- Backend:
  - in-memory TypeScript parsing with `noLib` and `noResolve`
  - source payload limit (~1MB) and maximum source character caps
- Frontend:
  - lazy loading for heavy report preview code
  - dynamic import of charts (when needed)
  - dynamic import of PDF generator (`jspdf`) only when exporting

## Privacy and security design

- **No code execution**: all detection is static parsing/heuristics.
- **Local AI only**: AI endpoints restrict requests to loopback.
- **Prompt redaction**: credential/token-like literals are redacted before sending excerpts to the AI.
- **Export sanitization**: PDF and JSON exports redact credential-like literals best-effort.

> ⚠️ This is not production-grade security. Credential redaction is best-effort and AI accuracy is not guaranteed.

## Known limitations

- Static analysis is heuristic; it can miss patterns that require runtime context.
- Unused-variable and control-flow detections are best-effort and may be incorrect for complex code.
- AI suggestions are advisory and validated only through conservative grounding checks.
- Bundle size: main JS bundle is approximately **217.72 kB** (recorded); further optimization may be needed for slower devices.

## Future scope

- Expand the rule set and improve detector precision.
- Improve AI grounding via richer evidence extraction.
- Improve credential redaction (more patterns, better tokenization).
- Add stronger UI workflows (guided review, diff previews, and user feedback loops).

## Hackathon demonstration workflow

1. Start backend + frontend.
2. Paste a small code sample with a known security/bad pattern.
3. Run **Analyze Code** and point out key findings.
4. If Ollama is available, generate **AI suggestions** and show how the UI distinguishes validated references vs unverified advice.
5. Open **View Full Report** and export **PDF** and **JSON**.

For a ready-made 3–5 minute script, see `docs/DEMO_GUIDE.md`.

## NightShift Autonomous Runner

The NightShift runner performs automated code analysis, AI-assisted
reviews, Omega advisory validation, checkpoint recovery, and reporting.

Start the backend before running these commands from the repository root.

### Smoke test

    node scripts/nightshift-runner.mjs --smoke --max-tasks-smoke 3

### Full execution

    node scripts/nightshift-runner.mjs --full --state-dir .nightshift/overnight --omega-timeout-ms 135000

To resume after interruption, run the same full execution command again.

Runtime logs, checkpoints, and morning reports are saved in the
selected state directory.

See [NightShift Runner Documentation](docs/nightshift-runner.md)
for additional details.

Omega advisories may be rejected or unavailable. Execution duration
depends on the workload and model performance.

## AI Tools Used

- Tirion: AI-assisted development, refactoring, and code quality improvements.
- GitHub Copilot: Coding assistance during development.
- ChatGPT: Architecture guidance, debugging, documentation, and demo preparation.
- Ollama: Local AI inference using Qwen models.
- Future AGI Omega: Multi-agent review and validation.
- SonarQube Cloud: Static code quality verification.

## NightShift Execution Evidence

- [Timestamped Run Log](runs/nightshift-2026-12-23/run.jsonl)
- [Morning Report](runs/nightshift-2026-12-23/morning-report-2026-12-23.md)
- [Execution Results and Limitations](runs/nightshift-2026-12-23/README.md)
- [Project Demo Video](https://youtu.be/Prai3da_L4o)

The run completed 67 of 68 tasks. Checkpoint recovery was
demonstrated, but six consecutive hours of unattended execution
were not achieved due to interruptions.
