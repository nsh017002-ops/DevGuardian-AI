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

