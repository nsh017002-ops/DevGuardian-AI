import ts from 'typescript';

import type { DetectorParams } from './detectRules';
import type { Confidence, RuleFinding, Severity } from '../findings';
import { getLineAndColumn, getNodeText, isDefinitelyTerminatingStatement } from './astUtils';

function finding(
  input: Omit<RuleFinding, 'filename' | 'line' | 'column'> & { line: number; column: number; filename?: string },
  filename: string
): RuleFinding {
  return {
    ruleId: input.ruleId,
    title: input.title,
    category: input.category,
    severity: input.severity,
    confidence: input.confidence,
    description: input.description,
    filename: input.filename ?? filename,
    line: input.line,
    column: input.column,
    remediation: input.remediation
  };
}

function nodeLoc(sourceFile: ts.SourceFile, node: ts.Node) {
  const { line, column } = getLineAndColumn(sourceFile, node);
  return { line, column };
}

function severityForUnused(kind: 'let' | 'const' | 'var') {
  if (kind === 'var') return 'low' as const;
  return 'medium' as const;
}

function confidenceHighOrMedium(kind: 'let' | 'const' | 'var') {
  if (kind === 'var') return 'low' as const;
  return 'medium' as const;
}

export function detectBugRules(params: DetectorParams): RuleFinding[] {
  const { filename, sourceFile, typeChecker } = params;
  const findings: RuleFinding[] = [];

  // 1) Unreachable code
  const visitUnreachable = (node: ts.Node) => {
    if (ts.isBlock(node) || ts.isSourceFile(node)) {
      const stmts = (node as ts.Block | ts.SourceFile).statements;
      let seenTerminator = false;
      for (const stmt of stmts) {
        if (seenTerminator) {
          const { line, column } = nodeLoc(sourceFile, stmt);
          findings.push(
            finding(
              {
                ruleId: 'BUG-UNREACHABLE-CODE',
                title: 'Unreachable code detected',
                category: 'bug',
                severity: 'medium',
                confidence: 'medium',
                description:
                  'A statement appears after a definitely-terminating control-flow statement (e.g., return/throw/break/continue), so it is likely unreachable.',
                line,
                column,
                remediation: 'Remove the unreachable statements or restructure the control flow.'
              },
              filename
            )
          );
        }
        if (isDefinitelyTerminatingStatement(stmt)) {
          seenTerminator = true;
        }
      }
    }

    if (ts.isCaseClause(node)) {
      const stmts = node.statements;
      let seenTerminator = false;
      for (const stmt of stmts) {
        if (seenTerminator) {
          const { line, column } = nodeLoc(sourceFile, stmt);
          findings.push(
            finding(
              {
                ruleId: 'BUG-UNREACHABLE-CODE',
                title: 'Unreachable code detected',
                category: 'bug',
                severity: 'medium',
                confidence: 'medium',
                description:
                  'A statement appears after a definitely-terminating control-flow statement inside a switch case, so it is likely unreachable.',
                line,
                column,
                remediation: 'Remove the unreachable statements or restructure the control flow.'
              },
              filename
            )
          );
        }
        if (isDefinitelyTerminatingStatement(stmt)) {
          seenTerminator = true;
        }
      }
    }

    ts.forEachChild(node, visitUnreachable);
  };

  visitUnreachable(sourceFile);

  // 2) Empty catch blocks
  const visitEmptyCatch = (node: ts.Node) => {
    if (ts.isCatchClause(node)) {
      const block = node.block;
      if (block && block.statements.length === 0) {
        const { line, column } = nodeLoc(sourceFile, node);
        findings.push(
          finding(
            {
              ruleId: 'BUG-EMPTY-CATCH',
              title: 'Empty catch block',
              category: 'bug',
              severity: 'medium',
              confidence: 'high',
              description:
                'This catch block swallows errors without handling them. That can hide failures and complicate debugging.',
              line,
              column,
              remediation:
                'Handle the error (e.g., log safely, retry, or rethrow) or remove the try/catch if it is unnecessary.'
            },
            filename
          )
        );
      }
    }

    ts.forEachChild(node, visitEmptyCatch);
  };

  visitEmptyCatch(sourceFile);

  // 3) Duplicate switch cases
  const visitDuplicateSwitchCases = (node: ts.Node) => {
    if (ts.isSwitchStatement(node)) {
      const seen = new Map<string, ts.CaseClause>();
      for (const clause of node.caseBlock.clauses) {
        if (ts.isCaseClause(clause) && clause.expression) {
          const key = getNodeText(sourceFile, clause.expression);
          if (seen.has(key)) {
            const { line, column } = nodeLoc(sourceFile, clause.expression);
            findings.push(
              finding(
                {
                  ruleId: 'BUG-DUPLICATE-SWITCH-CASE',
                  title: 'Duplicate switch case detected',
                  category: 'bug',
                  severity: 'high',
                  confidence: 'high',
                  description:
                    `The switch has multiple case labels with the same expression (${key}). One of them is likely redundant/unreachable.`,
                  line,
                  column,
                  remediation: 'Remove the duplicate case label(s) or change one of them to a distinct value.'
                },
                filename
              )
            );
          } else {
            seen.set(key, clause);
          }
        }
      }
    }
    ts.forEachChild(node, visitDuplicateSwitchCases);
  };

  visitDuplicateSwitchCases(sourceFile);

  // 4) Suspicious assignments inside conditions
  const visitSuspiciousAssignments = (node: ts.Node) => {
    const checkConditionExpr = (expr: ts.Expression | undefined) => {
      if (!expr) return;
      if (ts.isBinaryExpression(expr)) {
        if (expr.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
          const { line, column } = nodeLoc(sourceFile, expr.operatorToken);
          findings.push(
            finding(
              {
                ruleId: 'BUG-SUSPICIOUS-ASSIGNMENT-IN-CONDITION',
                title: 'Suspicious assignment inside a condition',
                category: 'bug',
                severity: 'high',
                confidence: 'high',
                description:
                  'An assignment (`=`) is used inside a conditional expression. This is often a typo intended to be a comparison.',
                line,
                column,
                remediation:
                  'Use a comparison operator (e.g., === / !==) or restructure the code so assignments are explicit before the condition.'
              },
              filename
            )
          );
        }
      }
    };

    if (ts.isIfStatement(node)) checkConditionExpr(node.expression);
    if (ts.isWhileStatement(node)) checkConditionExpr(node.expression);
    if (ts.isDoStatement(node)) checkConditionExpr(node.expression);
    if (ts.isForStatement(node)) checkConditionExpr(node.condition);

    ts.forEachChild(node, visitSuspiciousAssignments);
  };

  visitSuspiciousAssignments(sourceFile);

  // 5) Unintended switch fallthrough
  const visitSwitchFallthrough = (node: ts.Node): void => {
    if (!ts.isSwitchStatement(node)) return ts.forEachChild(node, visitSwitchFallthrough);

    const clauses = node.caseBlock.clauses;
    for (let i = 0; i < clauses.length; i++) {
      const clause = clauses[i];
      const next = clauses[i + 1];
      if (!next) continue;
      if (!ts.isCaseClause(clause)) continue;

      const last = clause.statements.length > 0 ? clause.statements[clause.statements.length - 1] : undefined;
      if (!last) {
        const { line, column } = nodeLoc(sourceFile, clause);
        findings.push(
          finding(
            {
              ruleId: 'BUG-SWITCH-FALLTHROUGH',
              title: 'Potential unintended switch fallthrough',
              category: 'bug',
              severity: 'medium',
              confidence: 'medium',
              description:
                'This switch case has no statements, so execution may fall through to the next case.',
              line,
              column,
              remediation: 'Add a `break`/`return`/`throw` (or explicitly document intended fallthrough).' 
            },
            filename
          )
        );
        continue;
      }

      const isTerminating =
        ts.isBreakStatement(last) ||
        ts.isReturnStatement(last) ||
        ts.isThrowStatement(last) ||
        ts.isContinueStatement(last);

      if (!isTerminating) {
        // Heuristic: ignore if a fallthrough marker exists between clauses.
        const between = params.sourceCode.slice(last.getEnd(), next.getStart());
        const hasMarker = /fall\s*through|falls\s*through/i.test(between);
        if (!hasMarker) {
          const { line, column } = nodeLoc(sourceFile, last);
          findings.push(
            finding(
              {
                ruleId: 'BUG-SWITCH-FALLTHROUGH',
                title: 'Potential unintended switch fallthrough',
                category: 'bug',
                severity: 'medium',
                confidence: 'medium',
                description:
                  'This switch case does not end with `break`/`return`/`throw`, so it may fall through unintentionally into the next case.',
                line,
                column,
                remediation: 'Add a `break`/`return`/`throw`, or explicitly document intended fallthrough.'
              },
              filename
            )
          );
        }
      }
    }

    ts.forEachChild(node, visitSwitchFallthrough);
  };

  visitSwitchFallthrough(sourceFile);

  // 6) Suspicious equality comparisons (== / !=)
  const visitSuspiciousEquality = (node: ts.Node) => {
    if (ts.isBinaryExpression(node)) {
      const kind = node.operatorToken.kind;
      const isLooseEquality = kind === ts.SyntaxKind.EqualsEqualsToken || kind === ts.SyntaxKind.ExclamationEqualsToken;
      if (isLooseEquality) {
        const { line, column } = nodeLoc(sourceFile, node.operatorToken);
        findings.push(
          finding(
            {
              ruleId: 'BUG-SUSPICIOUS-EQUALITY-COMPARISON',
              title: 'Suspicious equality comparison (== / !=)',
              category: 'bug',
              severity: 'medium',
              confidence: 'medium',
              description:
                'Loose equality (`==` / `!=`) can trigger unexpected type coercion and logic errors. Prefer strict comparisons.',
              line,
              column,
              remediation: 'Use `===` and `!==` unless you have a deliberate need for type coercion.'
            },
            filename
          )
        );
      }
    }
    ts.forEachChild(node, visitSuspiciousEquality);
  };

  visitSuspiciousEquality(sourceFile);

  // 7) Duplicate declarations (parameters + same-block variables)
  const visitDuplicateDeclarations = (node: ts.Node) => {
    // Duplicate function parameters
    const isFunctionLike =
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isConstructorDeclaration(node);

    if (isFunctionLike) {
      const params = node.parameters;
      const seen = new Map<string, ts.Identifier>();
      for (const p of params) {
        if (ts.isIdentifier(p.name)) {
          const key = p.name.text;
          if (seen.has(key)) {
            const { line, column } = nodeLoc(sourceFile, p.name);
            findings.push(
              finding(
                {
                  ruleId: 'BUG-DUPLICATE-DECLARATION',
                  title: 'Duplicate parameter name',
                  category: 'bug',
                  severity: 'high',
                  confidence: 'high',
                  description: `This function has multiple parameters named '${key}'.`,
                  line,
                  column,
                  remediation: 'Rename one of the parameters so each has a unique name.'
                },
                filename
              )
            );
          } else {
            seen.set(key, p.name);
          }
        }
      }
    }

    // Duplicate variable/function/class declarations within the same block/sourcefile
    const isScopeContainer = ts.isSourceFile(node) || ts.isBlock(node);
    if (isScopeContainer) {
      const stmts = (node as ts.SourceFile | ts.Block).statements;
      const seen = new Map<string, { node: ts.Node; declKind: 'let' | 'const' | 'var' }>();

      const extractDeclKind = (vs: ts.VariableStatement) => {
        const flags = vs.declarationList.flags;
        if (flags & ts.NodeFlags.Const) return 'const' as const;
        if (flags & ts.NodeFlags.Let) return 'let' as const;
        return 'var' as const;
      };

      for (const stmt of stmts) {
        if (ts.isVariableStatement(stmt)) {
          for (const decl of stmt.declarationList.declarations) {
            if (ts.isIdentifier(decl.name)) {
              const key = decl.name.text;
              const declKind = extractDeclKind(stmt);
              if (seen.has(key)) {
                const prior = seen.get(key)!;
                const severity: Severity = declKind === 'var' && prior.declKind === 'var' ? 'low' : 'medium';
                const confidence: Confidence = declKind === 'var' && prior.declKind === 'var' ? 'low' : 'high';

                const { line, column } = nodeLoc(sourceFile, decl.name);
                findings.push(
                  finding(
                    {
                      ruleId: 'BUG-DUPLICATE-DECLARATION',
                      title: 'Duplicate declaration in the same scope',
                      category: 'bug',
                      severity,
                      confidence,
                      description: `The identifier '${key}' is declared more than once in the same scope.`,
                      line,
                      column,
                      remediation: 'Rename one of the declarations or merge the declarations to avoid redeclaration.'
                    },
                    filename
                  )
                );
              } else {
                seen.set(key, { node: decl.name, declKind });
              }
            }
          }
        } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
          const key = stmt.name.text;
          if (seen.has(key)) {
            const prior = seen.get(key)!;
            const severity: Severity = 'medium';
            const confidence: Confidence = prior.declKind === 'var' ? 'low' : 'high';
            const { line, column } = nodeLoc(sourceFile, stmt.name);
            findings.push(
              finding(
                {
                  ruleId: 'BUG-DUPLICATE-DECLARATION',
                  title: 'Duplicate declaration in the same scope',
                  category: 'bug',
                  severity,
                  confidence,
                  description: `The identifier '${key}' is declared more than once in the same scope.`,
                  line,
                  column,
                  remediation: 'Rename one of the declarations or restructure the code to avoid redeclaration.'
                },
                filename
              )
            );
          } else {
            // Treat function/class declarations as non-var.
            seen.set(key, { node: stmt.name, declKind: 'let' });
          }
        } else if (ts.isClassDeclaration(stmt) && stmt.name) {
          const key = stmt.name.text;
          if (seen.has(key)) {
            const { line, column } = nodeLoc(sourceFile, stmt.name);
            findings.push(
              finding(
                {
                  ruleId: 'BUG-DUPLICATE-DECLARATION',
                  title: 'Duplicate declaration in the same scope',
                  category: 'bug',
                  severity: 'medium',
                  confidence: 'high',
                  description: `The identifier '${key}' is declared more than once in the same scope.`,
                  line,
                  column,
                  remediation: 'Rename one of the declarations or restructure the code to avoid redeclaration.'
                },
                filename
              )
            );
          } else {
            seen.set(key, { node: stmt.name, declKind: 'let' });
          }
        }
      }
    }

    ts.forEachChild(node, visitDuplicateDeclarations);
  };

  visitDuplicateDeclarations(sourceFile);

  // 8) Unused variables (best-effort, type-aware name matching)
  const unusedCandidates: Array<{ nameNode: ts.Identifier; symbol: ts.Symbol; kind: 'let' | 'const' | 'var' }> = [];

  const collectCandidates = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      // Determine let/const/var from the nearest VariableDeclarationList.
      const list = node.parent;
      let declKind: 'let' | 'const' | 'var' = 'var';
      if (ts.isVariableDeclarationList(list)) {
        if (list.flags & ts.NodeFlags.Const) declKind = 'const';
        else if (list.flags & ts.NodeFlags.Let) declKind = 'let';
        else declKind = 'var';
      }

      const sym = typeChecker.getSymbolAtLocation(node.name);
      if (sym) unusedCandidates.push({ nameNode: node.name, symbol: sym, kind: declKind });
    }

    ts.forEachChild(node, collectCandidates);
  };

  // Collect parameter candidates as well
  const collectParameterCandidates = (node: ts.Node) => {
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isConstructorDeclaration(node)
    ) {
      for (const p of node.parameters) {
        if (ts.isIdentifier(p.name)) {
          const sym = typeChecker.getSymbolAtLocation(p.name);
          if (sym) unusedCandidates.push({ nameNode: p.name, symbol: sym, kind: 'let' });
        }
      }
    }
    ts.forEachChild(node, collectParameterCandidates);
  };

  collectCandidates(sourceFile);
  collectParameterCandidates(sourceFile);

  const usedSymbolBySymbol = new Map<ts.Symbol, boolean>();

  const checkIdentifierUsage = (id: ts.Identifier) => {
    const sym = typeChecker.getSymbolAtLocation(id);
    if (!sym) return;

    const existing = usedSymbolBySymbol.get(sym);
    if (existing) return;

    // We'll mark used later based on candidate symbol identity.
    // (kept as a map for potential optimization)
    usedSymbolBySymbol.set(sym, true);
  };

  // Traverse identifiers and mark symbols that appear anywhere besides declarations.
  const declarationNodes = new Set<ts.Node>();
  for (const c of unusedCandidates) declarationNodes.add(c.nameNode);

  const traverseForIdentifierUsage = (node: ts.Node) => {
    if (ts.isIdentifier(node)) {
      if (!declarationNodes.has(node)) checkIdentifierUsage(node);
    }
    ts.forEachChild(node, traverseForIdentifierUsage);
  };

  traverseForIdentifierUsage(sourceFile);

  for (const c of unusedCandidates) {
    const used = usedSymbolBySymbol.get(c.symbol) === true;
    if (!used) {
      const { line, column } = nodeLoc(sourceFile, c.nameNode);
      findings.push(
        finding(
          {
            ruleId: 'BUG-UNUSED-VARIABLE',
            title: 'Unused variable detected',
            category: 'bug',
            severity: severityForUnused(c.kind),
            confidence: confidenceHighOrMedium(c.kind),
            description:
              'This variable appears to be declared but never used (best-effort static detection).',
            line,
            column,
            remediation: 'Remove the unused declaration or use the variable to improve code clarity.'
          },
          filename
        )
      );
    }
  }

  return findings;
}
