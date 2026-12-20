export type Severity = 'low' | 'medium' | 'high';
export type Confidence = 'low' | 'medium' | 'high';

export type FindingCategory = 'bug' | 'security';

export type RuleFinding = {
  ruleId: string;
  title: string;
  category: FindingCategory;
  severity: Severity;
  confidence: Confidence;
  description: string;

  filename: string;
  line: number; // 1-based
  column: number; // 1-based

  remediation: string;
};

export const SENSITIVE_MASK = '[REDACTED]';

/**
 * Redacts sensitive values while keeping a tiny prefix/suffix for debugging.
 * Never return the raw input.
 */
export function maskSensitiveValue(value: string) {
  const trimmed = value.trim();
  if (trimmed.length <= 6) return SENSITIVE_MASK;

  const head = trimmed.slice(0, 3);
  const tail = trimmed.slice(-2);
  return `${head}${SENSITIVE_MASK}${tail}`;
}

export function maskIfPotentiallySensitive(raw: string) {
  const v = raw.trim();
  // Extremely small values aren't meaningfully sensitive.
  if (v.length < 6) return v;

  return maskSensitiveValue(v);
}

export function clampLineColumn(line: number, column: number) {
  return {
    line: Math.max(1, Math.floor(line)),
    column: Math.max(1, Math.floor(column))
  };
}

export function defaultFindingLocation(filename: string) {
  return {
    filename,
    line: 1,
    column: 1
  };
}
