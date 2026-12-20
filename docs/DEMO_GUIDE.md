# DevGuardian-AI Hackathon Demo Guide (3–5 minutes)

Goal: demonstrate a realistic user journey—upload code, run static analysis, optionally generate AI suggestions locally, and export a professional report.

## What you should have ready

- Backend running (Node/Express)
- Frontend running (Vite)
- Ollama running locally (optional but recommended for AI suggestions)
- A small JavaScript/TypeScript snippet containing at least one:
  - security pattern (e.g., `eval`, `Function`, `innerHTML`, or insecure crypto names)
  - and one bug pattern (e.g., unreachable code or loose equality)

## Demo script

### 1) Open the dashboard (30–45s)
- Show the landing/dashboard overview.
- Mention that the analysis is **static AST-based** (no code execution).

### 2) Paste/upload code and run analysis (45–60s)
- Paste the demo code into the input panel.
- Click **Analyze Code**.
- Explain what appears:
  - Quality score (heuristic)
  - Rule findings (bug + security)
  - Metrics (lines/functions/complexity/nesting)

### 3) Explain the “findings are best-effort” (15–20s)
- Briefly highlight that:
  - detections are heuristics,
  - unused-variable detection is best-effort,
  - safety scoring is derived from static security findings.

### 4) Generate AI suggestions locally (optional, 45–75s)
- If Ollama is available, click **Generate AI Suggestions**.
- Point out:
  - AI suggestions are advisory.
  - The UI distinguishes **validated references** vs **unverified suggestions**.
  - Credential redaction is best-effort.
  - The backend rejects invalid JSON / malformed outputs.

### 5) Export a report (30–45s)
- Click **View Full Report**.
- Demonstrate both:
  - **Download JSON**
  - **Download PDF**
- Mention that the PDF/JSON export includes:
  - static findings, quality metrics, AI summary, and AI suggestions/limitations (when available).

### 6) Closing (10–15s)
- Summarize: DevGuardian-AI combines static analysis with local AI suggestions and produces an exportable security review report.
- Keep expectations realistic: not guaranteed accuracy.

## Suggested demo snippet ideas

- `eval("…")` or `new Function("…")`
- `innerHTML = ...`
- `md5(...)` / `sha1(...)`
- `quantity == 0`

