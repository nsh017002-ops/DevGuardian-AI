import {
  validateAdvisoryOutput,
  type AdvisoryValidationResult,
  type SanitizedFinding,
} from "./advisoryOutputValidator";

export type OmegaWorkflowRunResultLike = unknown;

export function extractFinalAgentContent(workflowRun: OmegaWorkflowRunResultLike):
  | { ok: true; content: string }
  | { ok: false; reason: string } {
  if (typeof workflowRun === "string") {
    return { ok: true, content: workflowRun };
  }
  if (!workflowRun || typeof workflowRun !== "object") {
    return { ok: false, reason: "Workflow result is not an object or string" };
  }

  const r = workflowRun as Record<string, unknown>;

  const directContent = r["content"];
  if (typeof directContent === "string") {
    return { ok: true, content: directContent };
  }

  const output = r["output"];
  if (output && typeof output === "object") {
    const o = output as Record<string, unknown>;
    if (typeof o["content"] === "string") return { ok: true, content: o["content"] };
    const maybe = o["result"];
    if (typeof maybe === "string") return { ok: true, content: maybe };
  }

  const result = r["result"];
  if (result && typeof result === "object") {
    const rr = result as Record<string, unknown>;
    if (typeof rr["content"] === "string") return { ok: true, content: rr["content"] };
  }

  return { ok: false, reason: "Could not extract final agent content" };
}

export function workflowSucceeded(workflowRun: OmegaWorkflowRunResultLike): boolean {
  if (!workflowRun || typeof workflowRun !== "object") return false;
  const r = workflowRun as Record<string, unknown>;
  const status = r["status"];
  if (typeof status !== "string") return false;
  return status.toLowerCase() === "succeeded" || status.toLowerCase() === "success";
}

export function gateOmegaWorkflowOutput(params: {
  workflowRunResult: OmegaWorkflowRunResultLike;
  originalSanitizedFindings: SanitizedFinding[];
  maxOutputChars?: number;
}): AdvisoryValidationResult {
  const {
    workflowRunResult,
    originalSanitizedFindings,
    maxOutputChars = 100_000,
  } = params;

  if (!workflowSucceeded(workflowRunResult)) {
    return {
      status: "rejected",
      reason: "Workflow did not succeed",
      errors: [{ code: "workflow_not_succeeded", message: "workflowRun.status was not succeeded" }],
    };
  }

  const extracted = extractFinalAgentContent(workflowRunResult);
  if (!extracted.ok) {
    return {
      status: "unavailable",
      reason: extracted.reason,
      errors: [{ code: "workflow_extract_failed", message: extracted.reason }],
    };
  }

  const content = extracted.content;
  if (content.length > maxOutputChars) {
    return {
      status: "unavailable",
      reason: `Model output exceeded max size (${maxOutputChars} chars)`,
      errors: [{ code: "output_too_large", message: "Model output exceeded max size" }],
    };
  }

  return validateAdvisoryOutput({ rawModelOutput: content, originalSanitizedFindings });
}

export function stableStringifyWorkflowJson(value: unknown): string {
  return JSON.stringify(value);
}
