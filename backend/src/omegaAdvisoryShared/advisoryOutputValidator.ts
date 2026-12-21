export type SanitizedFinding = {
  findingId: unknown;
  severity: unknown;
  [k: string]: unknown;
};

export type Advisory = {
  findingId: string;
  title: string;
  explanation: string;
  severity: string;
  recommendation: string;
  validationStatus: string;
  limitations: string;
};

export type AdvisoryValidationSuccess = {
  status: "validated";
  advisories: Advisory[];
};

export type AdvisoryValidationFailure = {
  status: "rejected";
  reason: string;
  errors: Array<{ code: string; message: string; path?: string }>;
};

export type AdvisoryValidationUnavailable = {
  status: "unavailable";
  reason: string;
  errors: Array<{ code: string; message: string; path?: string }>;
};

export type AdvisoryValidationResult =
  | AdvisoryValidationSuccess
  | AdvisoryValidationFailure
  | AdvisoryValidationUnavailable;

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null;
}

function isString(x: unknown): x is string {
  return typeof x === "string";
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function unwrapSingleJsonMarkdownFence(raw: string): string {
  const trimmed = raw.trim();

  if (
    trimmed.length < 6 ||
    !trimmed.startsWith('```') ||
    !trimmed.endsWith('```')
  ) {
    return raw;
  }

  const start = trimmed.slice(3, 7).toLowerCase() === 'json' ? 7 : 3;
  const inner = trimmed.slice(start, -3).trim();

  if (inner.startsWith('```')) {
    return raw;
  }

  return inner;
}
function tryParseJson(raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(raw);
    return { ok: true, value: parsed };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) };
  }
}

