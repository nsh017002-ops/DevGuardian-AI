import ts from 'typescript';

import type { RuleFinding } from './findings';
import { detectAllRules } from './detectors/detectRules';

export type SupportedLanguage = 'typescript' | 'javascript';

export type SyntaxErrorDetail = {
  message: string;
  line: number; // 1-based
  column: number; // 1-based
};

export type FunctionMetrics = {
  name: string;
  loc: number;
  cyclomaticComplexity: number;
  nestingDepth: number;
  decisionPoints: number;
};

export type AnalysisMetrics = {
  totalLines: number;
  blankLines: number;
  commentLines: number;
  numFunctions: number;
  numVariables: number;
  complexity: {
    maxCyclomaticComplexity: number;
    averageCyclomaticComplexity: number;
    decisionPointsTotal: number;
  };
  functionLength: {
    averageFunctionLines: number;
    maxFunctionLines: number;
  };
  nesting: {
    maxNestingDepth: number;
  };
  functions: FunctionMetrics[];
};

export type QualityFinding = {
  id: string;
  title: string;
  severity: 'low' | 'medium' | 'high';
  description: string;
  recommendation: string;
};

export type QualityScore = {
  score: number; // 0..100
  components: {
    readability: number;
    maintainability: number;
    complexity: number;
    safety: number;
  };
  limitations: string[];
  findings: QualityFinding[];
};

export type AnalyzeResponse = {
  status: 'ok';
  language: SupportedLanguage;
  syntaxErrors: SyntaxErrorDetail[];
  metrics?: AnalysisMetrics;
  quality?: QualityScore;
  // Phase 4A: modular static bug + defensive security rule findings.
  ruleFindings?: RuleFinding[];
};

export type AnalyzeInput = {
  sourceCode: string;
  filename: string;
  language: SupportedLanguage;
};

const MAX_SOURCE_CHARS = 200_000;

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function normalizeFileName(fileName: string): string {
  return ts.sys.useCaseSensitiveFileNames ? fileName : fileName.toLowerCase();
}

type InMemoryHostConfig = {
  sourceCode: string;
  fileName: string;
  scriptKind: ts.ScriptKind;
  normalizedTargetFileName: string;
};

function createInMemoryCompilerHost(config: InMemoryHostConfig): ts.CompilerHost {
  const { sourceCode, fileName, scriptKind, normalizedTargetFileName } = config;

  const getSourceFile: ts.CompilerHost['getSourceFile'] = (
    requestedFileName,
    languageVersion
  ) => {
    if (normalizeFileName(requestedFileName) !== normalizedTargetFileName) return undefined;

    return ts.createSourceFile(
      requestedFileName,
      sourceCode,
      ts.ScriptTarget.Latest,
      true,
      scriptKind
    );
  };

  const host: ts.CompilerHost = {
    getSourceFile,

    // Prevent any filesystem writes.
    writeFile: () => undefined,

    // No libs/modules are read because `noLib: true` and our host only serves the in-memory file.
    getDefaultLibFileName: () => 'lib.d.ts',

    // Keep current directory stable without touching the filesystem.
    getCurrentDirectory: () => '',

    getDirectories: () => [],

    fileExists: (requestedFileName: string) =>
      normalizeFileName(requestedFileName) === normalizedTargetFileName,

    readFile: (requestedFileName: string) =>
      normalizeFileName(requestedFileName) === normalizedTargetFileName ? sourceCode : undefined,

    directoryExists: () => false,

    getCanonicalFileName: (requestedFileName: string) => normalizeFileName(requestedFileName),

    getNewLine: () => '\n',

    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames
  };

  return host;
}

function countLines(sourceCode: string) {
  const lines = sourceCode.replace(/\r/g, '').split('\n');
  return {
    totalLines: lines.length,
    lines
  };
}

function countBlankLines(lines: string[]) {
  return lines.reduce((acc, line) => acc + (line.trim().length === 0 ? 1 : 0), 0);
}

function countCommentLines(lines: string[]) {
  // Heuristic comment line counter (does not fully understand strings/regex).
  // Counts each line at most once if it contains // comment or any part of a /* */ block.
  let inBlock = false;
  let count = 0;

  for (const line of lines) {
    let lineCounted = inBlock;
    let i = 0;

    while (i < line.length) {
      const rest = line.slice(i);

      if (!inBlock) {
        if (rest.startsWith('//')) {
          lineCounted = true;
          break;
        }
        if (rest.startsWith('/*')) {
          inBlock = true;
          lineCounted = true;
          i += 2;
          continue;
        }
        i += 1;
      } else {
        const endIdx = rest.indexOf('*/');
        if (endIdx === -1) {
          // Still inside block comment on this line.
          break;
        } else {
          // Block ends somewhere on this line.
          inBlock = false;
          i += endIdx + 2;
          continue;
        }
      }
    }

    if (lineCounted) count += 1;
  }

  return count;
}

