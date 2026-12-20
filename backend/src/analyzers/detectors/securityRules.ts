import ts from 'typescript';

import type { DetectorParams } from './detectRules';
import type { RuleFinding } from '../findings';
import type { Confidence } from '../findings';
import { getLineAndColumn } from './astUtils';
import { maskSensitiveValue, maybeStringLiteralText } from './securityHelpers';

function finding(
  input: Omit<RuleFinding, 'filename' | 'line' | 'column'> & { line: number; column: number },
  filename: string
): RuleFinding {
  return {
    ruleId: input.ruleId,
    title: input.title,
    category: input.category,
    severity: input.severity,
    confidence: input.confidence,
    description: input.description,
    filename,
    line: input.line,
    column: input.column,
    remediation: input.remediation
  };
}

function nodeLoc(sourceFile: ts.SourceFile, node: ts.Node) {
  const { line, column } = getLineAndColumn(sourceFile, node);
  return { line, column };
}

function normalizeAlgo(s: string) {
  return s.trim().toLowerCase();
}

function confidenceHigh(): Confidence {
  return 'high';
}

function confidenceMedium(): Confidence {
  return 'medium';
}

function confidenceLow(): Confidence {
  return 'low';
}

function sensitiveVariableName(name: string) {
  return /password|passphrase|secret|token|apikey|api[_-]?key|access[_-]?key|private[_-]?key|credential|credentials|jwt|auth(?:orization)?/i.test(
    name
  );
}

function logSensitiveArgumentText(text: string) {
  return /password|secret|token|apikey|api[_-]?key|authorization|bearer|ssn|social[_-]?security|access[_-]?key/i.test(
    text
  );
}

