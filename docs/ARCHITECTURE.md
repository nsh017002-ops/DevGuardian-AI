# DevGuardian-AI Architecture

This document describes how the frontend UI, backend APIs, static analyzers, and local AI (Ollama) work together.

## High-level flow

```mermaid
flowchart TD
  U["User / Browser"] --> F["Frontend: React + Vite + Tailwind"]
  F -->|GET /api/health| B["Backend: Express + TypeScript"]
  F -->|POST /api/analyze| A["Analysis Engine"]

  A --> R1["Bug Detectors (AST traversal)"]
  A --> R2["Security Detectors (AST + static patterns)"]
  R1 --> C["Consolidation"]
  R2 --> C
  A --> S["Scoring + quality score (heuristic)"]

  F -->|GET /api/ai/status| O["OllamaService (health check)"]
  F -->|POST /api/ai/suggestions| G["AI Suggestion Service"]
  G --> A
  G --> P["Prompt builder (allowed rule IDs + source excerpt)"]
  G --> L["Ollama /api/generate (local loopback)"]
  L --> M["Model JSON output"]
  M --> V["Validation / Grounding (ruleId + optional lineNumber)"]
  V --> E["AI suggestions + limitations"]

  F --> X1["Report Preview"]
  X1 --> X2["Export JSON"]
  X1 --> X3["Export PDF"]
```


## Components

- **Frontend (`frontend/`)**
  - Dashboard UI with sections + sidebar navigation.
  - Calls backend APIs for analysis and AI suggestions.
  - Exports reports via **JSON** (structured snapshot) and **PDF** (via `jspdf`).

- **Backend (`backend/`)**
  - **Express API** exposing:
    - `/api/health`
    - `/api/analyze`
    - `/api/ai/status`
    - `/api/ai/suggestions`
  - **Analysis engine** uses the TypeScript compiler API to parse input in-memory and runs static detectors.
  - **Ollama integration** is restricted to local loopback requests only.
  - **AI suggestion service** validates the model’s JSON response before returning it.

## Validation and safety model

- Static analysis **never executes** submitted code.
- AI suggestions are advisory and best-effort.
- The backend performs conservative grounding validation:
  - `relatedRuleId` is only kept if it matches known static rule IDs.
  - `lineNumber` is only kept if it is valid (within the 1-based line range).
  - Further recommendation consistency checks are applied to avoid claiming fully validated references when grounding is partial.
- Credential/token redaction is best-effort and does not guarantee perfect removal.

## Performance & UX optimizations

- Backend:
  - In-memory TypeScript parsing with `noLib` and `noResolve`.
  - Source payload caps (size + character limits).
- Frontend:
  - Lazy loading for heavy preview code.
  - Dynamic imports for charts and PDF generation.



## Omega multi-agent architecture

```mermaid
flowchart TD
    UI["React Dashboard"] --> API["Omega Advisory API"]
    API --> AST["Static Analysis Engine"]
    AST --> FILTER["Trusted Metadata Filter"]
    FILTER --> CLI["Omega CLI"]
    CLI --> REVIEW["Review Agent"]
    REVIEW --> VALIDATE["Validation Agent"]
    VALIDATE --> GATE["Deterministic Output Gate"]
    GATE --> UI
    UI --> REPORT["PDF and JSON Report Snapshot"]
    REVIEW -.-> MODEL["Local Ollama Model"]
    VALIDATE -.-> MODEL
```

### Implementation components

- backend/src/routes/omegaRoutes.ts
- backend/src/omega/omegaCliService.ts
- backend/src/omega/trustedFindings.ts
- backend/src/omegaAdvisoryShared/
- omega-advisory/omega.workflow.local.json
- frontend/src/services/omegaApi.ts
- frontend/src/dashboard/panels/OmegaAdvisoryPanel.tsx

### Execution boundaries

The backend derives trusted findings through static analysis and forwards only allowlisted metadata to Omega. Raw source is not forwarded to the Omega workflow.

The workflow uses two agents with disabled tools, skills, memory and learning. The deterministic output gate checks advisory structure, finding identifiers, severity consistency and validation status.

The backend limits the number of reviewed findings, concurrent requests, execution time and output size. Failures are surfaced without inventing successful advisories.

Omega output remains advisory. Structural validation cannot guarantee recommendation accuracy, and Windows sandbox network isolation is not fully enforceable.

### Report integration

Accepted advisories are associated with the corresponding analysis snapshot and included in report previews, PDF exports and JSON exports.

### Verification

- Backend regression tests: 88/88 passed.
- Omega unit tests: 12/12 passed.
- Total automated tests: 100/100 passed.
- Frontend production build and Omega typecheck passed.
- Live advisory generation and report exports tested.
