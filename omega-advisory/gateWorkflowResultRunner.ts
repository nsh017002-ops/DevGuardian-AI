import { gateOmegaWorkflowOutput } from "./workflowOutputGate.ts";
import type { SanitizedFinding } from "./advisoryOutputValidator.ts";

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

function mustParseJson<T>(value: string | undefined, fieldName: string): T {
  if (!value) {
    throw new Error(`Missing required arg: ${fieldName}`);
  }
  return JSON.parse(value) as T;
}

async function main() {
  const workflowRunJson = getArg("workflowRunJson");
  const originalSanitizedFindingsJson = getArg("originalSanitizedFindingsJson");

  const workflowRunResult = mustParseJson<unknown>(workflowRunJson, "workflowRunJson");
  const originalSanitizedFindings = mustParseJson<SanitizedFinding[]>(
    originalSanitizedFindingsJson,
    "originalSanitizedFindingsJson"
  );

  const gated = gateOmegaWorkflowOutput({
    workflowRunResult,
    originalSanitizedFindings,
  });

  // Print validation outcome only.
  process.stdout.write(JSON.stringify(gated));
}

main().catch((err) => {
  // Avoid leaking secrets.
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(JSON.stringify({ status: "error", reason: message }));
  process.exitCode = 1;
});