function recommendationClearlyNonJsTs(rec: string): boolean {
  const patterns: RegExp[] = [
    /\bC#\b/i,
    /\bnamespace\s+[A-Za-z_][A-Za-z0-9_]*\b/i,
    /\busing\s+[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*\b/i,
    /\bpublic\s+class\b/i,
    /\bstatic\s+void\s+Main\b/i,
    /\bSystem\./i,
    /\bConsole\.Write(Line)?\b/i,
    /\bprintf\b/i,
    /\bimport\s+java\b/i,
    /\bdef\s+\w+\s*\(/i,
    /\bfrom\s+\w+\s+import\b/i,
  ];
  return patterns.some((p) => p.test(rec));
}

function validateExpectedOutputSchema(value: unknown):
  | { ok: true; advisories: Advisory[] }
  | { ok: false; reason: string; errors: AdvisoryValidationFailure["errors"] } {
  if (!isRecord(value)) {
    return {
      ok: false,
      reason: "Output root must be an object",
      errors: [{ code: "schema_root_not_object", message: "Root is not an object" }],
    };
  }

  if (!hasOwn(value, "advisories")) {
    return {
      ok: false,
      reason: "Missing advisories",
      errors: [{ code: "schema_missing_advisories", message: "Missing advisories field" }],
    };
  }

  const advs = (value as Record<string, unknown>).advisories;
  if (!Array.isArray(advs)) {
    return {
      ok: false,
      reason: "advisories must be an array",
      errors: [{ code: "schema_advisories_not_array", message: "advisories is not an array" }],
    };
  }

  const out: Advisory[] = [];
  const errors: AdvisoryValidationFailure["errors"] = [];

  advs.forEach((a, idx) => {
    const path = `advisories[${idx}]`;
    if (!isRecord(a)) {
      errors.push({ code: "schema_advisory_not_object", message: "Advisory is not an object", path });
      return;
    }

    const required: Array<keyof Advisory> = [
      "findingId",
      "title",
      "explanation",
      "severity",
      "recommendation",
      "validationStatus",
      "limitations",
    ];

    for (const k of required) {
      if (!hasOwn(a, k as string)) {
        errors.push({ code: "schema_missing_field", message: `Missing field ${k}`, path });
        return;
      }
      if (!isString((a as Record<string, unknown>)[k as string])) {
        errors.push({ code: "schema_field_not_string", message: `Field ${k} must be a string`, path });
        return;
      }
    }

    out.push(a as Advisory);
  });

  if (errors.length > 0) {
    return { ok: false, reason: "Schema validation failed", errors };
  }

  return { ok: true, advisories: out };
}

function validateAgainstOriginal(
  advisories: Advisory[],
  originalSanitizedFindings: SanitizedFinding[]
): AdvisoryValidationResult {
  const errors: AdvisoryValidationFailure["errors"] = [];

  const originalClean = originalSanitizedFindings.map((f, idx) => {
    const path = `sanitizedFindings[${idx}]`;
    if (!isRecord(f)) {
      errors.push({ code: "original_not_object", message: "Sanitized finding is not an object", path });
      return null;
    }
    if (!isString(f.findingId)) {
      errors.push({ code: "original_missing_findingId", message: "findingId must be a string", path });
      return null;
    }
    if (!isString(f.severity)) {
      errors.push({ code: "original_missing_severity", message: "severity must be a string", path });
      return null;
    }
    return {
      findingId: f.findingId,
      severity: f.severity,
    };
  });

  if (errors.length > 0) {
    return { status: "rejected", reason: "Invalid original sanitized input", errors };
  }

  const original = originalClean as Array<{ findingId: string; severity: string }>;
  const originalById = new Map<string, { severity: string }>();
  for (const f of original) {
    if (originalById.has(f.findingId)) {
      return {
        status: "rejected",
        reason: "Duplicate findingIds in original input",
        errors: [{ code: "original_duplicate_findingId", message: `Duplicate findingId ${f.findingId}` }],
      };
    }
    originalById.set(f.findingId, { severity: f.severity });
  }

  const outIds = new Set<string>();
  for (const a of advisories) {
    if (outIds.has(a.findingId)) {
      errors.push({
        code: "output_duplicate_findingId",
        message: `Duplicate advisory findingId ${a.findingId}`,
        path: `advisories findingId=${a.findingId}`,
      });
    }
    outIds.add(a.findingId);

    if (!originalById.has(a.findingId)) {
      errors.push({
        code: "output_unrelated_findingId",
        message: `Advisory findingId ${a.findingId} is not present in the original sanitized findings`,
        path: `advisories findingId=${a.findingId}`,
      });
    }

    const expected = originalById.get(a.findingId);
    if (expected && a.severity !== expected.severity) {
      errors.push({
        code: "output_severity_mismatch",
        message: `Severity mismatch for findingId ${a.findingId}: expected ${expected.severity}, got ${a.severity}`,
        path: `advisories findingId=${a.findingId}`,
      });
    }

    if (a.validationStatus !== "valid") {
      errors.push({
        code: "output_validationStatus_not_valid",
        message: `validationStatus must be "valid" for acceptance; got ${a.validationStatus}`,
        path: `advisories findingId=${a.findingId}`,
      });
    }

    if (recommendationClearlyNonJsTs(a.recommendation)) {
      errors.push({
        code: "output_recommendation_non_js_ts",
        message: `Recommendation appears incompatible with JavaScript/TypeScript (non-JS/TS language signals detected).`,
        path: `advisories findingId=${a.findingId}`,
      });
    }
  }

  const missing: string[] = [];
  for (const [findingId] of originalById.entries()) {
    if (!outIds.has(findingId)) missing.push(findingId);
  }

  if (missing.length > 0) {
    errors.push({
      code: "output_missing_advisories",
      message: `Missing advisories for findingId(s): ${missing.join(", ")}`,
    });
  }

  if (errors.length > 0) {
    return { status: "rejected", reason: "Advisory output failed deterministic validation", errors };
  }

  return { status: "validated", advisories };
}

export function validateAdvisoryOutput(params: {
  rawModelOutput: string;
  originalSanitizedFindings: SanitizedFinding[];
}): AdvisoryValidationResult {
  const { rawModelOutput, originalSanitizedFindings } = params;

  const trimmed = rawModelOutput.trim();
  const maybeUnwrapped = unwrapSingleJsonMarkdownFence(trimmed);

  const parsed = tryParseJson(maybeUnwrapped);
  if (!parsed.ok) {
    if (maybeUnwrapped === rawModelOutput) {
      return {
        status: "unavailable",
        reason: "Model output was not valid JSON",
        errors: [{ code: "json_parse_failed", message: parsed.error }],
      };
    }
    const parsed2 = tryParseJson(rawModelOutput);
    if (!parsed2.ok) {
      return {
        status: "unavailable",
        reason: "Model output could not be parsed as JSON",
        errors: [{ code: "json_parse_failed", message: parsed2.error }],
      };
    }

    const schema2 = validateExpectedOutputSchema(parsed2.value);
    if (!schema2.ok) {
      return {
        status: "rejected",
        reason: schema2.reason,
        errors: schema2.errors,
      };
    }

    return validateAgainstOriginal(schema2.advisories, originalSanitizedFindings);
  }

  const schema = validateExpectedOutputSchema(parsed.value);
  if (!schema.ok) {
    return {
      status: "rejected",
      reason: schema.reason,
      errors: schema.errors,
    };
  }

  return validateAgainstOriginal(schema.advisories, originalSanitizedFindings);
}

export function stableStringifyJson(value: unknown): string {
  return JSON.stringify(value);
}