function getNodeLineSpan(sourceFile: ts.SourceFile, node: ts.Node) {
  const start = node.getStart(sourceFile, false);
  const end = node.getEnd();
  const startPos = sourceFile.getLineAndCharacterOfPosition(start);
  const endPos = sourceFile.getLineAndCharacterOfPosition(end);

  const startLine = startPos.line; // 0-based
  const endLine = endPos.line; // 0-based

  return {
    startLine: startLine + 1,
    endLine: endLine + 1,
    loc: endLine - startLine + 1
  };
}

function computeDecisionPoints(root: ts.Node) {
  let decisions = 0;

  function visit(node: ts.Node) {
    if (ts.isIfStatement(node)) decisions += 1;
    else if (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) decisions += 1;
    else if (ts.isWhileStatement(node) || ts.isDoStatement(node)) decisions += 1;
    else if (ts.isCatchClause(node)) decisions += 1;
    else if (ts.isConditionalExpression(node)) decisions += 1;
    else if (ts.isSwitchStatement(node)) {
      const clauses = node.caseBlock.clauses;
      decisions += clauses.filter((c) => ts.isCaseClause(c)).length;
    } else if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) decisions += 1;
      if (node.operatorToken.kind === ts.SyntaxKind.BarBarToken) decisions += 1;
    }

    ts.forEachChild(node, visit);
  }

  visit(root);
  return decisions;
}

function computeCyclomaticComplexity(root: ts.Node) {
  const decisions = computeDecisionPoints(root);
  return {
    decisions,
    cyclomaticComplexity: Math.max(1, 1 + decisions)
  };
}

function computeNestingDepth(root: ts.Node) {
  // Heuristic: increment when entering blocks / control bodies.
  let maxDepth = 0;

  function walk(node: ts.Node, depth: number) {
    maxDepth = Math.max(maxDepth, depth);

    const nextDepth = depth + 1;

    if (ts.isBlock(node)) {
      for (const stmt of node.statements) {
        walk(stmt, nextDepth);
      }
      return;
    }

    if (ts.isIfStatement(node)) {
      if (node.thenStatement) walk(node.thenStatement, nextDepth);
      if (node.elseStatement) walk(node.elseStatement, nextDepth);
      return;
    }

    if (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) {
      if (node.statement) walk(node.statement, nextDepth);
      return;
    }

    if (ts.isTryStatement(node)) {
      if (node.tryBlock) walk(node.tryBlock, nextDepth);
      if (node.catchClause?.block) walk(node.catchClause.block, nextDepth);
      if (node.finallyBlock) walk(node.finallyBlock, nextDepth);
      return;
    }

    if (ts.isSwitchStatement(node)) {
      for (const clause of node.caseBlock.clauses) {
        for (const stmt of clause.statements) {
          walk(stmt, nextDepth);
        }
      }
      return;
    }

    // Default: traverse children without changing depth
    ts.forEachChild(node, (child) => walk(child, depth));
  }

  walk(root, 0);
  return maxDepth;
}

function languageAndFilenameToScriptKind(language: SupportedLanguage, filename: string) {
  const lower = filename.toLowerCase();

  if (language === 'typescript') {
    if (lower.endsWith('.tsx')) return ts.ScriptKind.TSX;
    return ts.ScriptKind.TS;
  }

  if (lower.endsWith('.jsx')) return ts.ScriptKind.JSX;
  return ts.ScriptKind.JS;
}

function formatError(diag: ts.Diagnostic, sourceFile: ts.SourceFile): SyntaxErrorDetail | null {
  const start = diag.start;
  if (typeof start !== 'number') return null;

  const { line, character } = sourceFile.getLineAndCharacterOfPosition(start);
  return {
    message: ts.flattenDiagnosticMessageText(diag.messageText, '\n'),
    line: line + 1,
    column: character + 1
  };
}

