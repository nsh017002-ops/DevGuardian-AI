import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateAdvisoryOutput, type SanitizedFinding } from "./advisoryOutputValidator.ts";

function baseOriginal(): SanitizedFinding[] {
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

function validOutputJson(): string {
  return JSON.stringify({
    advisories: [
      {
        findingId: "DG-001",
        title: "SQL injection risk",
        explanation: "Static analysis indicates untrusted input is concatenated into a query string.",
        severity: "high",
        recommendation: "Use parameterized queries / prepared statements in your JavaScript data layer; remove string concatenation.",
        validationStatus: "valid",
        limitations: "No additional evidence was provided beyond the sanitized finding.",
      },
      {
        findingId: "DG-002",
        title: "XSS risk",
        explanation: "Analysis shows unescaped HTML from user input in a render path.",
        severity: "medium",
        recommendation: "Escape/encode output in the JavaScript/TypeScript view layer (e.g., HTML-escape) and avoid injecting raw HTML.",
        validationStatus: "valid",
        limitations: "No additional evidence was provided beyond the sanitized finding.",
      },
    ],
  });
}

describe("validateAdvisoryOutput (deterministic)", () => {
  it("accepts valid plain JSON", () => {
    const result = validateAdvisoryOutput({
      rawModelOutput: validOutputJson(),
      originalSanitizedFindings: baseOriginal(),
    });

    assert.equal(result.status, "validated");
    if (result.status === "validated") {
      assert.equal(result.advisories.length, 2);
      assert.equal(result.advisories[0].findingId, "DG-001");
    }
  });

  it("accepts a single ```json fence wrapper", () => {
    const fenced = "```json\n" + validOutputJson() + "\n```";
    const result = validateAdvisoryOutput({
      rawModelOutput: fenced,
      originalSanitizedFindings: baseOriginal(),
    });

    assert.equal(result.status, "validated");
  });

  it("rejects malformed JSON as unavailable", () => {
    const result = validateAdvisoryOutput({
      rawModelOutput: "{ invalid json ",
      originalSanitizedFindings: baseOriginal(),
    });

    assert.equal(result.status, "unavailable");
    if (result.status !== "unavailable") throw new Error("unexpected");
    assert.ok(result.errors.some((e) => e.code === "json_parse_failed"));
  });

  it("rejects duplicate advisories by findingId", () => {
    const bad = JSON.stringify({
      advisories: [
        {
          findingId: "DG-001",
          title: "SQL injection risk",
          explanation: "x",
          severity: "high",
          recommendation: "Use parameterized queries.",
          validationStatus: "valid",
          limitations: "",
        },
        {
          findingId: "DG-001",
          title: "SQL injection risk",
          explanation: "y",
          severity: "high",
          recommendation: "Use parameterized queries.",
          validationStatus: "valid",
          limitations: "",
        },
        {
          findingId: "DG-002",
          title: "XSS risk",
          explanation: "z",
          severity: "medium",
          recommendation: "Escape output.",
          validationStatus: "valid",
          limitations: "",
        },
      ],
    });

    const result = validateAdvisoryOutput({
      rawModelOutput: bad,
      originalSanitizedFindings: baseOriginal(),
    });

    assert.equal(result.status, "rejected");
    if (result.status === "rejected") {
      assert.ok(result.errors.some((e) => e.code === "output_duplicate_findingId"));
    }
  });

  it("rejects unrelated findingId", () => {
    const bad = JSON.stringify({
      advisories: [
        {
          findingId: "DG-999",
          title: "Nope",
          explanation: "n/a",
          severity: "high",
          recommendation: "Use parameterized queries.",
          validationStatus: "valid",
          limitations: "",
        },
        {
          findingId: "DG-002",
          title: "XSS risk",
          explanation: "x",
          severity: "medium",
          recommendation: "Escape output.",
          validationStatus: "valid",
          limitations: "",
        },
      ],
    });

    const result = validateAdvisoryOutput({
      rawModelOutput: bad,
      originalSanitizedFindings: baseOriginal(),
    });

    assert.equal(result.status, "rejected");
    if (result.status === "rejected") {
      assert.ok(result.errors.some((e) => e.code === "output_unrelated_findingId"));
    }
  });

  it("rejects severity mismatch", () => {
    const parsed = JSON.parse(validOutputJson());
    parsed.advisories[0].severity = "medium"; // should be high
    const bad = JSON.stringify(parsed);

    const result = validateAdvisoryOutput({
      rawModelOutput: bad,
      originalSanitizedFindings: baseOriginal(),
    });

    assert.equal(result.status, "rejected");
    if (result.status === "rejected") {
      assert.ok(result.errors.some((e) => e.code === "output_severity_mismatch"));
    }
  });

  it("rejects clearly non-JS/TS recommendations", () => {
    const parsed = JSON.parse(validOutputJson());
    parsed.advisories[0].recommendation =
      "namespace MyApp { public class A { void M() { System.Console.WriteLine(\"x\"); } } }";
    const bad = JSON.stringify(parsed);

    const result = validateAdvisoryOutput({
      rawModelOutput: bad,
      originalSanitizedFindings: baseOriginal(),
    });

    assert.equal(result.status, "rejected");
    if (result.status === "rejected") {
      assert.ok(result.errors.some((e) => e.code === "output_recommendation_non_js_ts"));
    }
  });

  it("rejects validationStatus != valid", () => {
    const parsed = JSON.parse(validOutputJson());
    parsed.advisories[0].validationStatus = "invalid";
    const bad = JSON.stringify(parsed);

    const result = validateAdvisoryOutput({
      rawModelOutput: bad,
      originalSanitizedFindings: baseOriginal(),
    });

    assert.equal(result.status, "rejected");
    if (result.status === "rejected") {
      assert.ok(result.errors.some((e) => e.code === "output_validationStatus_not_valid"));
    }
  });
});
