import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gateOmegaWorkflowOutput } from "./workflowOutputGate.ts";
import type { SanitizedFinding } from "./advisoryOutputValidator.ts";

function originalFindings(): SanitizedFinding[] {
  return [
    {
      findingId: "DG-001",
      severity: "high",
      title: "SQL injection risk",
      explanation: "untrusted input reaches query construction",
    },
    {
      findingId: "DG-002",
      severity: "medium",
      title: "XSS risk",
      explanation: "unescaped HTML output",
    },
  ];
}

function validAdvisoriesJson(): string {
  return JSON.stringify({
    advisories: [
      {
        findingId: "DG-001",
        title: "SQL injection risk",
        explanation: "untrusted input reaches query construction",
        severity: "high",
        recommendation:
          "Use parameterized queries / prepared statements in your JavaScript data layer; remove string concatenation.",
        validationStatus: "valid",
        limitations: "ok",
      },
      {
        findingId: "DG-002",
        title: "XSS risk",
        explanation: "unescaped HTML output",
        severity: "medium",
        recommendation:
          "Escape/encode output in the JavaScript/TypeScript view layer (e.g., HTML-escape) and avoid injecting raw HTML.",
        validationStatus: "valid",
        limitations: "ok",
      },
    ],
  });
}

function previouslyObservedInvalidOutputJson(): string {
  // Simulate the model producing a C#-style recommendation but still marking it valid.
  return JSON.stringify({
    advisories: [
      {
        findingId: "DG-001",
        title: "SQL injection risk",
        explanation: "untrusted input reaches query construction",
        severity: "high",
        recommendation:
          "namespace MyApp { public class A { void M() { System.Console.WriteLine(\"x\"); } } }",
        validationStatus: "valid",
        limitations: "ok",
      },
      {
        findingId: "DG-002",
        title: "XSS risk",
        explanation: "unescaped HTML output",
        severity: "medium",
        recommendation:
          "Escape/encode output in the JavaScript/TypeScript view layer (e.g., HTML-escape) and avoid injecting raw HTML.",
        validationStatus: "valid",
        limitations: "ok",
      },
    ],
  });
}

describe("gateOmegaWorkflowOutput (integration w/ synthetic workflow results)", () => {
  it("rejects when workflow did not succeed", () => {
    const result = gateOmegaWorkflowOutput({
      workflowRunResult: { status: "failed", output: { content: validAdvisoriesJson() } },
      originalSanitizedFindings: originalFindings(),
    });

    assert.equal(result.status, "rejected");
    if (result.status === "rejected") {
      assert.equal(result.errors[0].code, "workflow_not_succeeded");
    }
  });

  it("validates when workflow succeeded and content is valid JSON", () => {
    const result = gateOmegaWorkflowOutput({
      workflowRunResult: { status: "succeeded", output: { content: validAdvisoriesJson() } },
      originalSanitizedFindings: originalFindings(),
    });

    assert.equal(result.status, "validated");
    if (result.status === "validated") {
      assert.equal(result.advisories.length, 2);
    }
  });

  it("rejects previously observed invalid output (non-JS/TS recommendation)", () => {
    const result = gateOmegaWorkflowOutput({
      workflowRunResult: { status: "succeeded", output: { content: previouslyObservedInvalidOutputJson() } },
      originalSanitizedFindings: originalFindings(),
    });

    assert.equal(result.status, "rejected");
    if (result.status === "rejected") {
      assert.ok(result.errors.some((e) => e.code === "output_recommendation_non_js_ts"));
    }
  });

  it("returns unavailable when workflow content cannot be extracted", () => {
    const result = gateOmegaWorkflowOutput({
      workflowRunResult: { status: "succeeded", output: { wrong: 123 } },
      originalSanitizedFindings: originalFindings(),
    });

    assert.equal(result.status, "unavailable");
  });
});
