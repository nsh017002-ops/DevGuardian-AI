import type { RuleFinding } from '../analyzers/findings';
import type { SupportedLanguage } from '../analyzers/analyzeEngine';

const RULE_CATALOG: Readonly<Record<string, string>> = Object.freeze({
  'BUG-UNREACHABLE-CODE': 'Unreachable code detected.',
  'BUG-EMPTY-CATCH': 'An empty catch block may silently ignore errors.',
  'BUG-DUPLICATE-SWITCH-CASE': 'Duplicate switch case detected.',
  'BUG-SUSPICIOUS-ASSIGNMENT-IN-CONDITION': 'Suspicious assignment in a condition.',
  'BUG-SWITCH-FALLTHROUGH': 'Possible unintended switch fallthrough.',
  'BUG-SUSPICIOUS-EQUALITY-COMPARISON': 'Loose equality comparison detected.',
  'BUG-DUPLICATE-DECLARATION': 'Duplicate declaration detected.',
  'BUG-UNUSED-VARIABLE': 'An unused variable was detected.',
  'SEC-HARDCODED-CREDENTIALS': 'Possible hardcoded credential detected.',
  'SEC-UNSAFE-DYNAMIC-CODE': 'Potentially unsafe dynamic code execution.',
  'SEC-INSECURE-CRYPTO-ALGORITHM': 'Potentially insecure cryptographic algorithm.',
  'SEC-UNSAFE-HTML-INSERTION': 'Potentially unsafe HTML insertion.',
  'SEC-SENSITIVE-INFO-IN-LOGS': 'Possible sensitive information in logs.'
});

export function buildTrustedOmegaFindings(
  findings: RuleFinding[],
  language: SupportedLanguage
) {
  return findings
    .filter(f => Object.prototype.hasOwnProperty.call(
      RULE_CATALOG, f.ruleId
    ))
    .map((f, index) => ({
      findingId: `DG-${index + 1}`,
      language,
      severity: f.severity,
      title: f.ruleId,
      explanation: RULE_CATALOG[f.ruleId]
    }));
}