function collectFunctionLikeMetrics(sourceFile: ts.SourceFile) {
  const functions: FunctionMetrics[] = [];

  // Track parent to try to name arrow/function expressions.
  function visit(node: ts.Node, parent?: ts.Node) {
    const isFunctionLike =
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isConstructorDeclaration(node);

    if (isFunctionLike) {
      const name = (() => {
        if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) {
          return node.name?.getText(sourceFile) ?? 'anonymous';
        }
        if (ts.isArrowFunction(node)) {
          if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
            return parent.name.getText(sourceFile);
          }
          return 'anonymous';
        }
        if (ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node)) {
          // constructor has no name
          return ts.isConstructorDeclaration(node) ? 'constructor' : node.name.getText(sourceFile);
        }
        return 'anonymous';
      })();

      const bodyNode = (() => {
        if (ts.isArrowFunction(node)) {
          return node.body;
        }
        if ('body' in node && node.body) return node.body;
        return null;
      })();

      if (bodyNode) {
        const span = getNodeLineSpan(sourceFile, node);

        const { decisions, cyclomaticComplexity } = computeCyclomaticComplexity(bodyNode);
        const nestingDepth = computeNestingDepth(bodyNode);

        functions.push({
          name,
          loc: span.loc,
          cyclomaticComplexity,
          nestingDepth,
          decisionPoints: decisions
        });
      }
    }

    ts.forEachChild(node, (child) => visit(child, node));
  }

  visit(sourceFile);
  return functions;
}

function collectVariableCount(sourceFile: ts.SourceFile) {
  let variables = 0;
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node)) {
      variables += 1;
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return variables;
}

function collectMaxNesting(sourceFile: ts.SourceFile) {
  return computeNestingDepth(sourceFile);
}