function hardcodedCredentialRegex(value: string) {
  const v = value.trim();
  if (/^-----BEGIN (RSA|EC|DSA)? ?PRIVATE KEY-----/.test(v)) return true;
  if (/^-----BEGIN ENCRYPTED PRIVATE KEY-----/.test(v)) return true;
  if (/^ssh-(rsa|ed25519) /.test(v)) return true;

  // AWS access key id.
  if (/AKIA[0-9A-Z]{16}/.test(v)) return true;
  // Google API key (very rough).
  if (/AIza[0-9A-Za-z\-_]{35}/.test(v)) return true;
  // Generic JWT shape.
  if (/^[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/.test(v)) return true;

  // Heuristic: long-ish high-entropy strings.
  if (v.length >= 16 && /[A-Za-z]/.test(v) && /[0-9]/.test(v) && /[^\s]/.test(v)) return true;

  return false;
}

function maybeStringExpressionValue(expr: ts.Expression): string | null {
  return maybeStringLiteralText(expr);
}

export function detectSecurityRules(params: DetectorParams): RuleFinding[] {
  const { filename, sourceFile, sourceCode } = params;
  const findings: RuleFinding[] = [];

  // 1) Hardcoded credentials and secrets
  const visitHardcodedSecrets = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const varName = node.name.text;
      if (sensitiveVariableName(varName)) {
        const v = maybeStringExpressionValue(node.initializer);
        if (typeof v === 'string') {
          const isStrong = hardcodedCredentialRegex(v);
          const { line, column } = nodeLoc(sourceFile, node.initializer);
          findings.push(
            finding(
              {
                ruleId: 'SEC-HARDCODED-CREDENTIALS',
                title: 'Hardcoded credential or secret detected',
                category: 'security',
                severity: 'high',
                confidence: isStrong ? confidenceHigh() : confidenceMedium(),
                description: `A sensitive value is hardcoded into '${varName}'. The secret value is masked in this report.`,
                line,
                column,
                remediation:
                  'Move secrets to environment variables or a dedicated secret manager. Avoid committing real secrets to source control.'
              },
              filename
            )
          );
        }
      }
    }

    if (ts.isPropertyAssignment(node)) {
      const nameText = (() => {
        if (ts.isIdentifier(node.name)) return node.name.text;
        if (ts.isStringLiteralLike(node.name)) return node.name.text;
        return null;
      })();

      if (nameText && sensitiveVariableName(nameText) && node.initializer) {
        const v = maybeStringExpressionValue(node.initializer);
        if (typeof v === 'string') {
          const { line, column } = nodeLoc(sourceFile, node.initializer);
          const isStrong = hardcodedCredentialRegex(v);
          findings.push(
            finding(
              {
                ruleId: 'SEC-HARDCODED-CREDENTIALS',
                title: 'Hardcoded credential or secret detected',
                category: 'security',
                severity: 'high',
                confidence: isStrong ? confidenceHigh() : confidenceMedium(),
                description:
                  'A sensitive field in an object literal appears to be initialized with a hardcoded string constant (value masked).',
                line,
                column,
                remediation:
                  'Store secrets outside source code (environment variables/secret manager) and reference them at runtime.'
              },
              filename
            )
          );
        }
      }
    }

    ts.forEachChild(node, visitHardcodedSecrets);
  };

  visitHardcodedSecrets(sourceFile);

  // 2) Unsafe dynamic code execution
  const visitDynamicExec = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;

      if (ts.isIdentifier(callee) && callee.text === 'eval') {
        const { line, column } = nodeLoc(sourceFile, callee);
        findings.push(
          finding(
            {
              ruleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              title: 'Unsafe dynamic code execution (eval)',
              category: 'security',
              severity: 'high',
              confidence: confidenceHigh(),
              description: 'Static analysis detects a call to eval().',
              line,
              column,
              remediation:
                'Avoid eval(). Use safer parsing/dispatch strategies, or explicit allowlisted mappings.'
            },
            filename
          )
        );
      }

      if (ts.isIdentifier(callee) && callee.text === 'Function') {
        const { line, column } = nodeLoc(sourceFile, callee);
        findings.push(
          finding(
            {
              ruleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              title: 'Unsafe dynamic code execution (Function constructor)',
              category: 'security',
              severity: 'high',
              confidence: confidenceHigh(),
              description: 'Static analysis detects a call to the Function constructor.',
              line,
              column,
              remediation: 'Replace dynamic code generation with explicit, safe logic paths.'
            },
            filename
          )
        );
      }

      // setTimeout('string') / setInterval('string')
      if (ts.isIdentifier(callee) && (callee.text === 'setTimeout' || callee.text === 'setInterval')) {
        const firstArg = node.arguments[0];
        if (firstArg) {
          const str = maybeStringExpressionValue(firstArg);
          if (typeof str === 'string') {
            const { line, column } = nodeLoc(sourceFile, firstArg);
            findings.push(
              finding(
                {
                  ruleId: 'SEC-UNSAFE-DYNAMIC-CODE',
                  title: 'Unsafe dynamic code execution (string timer)',
                  category: 'security',
                  severity: 'high',
                  confidence: confidenceHigh(),
                  description:
                    'Static analysis detects setTimeout/setInterval with a string argument (value masked).',
                  line,
                  column,
                  remediation:
                    'Pass a function instead of a string to setTimeout/setInterval. Avoid interpreting strings as code.'
                },
                filename
              )
            );
          }
        }
      }
    }

    if (ts.isNewExpression(node)) {
      const expr = node.expression;
      if (ts.isIdentifier(expr) && expr.text === 'Function') {
        const { line, column } = nodeLoc(sourceFile, expr);
        findings.push(
          finding(
            {
              ruleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              title: 'Unsafe dynamic code execution (new Function)',
              category: 'security',
              severity: 'high',
              confidence: confidenceHigh(),
              description: 'Static analysis detects use of `new Function(...)`.',
              line,
              column,
              remediation: 'Avoid dynamic function construction. Replace it with safe, explicit logic.'
            },
            filename
          )
        );
      }
    }

    ts.forEachChild(node, visitDynamicExec);
  };

  visitDynamicExec(sourceFile);

  // 3) Insecure cryptographic algorithms
  const insecureAlgoRegexes: Array<{ re: RegExp; severity: 'medium' | 'high'; confidence: Confidence }> = [
    { re: /^md5$/i, severity: 'high', confidence: confidenceHigh() },
    { re: /^sha1$/i, severity: 'high', confidence: confidenceHigh() },
    { re: /rc4/i, severity: 'high', confidence: confidenceHigh() },
    { re: /3des|des\b|\bdes-?/i, severity: 'high', confidence: confidenceHigh() },
    { re: /aes-?ecb/i, severity: 'medium', confidence: confidenceMedium() }
  ];

  const visitCrypto = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isPropertyAccessExpression(callee)) {
        const method = callee.name.text;
        if (
          method === 'createHash' ||
          method === 'createHmac' ||
          method === 'createCipher' ||
          method === 'createCipheriv' ||
          method === 'createDecipher' ||
          method === 'createDecipheriv'
        ) {
          const arg0 = node.arguments[0];
          if (arg0) {
            const algo = maybeStringExpressionValue(arg0);
            if (typeof algo === 'string') {
              const normalized = normalizeAlgo(algo);
              const match = insecureAlgoRegexes.find((m) => m.re.test(normalized));
              if (match) {
                const { line, column } = nodeLoc(sourceFile, arg0);
                findings.push(
                  finding(
                    {
                      ruleId: 'SEC-INSECURE-CRYPTO-ALGORITHM',
                      title: 'Insecure cryptographic algorithm',
                      category: 'security',
                      severity: match.severity,
                      confidence: match.confidence,
                      description: `Static analysis detected use of a potentially insecure algorithm (value masked): ${maskSensitiveValue(algo)}.`,
                      line,
                      column,
                      remediation:
                        'Use modern, secure algorithms (e.g., SHA-256+ for hashes, AES-GCM for symmetric encryption) and follow current security guidance.'
                    },
                    filename
                  )
                );
              }
            }
          }
        }
      }
    }

    ts.forEachChild(node, visitCrypto);
  };

  visitCrypto(sourceFile);

  // 4) Unsafe HTML insertion
  const visitHtmlInsertion = (node: ts.Node) => {
    // innerHTML = ...
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const left = node.left;
      if (ts.isPropertyAccessExpression(left)) {
        const prop = left.name.text;
        if (prop === 'innerHTML' || prop === 'outerHTML') {
          const { line, column } = nodeLoc(sourceFile, left.name);
          findings.push(
            finding(
              {
                ruleId: 'SEC-UNSAFE-HTML-INSERTION',
                title: 'Unsafe HTML insertion (innerHTML/outerHTML)',
                category: 'security',
                severity: 'high',
                confidence: confidenceHigh(),
                description:
                  'Static analysis detects assignment to innerHTML/outerHTML, which can introduce XSS if content is not properly sanitized.',
                line,
                column,
                remediation:
                  'Prefer textContent or a safe templating approach. If you must set HTML, sanitize/escape untrusted input first.'
              },
              filename
            )
          );
        }
      }
    }

    // insertAdjacentHTML('beforeend', ...)
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const prop = node.expression.name.text;
      if (prop === 'insertAdjacentHTML') {
        const { line, column } = nodeLoc(sourceFile, node.expression);
        findings.push(
          finding(
            {
              ruleId: 'SEC-UNSAFE-HTML-INSERTION',
              title: 'Unsafe HTML insertion (insertAdjacentHTML)',
              category: 'security',
              severity: 'high',
              confidence: confidenceHigh(),
              description:
                'Static analysis detects insertAdjacentHTML, which can introduce XSS if provided content is untrusted.',
              line,
              column,
              remediation:
                'Use DOM APIs that create text nodes or sanitize/escape any untrusted HTML before insertion.'
            },
            filename
          )
        );
      }

      if (prop === 'write' || prop === 'writeln') {
        const objText = node.expression.expression.getText(sourceFile);
        if (objText === 'document') {
          const { line, column } = nodeLoc(sourceFile, node.expression);
          findings.push(
            finding(
              {
                ruleId: 'SEC-UNSAFE-HTML-INSERTION',
                title: 'Unsafe HTML insertion (document.write)',
                category: 'security',
                severity: 'high',
                confidence: confidenceHigh(),
                description:
                  'Static analysis detects document.write/document.writeln, which can lead to injection issues.',
                line,
                column,
                remediation: 'Avoid document.write. Use safe DOM updates instead.'
              },
              filename
            )
          );
        }
      }
    }

    ts.forEachChild(node, visitHtmlInsertion);
  };

  visitHtmlInsertion(sourceFile);

  // 5) Sensitive information in logs
  const visitLogs = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const propAccess = node.expression;
      const method = propAccess.name.text;

      const objText = propAccess.expression.getText(sourceFile);
      const isConsole = objText === 'console';

      if (isConsole && ['log', 'info', 'warn', 'error', 'debug', 'trace'].includes(method)) {
        // Deduplicate-friendly location: report sensitive logging findings at the console call site.
        const { line: callLine, column: callColumn } = nodeLoc(sourceFile, node);

        for (const arg of node.arguments) {
          if (ts.isStringLiteralLike(arg)) {
            const text = arg.text;
            if (logSensitiveArgumentText(text)) {
              const line = callLine;
              const column = callColumn;
              findings.push(
                finding(
                  {
                    ruleId: 'SEC-SENSITIVE-INFO-IN-LOGS',
                    title: 'Sensitive information exposed in logs',
                    category: 'security',
                    severity: 'medium',
                    confidence: confidenceHigh(),
                    description:
                      'This logging call includes a string literal containing sensitive keywords (value masked).',
                    line,
                    column,
                    remediation:
                      'Remove sensitive data from logs. If logging is required, log minimal context and never output secrets.'
                  },
                  filename
                )
              );
              continue;
            }
          }

          if (ts.isIdentifier(arg)) {
            if (sensitiveVariableName(arg.text) || /authorization/i.test(arg.text)) {
              const line = callLine;
              const column = callColumn;
              findings.push(
                finding(
                  {
                    ruleId: 'SEC-SENSITIVE-INFO-IN-LOGS',
                    title: 'Sensitive information exposed in logs',
                    category: 'security',
                    severity: 'medium',
                    confidence: confidenceMedium(),
                    description: `This logging call outputs a value from '${arg.text}', which appears to be sensitive (value masked in remediation guidance).`,
                    line,
                    column,
                    remediation:
                      'Avoid logging secrets or credentials. Log only non-sensitive metadata.'
                  },
                  filename
                )
              );
              continue;
            }
          }

          if (ts.isTemplateExpression(arg)) {
            const raw = arg.getText(sourceFile);
            if (logSensitiveArgumentText(raw)) {
              const line = callLine;
              const column = callColumn;
              findings.push(
                finding(
                  {
                    ruleId: 'SEC-SENSITIVE-INFO-IN-LOGS',
                    title: 'Sensitive information exposed in logs',
                    category: 'security',
                    severity: 'medium',
                    confidence: confidenceMedium(),
                    description:
                      'This logging call uses a template string containing sensitive keywords (values masked).',
                    line,
                    column,
                    remediation: 'Avoid logging sensitive values. Sanitize/omit secret data before logging.'
                  },
                  filename
                )
              );
              continue;
            }
          }
        }
      }
    }

    ts.forEachChild(node, visitLogs);
  };

  visitLogs(sourceFile);

  // Extra heuristic on raw code: catches cases where string construction/concatenation isn't represented well in AST.
  const rawLogSecrets =
    /console\.(log|info|warn|error|debug|trace)\s*\([^\)]*(password|secret|token|authorization|bearer|apikey|api[_-]?key)/i;

  if (rawLogSecrets.test(sourceCode)) {
    const idx = sourceCode.search(rawLogSecrets);
    if (idx >= 0) {
      const pos = sourceFile.getLineAndCharacterOfPosition(idx);
      findings.push(
        finding(
          {
            ruleId: 'SEC-SENSITIVE-INFO-IN-LOGS',
            title: 'Sensitive information exposed in logs',
            category: 'security',
            severity: 'low',
            confidence: confidenceLow(),
            description:
              'Heuristic scan detects potentially sensitive keywords in a console logging call (exact value masked).',
            line: pos.line + 1,
            column: pos.character + 1,
            remediation: 'Remove sensitive content from logs.'
          },
          filename
        )
      );
    }
  }

  return findings;
}
