export { maybeStringLiteralText } from './astUtils';

export const SENSITIVE_MASK = '[REDACTED]';

export function maskSensitiveValue(value: string) {
  const trimmed = value.trim();
  if (trimmed.length <= 6) return SENSITIVE_MASK;
  const head = trimmed.slice(0, 3);
  const tail = trimmed.slice(-2);
  return `${head}${SENSITIVE_MASK}${tail}`;
}