function detectSafetyPatterns(sourceCode: string) {
  const patterns: Array<{ id: string; regex: RegExp; title: string; recommendation: string; severity: 'low' | 'medium' | 'high'; description: string }> = [
    {
      id: 'UNSAFE-EVAL',
      regex: /\beval\s*\(/g,
      title: 'Use of eval()',
      description: 'Static patterns indicate eval() usage, which can undermine code safety.',
      recommendation: 'Avoid eval(); use safer parsing/dispatch strategies.',
      severity: 'high'
    },
    {
      id: 'UNSAFE-NEW-FUNCTION',
      regex: /new\s+Function\s*\(/g,
      title: 'Use of new Function()',
      description: 'Static patterns indicate dynamic function construction, which increases risk.',
      recommendation: 'Replace dynamic execution with safe, explicit logic.',
      severity: 'high'
    }
  ];

  const matches: QualityFinding[] = [];

  for (const p of patterns) {
    const matched = p.regex.test(sourceCode);
    p.regex.lastIndex = 0;
    if (matched) {
      matches.push({
        id: p.id,
        title: p.title,
        severity: p.severity,
        description: p.description,
        recommendation: p.recommendation
      });
    }
  }

  return matches;
}

function scoreQuality(input: {
  syntaxErrors: SyntaxErrorDetail[];
  metrics: AnalysisMetrics;
  sourceCode: string;
  securityFindings: RuleFinding[];
}) {
  const { syntaxErrors, metrics, sourceCode, securityFindings } = input;

  const commentRatio = metrics.totalLines > 0 ? metrics.commentLines / metrics.totalLines : 0;
  const avgComplexity = metrics.complexity.averageCyclomaticComplexity;
  const maxNesting = metrics.nesting.maxNestingDepth;
  const avgFuncLen = metrics.functionLength.averageFunctionLines;

  // Components are heuristic-scaled to 0..100.
  // Documented limitations are returned below.

  let readability = 70 + clamp(commentRatio * 400, 0, 25) - clamp(avgFuncLen / 40, 0, 15) * 2;
  let maintainability = 80 - clamp(avgComplexity * 6, 0, 80) * 0.6 - clamp(maxNesting * 5, 0, 60) * 0.25;
  let complexity = 85 - clamp(avgComplexity * 8, 0, 100);

  // Safety is a heuristic score derived from consolidated *security-category* rule findings.
  // Baseline score:
  // - 95, then severity-based deductions per security finding:
  //   high: -20, medium: -10, low: -5
  // This is not a guarantee of security.
  let safetyDeductions = 0;
  for (const f of securityFindings) {
    if (f.severity === 'high') safetyDeductions += 20;
    else if (f.severity === 'medium') safetyDeductions += 10;
    else safetyDeductions += 5;
  }

  let safety = 95 - safetyDeductions;

  if (syntaxErrors.length > 0) {
    readability *= 0.25;
    maintainability *= 0.25;
    complexity *= 0.25;
    safety *= 0.5;
  }

  readability = clamp(readability, 0, 100);
  maintainability = clamp(maintainability, 0, 100);
  complexity = clamp(complexity, 0, 100);
  safety = clamp(safety, 0, 100);

  const score = Math.round((readability * 0.3 + maintainability * 0.3 + complexity * 0.2 + safety * 0.2) * 1);

  const findings: QualityFinding[] = [];

  if (syntaxErrors.length > 0) {
    findings.push({
      id: 'SYNTAX-ERRORS',
      title: 'Syntax errors detected',
      severity: 'high',
      description: 'TypeScript compiler detected syntax issues. Fix these before relying on any metrics.',
      recommendation: 'Correct the reported syntax errors and retry analysis.'
    });
  } else {
    if (metrics.numFunctions === 0) {
      findings.push({
        id: 'NO-FUNCTIONS',
        title: 'No functions detected',
        severity: 'low',
        description: 'The parsed file did not contain function-like constructs.',
        recommendation: 'If expected, ensure your code is placed in function blocks or exportable functions.'
      });
    }

    if (metrics.commentLines === 0 && metrics.totalLines > 0) {
      findings.push({
        id: 'LOW-COMMENTS',
        title: 'No comment lines detected',
        severity: 'low',
        description: 'The analysis heuristic did not find any comment lines in the provided code.',
        recommendation: 'Add brief comments explaining security-sensitive assumptions and complex logic.'
      });
    }

    if (avgComplexity >= 10) {
      findings.push({
        id: 'HIGH-COMPLEXITY',
        title: 'High cyclomatic complexity (heuristic)',
        severity: 'medium',
        description: `Average cyclomatic complexity is ${avgComplexity.toFixed(1)}. Complex branching can reduce maintainability.`,
        recommendation: 'Refactor complex control flow into smaller functions, and reduce nested conditionals.'
      });
    }

    if (maxNesting >= 5) {
      findings.push({
        id: 'DEEP-NESTING',
        title: 'Deep nesting detected (heuristic)',
        severity: 'medium',
        description: `Maximum nesting depth is ${maxNesting}. Deep nesting can increase error risk.`,
        recommendation: 'Flatten conditional logic where possible and extract helper functions.'
      });
    }

    // Note: security-category safety scoring is already computed from consolidated Phase 4A findings.
    // We intentionally avoid double-counting legacy regex-based checks when computing safety.

    if (metrics.functionLength.averageFunctionLines >= 60) {
      findings.push({
        id: 'LONG-FUNCTIONS',
        title: 'Long functions detected (heuristic)',
        severity: 'low',
        description: `Average function length is ${metrics.functionLength.averageFunctionLines.toFixed(1)} lines.`,
        recommendation: 'Consider extracting smaller functions to improve readability and testability.'
      });
    }
  }

  const limitations: string[] = [
    'Metrics are heuristic estimates based on static AST traversal; they are not semantic analysis.',
    'Cyclomatic complexity and nesting depth are approximations that may differ from compiler or lint tool implementations.',
    'Comment line counting is heuristic and may misclassify comments that appear inside strings or regular expressions.',
    'For JavaScript input, analysis uses TypeScript’s parser in JS mode; results may vary with non-standard syntax.',
    'Safety score is a heuristic derived from consolidated static security rule findings. It is not a full security scanner and is not a guarantee of security.'
  ];

  return {
    score,
    components: { readability: Math.round(readability), maintainability: Math.round(maintainability), complexity: Math.round(complexity), safety: Math.round(safety) },
    limitations,
    findings
  } satisfies QualityScore;
}

function confidenceRank(c: 'low' | 'medium' | 'high') {
  return c === 'high' ? 3 : c === 'medium' ? 2 : 1;
}

function severityRank(s: 'low' | 'medium' | 'high') {
  return s === 'high' ? 3 : s === 'medium' ? 2 : 1;
}

function isMoreInformative(a: RuleFinding, b: RuleFinding) {
  const conf = confidenceRank(a.confidence) - confidenceRank(b.confidence);
  if (conf !== 0) return conf > 0;

  const sev = severityRank(a.severity) - severityRank(b.severity);
  if (sev !== 0) return sev > 0;

  // Prefer longer descriptions/remediation as a proxy for “informativeness”.
  const descLen = a.description.length - b.description.length;
  if (descLen !== 0) return descLen > 0;

  return a.remediation.length >= b.remediation.length;
}

function consolidateRuleFindings(findings: RuleFinding[]) {
  const map = new Map<string, RuleFinding>();

  for (const f of findings) {
    const key = `${f.ruleId}|${f.filename}|${f.line}|${f.column}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, f);
      continue;
    }

    if (isMoreInformative(f, existing)) {
      map.set(key, f);
    }
  }

  return Array.from(map.values());
}

export function analyzeCodeEngine(input: AnalyzeInput): AnalyzeResponse {
  const sourceCode = input.sourceCode;

  if (!input.filename || typeof input.filename !== 'string') {
    throw new Error('Invalid filename');
  }
  if (typeof sourceCode !== 'string') {
    throw new Error('Invalid sourceCode');
  }
  if (sourceCode.length === 0) {
    throw new Error('sourceCode must not be empty');
  }
  if (sourceCode.length > MAX_SOURCE_CHARS) {
    throw new Error(`sourceCode too large (max ${MAX_SOURCE_CHARS} characters)`);
  }

  const scriptKind = languageAndFilenameToScriptKind(input.language, input.filename);

  // Build an in-memory program so we can use Program.getSyntacticDiagnostics(sourceFile)
  // without touching the filesystem or resolving external modules.
  const normalizedTargetFileName = normalizeFileName(input.filename);

  const compilerOptions: ts.CompilerOptions = {
    // Avoid reading libs/modules from disk.
    noLib: true,
    noResolve: true,

    // Keep parsing behavior consistent.
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,

    // Type-checking is not needed; we only request syntactic diagnostics.
    checkJs: false,
    allowJs: input.language === 'javascript',
    strict: false
  };

  const host = createInMemoryCompilerHost({
    sourceCode,
    fileName: input.filename,
    scriptKind,
    normalizedTargetFileName
  });

  const program = ts.createProgram([input.filename], compilerOptions, host);

  const programSourceFile = program.getSourceFile(input.filename);
  if (!programSourceFile) {
    throw new Error('Failed to create in-memory source file for diagnostics');
  }

  const syntacticDiagnostics: readonly ts.Diagnostic[] = program.getSyntacticDiagnostics(programSourceFile);

  const syntaxErrors: SyntaxErrorDetail[] = syntacticDiagnostics
    .map((d: ts.Diagnostic) => formatError(d, programSourceFile))
    .filter((d: SyntaxErrorDetail | null): d is SyntaxErrorDetail => d !== null);

  if (syntaxErrors.length > 0) {
    return {
      status: 'ok',
      language: input.language,
      syntaxErrors
    };
  }

  const { totalLines, lines } = countLines(sourceCode);
  const blankLines = countBlankLines(lines);
  const commentLines = countCommentLines(lines);

  const functions = collectFunctionLikeMetrics(programSourceFile);
  const numFunctions = functions.length;

  const numVariables = collectVariableCount(programSourceFile);

  const decisionPointsTotal = functions.reduce((acc, fn) => acc + fn.decisionPoints, 0);
  const maxCyclomaticComplexity = functions.reduce((acc, fn) => Math.max(acc, fn.cyclomaticComplexity), 1);
  const averageCyclomaticComplexity = functions.length > 0
    ? functions.reduce((acc, fn) => acc + fn.cyclomaticComplexity, 0) / functions.length
    : 1;

  const functionLines = functions.map((f) => f.loc);
  const averageFunctionLines = functionLines.length > 0 ? functionLines.reduce((a, b) => a + b, 0) / functionLines.length : 0;
  const maxFunctionLines = functionLines.length > 0 ? Math.max(...functionLines) : 0;

  const maxNestingDepth = collectMaxNesting(programSourceFile);

  const metrics: AnalysisMetrics = {
    totalLines,
    blankLines,
    commentLines,
    numFunctions,
    numVariables,
    complexity: {
      maxCyclomaticComplexity,
      averageCyclomaticComplexity,
      decisionPointsTotal
    },
    functionLength: {
      averageFunctionLines,
      maxFunctionLines
    },
    nesting: {
      maxNestingDepth
    },
    functions
  };

  // Phase 4A: rule-based findings (best-effort AST-only; no execution).
  const typeChecker = program.getTypeChecker();
  const rawRuleFindings = detectAllRules({
    sourceCode,
    filename: input.filename,
    sourceFile: programSourceFile,
    typeChecker,
    program
  });

  const ruleFindings = consolidateRuleFindings(rawRuleFindings);

  const securityFindings = ruleFindings.filter((f) => f.category === 'security');
  const quality = scoreQuality({
    syntaxErrors: [],
    metrics,
    sourceCode,
    securityFindings
  });

  return {
    status: 'ok',
    language: input.language,
    syntaxErrors: [],
    metrics,
    quality,
    ruleFindings
  };
}
