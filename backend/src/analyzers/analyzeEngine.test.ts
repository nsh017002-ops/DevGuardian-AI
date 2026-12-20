import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCodeEngine } from './analyzeEngine';
import { createApp } from '../app';
import { OllamaService, getOllamaConfigFromEnv } from '../ollama/ollamaService';
import http from 'node:http';

test('analyzeCodeEngine reports syntax errors with correct 1-based line/column', () => {
  const source = 'const x = @;\nfunction f() { return x; }';
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  assert.equal(result.syntaxErrors.length > 0, true);

  const first = result.syntaxErrors[0];
  // In `const x = @;`, the '@' is reported at column 12 (1-based), line 1 by TypeScript.
  assert.equal(first.line, 1);
  assert.equal(first.column, 12);
});

test('analyzeCodeEngine extracts basic metrics for simple code', () => {
  const source = `// top comment\n\nfunction add(a: number, b: number) {\n  const sum = a + b;\n  return sum;\n}\n`;

  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  assert.equal(result.syntaxErrors.length, 0);
  assert.ok(result.metrics);
  assert.ok(result.quality);

  assert.ok(result.metrics!.totalLines >= 6);
  assert.equal(result.metrics!.blankLines >= 1, true);
  assert.equal(result.metrics!.numFunctions >= 1, true);
  assert.equal(result.metrics!.numVariables >= 1, true);

  assert.ok(result.quality!.score >= 0 && result.quality!.score <= 100);
});

test('analyzeCodeEngine supports JavaScript parsing', () => {
  const source = `// js input\nconst x = 1;\nfunction f() { return x; }`;

  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.js',
    language: 'javascript'
  });

  assert.equal(result.syntaxErrors.length, 0);
  assert.ok(result.metrics);
  assert.ok(Array.isArray(result.metrics!.functions));
});

async function postAnalyze(payload: Record<string, unknown>) {
  const app = createApp();
  const server = http.createServer(app);

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const port = address.port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data: unknown = await res.json().catch(() => null);
    return { status: res.status, data };
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

async function getAiStatus() {
  const app = createApp();
  const server = http.createServer(app);

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const port = address.port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/ai/status`);
    const data: unknown = await res.json().catch(() => null);
    return { status: res.status, data };
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

test('analyzeCodeEngine reports syntax errors with accurate line+column (second line)', () => {
  const source = `function f() {\n  const x = @;\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  assert.equal(result.syntaxErrors.length > 0, true);
  const first = result.syntaxErrors[0];
  // Line 2: "  const x = @;" → '@' is reported at column 14 (1-based) by TypeScript.
  assert.equal(first.line, 2);
  assert.equal(first.column, 14);
});

test('analyzeCodeEngine counts functions and variables', () => {
  const source = `const a = 1;\n\nfunction f(x: number) {\n  const b = x + a;\n  return b;\n}\n\nfunction g() {\n  let c = 2;\n  return c;\n}`;

  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  assert.equal(result.syntaxErrors.length, 0);
  assert.ok(result.metrics);

  assert.equal(result.metrics!.numFunctions, 2);
  // const a, const b, let c
  assert.equal(result.metrics!.numVariables, 3);
});

test('analyzeCodeEngine counts comment lines (heuristic)', () => {
  const source = `// line comment\n/* block comment */\n\nconst a = 1;\n\nfunction f(x: number) {\n  // inside comment\n  return x;\n}`;

  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  assert.equal(result.syntaxErrors.length, 0);
  assert.ok(result.metrics);
  assert.equal(result.metrics!.commentLines, 3);
});

test('analyzeCodeEngine computes cyclomatic complexity heuristic', () => {
  const source = `function f(a: boolean, a2: boolean) {\n  if (a && a2) {\n    return 1;\n  }\n\n  for (let i = 0; i < 1; i++) {\n    if (i === 0) {\n      return 2;\n    }\n  }\n\n  return 0;\n}`;

  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  assert.equal(result.syntaxErrors.length, 0);
  assert.ok(result.metrics);
  assert.equal(result.metrics!.numFunctions, 1);

  const fn = result.metrics!.functions[0];
  // decisions: if(1) + &&(1) + for(1) + if(1) = 4 → cyclomatic = 1 + 4 = 5
  assert.equal(fn.cyclomaticComplexity, 5);
});

test('analyzeCodeEngine rejects empty input', () => {
  assert.throws(() =>
    analyzeCodeEngine({
      sourceCode: '',
      filename: 'empty.ts',
      language: 'typescript'
    })
  );
});

test('POST /api/analyze rejects unsupported languages', async () => {
  const res = await postAnalyze({
    sourceCode: 'const x = 1;',
    filename: 'a.py',
    language: 'python'
  });

  assert.equal(res.status, 400);
  assert.ok(
    res.data &&
      typeof res.data === 'object' &&
      ('error' in res.data || 'message' in res.data)
  );
});

test('POST /api/analyze rejects input that is too large', async () => {
  const tooLarge = 'a'.repeat(200_001);
  const res = await postAnalyze({
    sourceCode: tooLarge,
    filename: 'big.ts',
    language: 'typescript'
  });

  assert.equal(res.status, 413);
});

function findAllFindings(findings: unknown, ruleId: string): any[] {
  if (!Array.isArray(findings)) return [];
  return findings.filter((f) => f && typeof f === 'object' && (f as any).ruleId === ruleId);
}

test('BUG-UNREACHABLE-CODE reports correct location', () => {
  const source = `function f() {\n  return 1;\n  console.log("x");\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-UNREACHABLE-CODE');
  assert.ok(findings.length > 0);
  const f = findings[0];
  assert.equal(f.line, 3);
  assert.equal(f.column, 3);
});

test('BUG-UNREACHABLE-CODE does not false-positive across conditional return', () => {
  const source = `function f() {\n  if (true) { return 1; }\n  console.log("ok");\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-UNREACHABLE-CODE');
  assert.equal(findings.length, 0);
});

test('BUG-EMPTY-CATCH reports when catch block is empty', () => {
  const source = `try { foo(); }\ncatch (e) { }\nconsole.log('x');`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-EMPTY-CATCH');
  assert.ok(findings.length > 0);
  const f = findings[0];
  assert.equal(f.line, 2);
  assert.equal(f.column, 1);
});

test('BUG-EMPTY-CATCH does not false-positive when catch block has statements', () => {
  const source = `try { foo(); }\ncatch (e) { console.log(e); }`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-EMPTY-CATCH');
  assert.equal(findings.length, 0);
});

test('BUG-DUPLICATE-SWITCH-CASE reports correct location for second case', () => {
  const source = `switch (x) {\n  case 1:\n    a();\n    break;\n  case 1:\n    b();\n    break;\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-DUPLICATE-SWITCH-CASE');
  assert.ok(findings.length > 0);
  const f = findings[0];
  assert.equal(f.line, 5);
  assert.equal(f.column, 8);
});

test('BUG-DUPLICATE-SWITCH-CASE does not false-positive for distinct cases', () => {
  const source = `switch (x) {\n  case 1:\n    a();\n    break;\n  case 2:\n    b();\n    break;\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-DUPLICATE-SWITCH-CASE');
  assert.equal(findings.length, 0);
});

test('BUG-SUSPICIOUS-ASSIGNMENT-IN-CONDITION reports operator location', () => {
  const source = `if (x = 1) {\n  foo();\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-SUSPICIOUS-ASSIGNMENT-IN-CONDITION');
  assert.ok(findings.length > 0);
  const f = findings[0];
  assert.equal(f.line, 1);
  assert.equal(f.column, 7);
});

test('BUG-SUSPICIOUS-ASSIGNMENT-IN-CONDITION does not false-positive for strict equality', () => {
  const source = `if (x === 1) {\n  foo();\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-SUSPICIOUS-ASSIGNMENT-IN-CONDITION');
  assert.equal(findings.length, 0);
});

test('BUG-SWITCH-FALLTHROUGH reports location of last statement in non-terminating case', () => {
  const source = `switch (x) {\n  case 1:\n    foo();\n  case 2:\n    bar();\n    break;\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-SWITCH-FALLTHROUGH');
  assert.ok(findings.length > 0);
  const f = findings[0];
  assert.equal(f.line, 3);
  assert.equal(f.column, 5);
});

test('BUG-SWITCH-FALLTHROUGH does not false-positive when case ends with break', () => {
  const source = `switch (x) {\n  case 1:\n    foo();\n    break;\n  case 2:\n    bar();\n    break;\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-SWITCH-FALLTHROUGH');
  assert.equal(findings.length, 0);
});

test('BUG-SUSPICIOUS-EQUALITY-COMPARISON reports operator location for ==', () => {
  const source = `if (x == y) {\n  foo();\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-SUSPICIOUS-EQUALITY-COMPARISON');
  assert.ok(findings.length > 0);
  const f = findings[0];
  assert.equal(f.line, 1);
  assert.equal(f.column, 7);
});

test('BUG-SUSPICIOUS-EQUALITY-COMPARISON does not false-positive for strict equality', () => {
  const source = `if (x === y) {\n  foo();\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-SUSPICIOUS-EQUALITY-COMPARISON');
  assert.equal(findings.length, 0);
});

test('BUG-DUPLICATE-DECLARATION reports duplicate parameter name location', () => {
  const source = `function f(\n  a: number,\n  a: string\n) {\n  return 1;\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-DUPLICATE-DECLARATION');
  assert.ok(findings.length > 0);
  const f = findings[0];
  assert.equal(f.line, 3);
  assert.equal(f.column, 3);
});

test('BUG-UNUSED-VARIABLE reports unused const identifier', () => {
  const source = `function f() {\n  const x = 1;\n  return 2;\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-UNUSED-VARIABLE');
  assert.ok(findings.length > 0);
  const f = findings[0];
  assert.equal(f.line, 2);
  assert.equal(f.column, 9);
});

test('BUG-UNUSED-VARIABLE does not false-positive when variable is used', () => {
  const source = `function f() {\n  const x = 1;\n  return x;\n}`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'BUG-UNUSED-VARIABLE');
  assert.equal(findings.length, 0);
});

test('SEC-HARDCODED-CREDENTIALS masks secret values and reports initializer location', () => {
  const secret = 'superSecret12345';
  const source = `const password = "${secret}";`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'SEC-HARDCODED-CREDENTIALS');
  assert.ok(findings.length > 0);
  const f = findings[0];
  assert.equal(f.line, 1);
  // const password = "..."; → string literal starts after: "const password = " (18 chars)
  assert.equal(f.column, 18);
  assert.ok(!f.description.includes(secret));
});

test('SEC-HARDCODED-CREDENTIALS does not false-positive for secrets from env', () => {
  const source = `const password = process.env.PASSWORD;`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'SEC-HARDCODED-CREDENTIALS');
  assert.equal(findings.length, 0);
});

test('SEC-UNSAFE-DYNAMIC-CODE detects eval()', () => {
  const source = `eval("2+2");`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'SEC-UNSAFE-DYNAMIC-CODE');
  assert.ok(findings.length > 0);
  const f = findings[0];
  assert.equal(f.line, 1);
  assert.equal(f.column, 1);
});

test('SEC-UNSAFE-DYNAMIC-CODE does not false-positive for safe usage', () => {
  const source = `setTimeout(() => { /* safe */ }, 10);\nJSON.parse("{\\\"a\\\":1}");`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'SEC-UNSAFE-DYNAMIC-CODE');
  assert.equal(findings.length, 0);
});

test('SEC-INSECURE-CRYPTO-ALGORITHM detects md5 in createHash()', () => {
  const source = `crypto.createHash(\n"md5");`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'SEC-INSECURE-CRYPTO-ALGORITHM');
  assert.ok(findings.length > 0);
  const f = findings[0];
  assert.equal(f.line, 2);
  assert.equal(f.column, 1);
  assert.ok(!f.description.includes('md5'));
});

test('SEC-INSECURE-CRYPTO-ALGORITHM does not false-positive for sha256', () => {
  const source = `crypto.createHash(\n"sha256");`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'SEC-INSECURE-CRYPTO-ALGORITHM');
  assert.equal(findings.length, 0);
});

test('SEC-UNSAFE-HTML-INSERTION detects innerHTML assignment', () => {
  const source = `const el = {} as any;\nel.innerHTML = "<b>t</b>";`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'SEC-UNSAFE-HTML-INSERTION');
  assert.ok(findings.length > 0);
  const f = findings[0];
  assert.equal(f.line, 2);
  assert.equal(f.column, 4);
});

test('SEC-UNSAFE-HTML-INSERTION does not false-positive for textContent', () => {
  const source = `const el = {} as any;\nel.textContent = "<b>t</b>";`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'SEC-UNSAFE-HTML-INSERTION');
  assert.equal(findings.length, 0);
});

test('SEC-SENSITIVE-INFO-IN-LOGS masks secret values', () => {
  const secret = 'superSecret12345';
  const source = `console.log("password=${secret}");`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'SEC-SENSITIVE-INFO-IN-LOGS');
  assert.ok(findings.length > 0);

  for (const f of findings) {
    assert.ok(!f.description.includes(secret));
  }
});

test('SEC-SENSITIVE-INFO-IN-LOGS does not false-positive for benign logs', () => {
  const source = `console.log("hello world");`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'SEC-SENSITIVE-INFO-IN-LOGS');
  assert.equal(findings.length, 0);
});

test('SEC-SENSITIVE-INFO-IN-LOGS consolidates duplicates for the same console statement', () => {
  const secret = 'superSecret12345';
  const source = `console.log("password=${secret}");`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'SEC-SENSITIVE-INFO-IN-LOGS');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].confidence, 'high');
  assert.ok(!findings[0].description.includes(secret));
});

test('SEC-SENSITIVE-INFO-IN-LOGS preserves distinct findings for different logging statements', () => {
  const source = `console.log("password=abc");\nconsole.warn("secret=def");`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'SEC-SENSITIVE-INFO-IN-LOGS');
  assert.equal(findings.length, 2);

  const lines = new Set(findings.map((f) => f.line));
  assert.equal(lines.size, 2);
});


test('SEC-UNSAFE-DYNAMIC-CODE affects safety score (high deduction)', () => {
  const source = `eval("2+2");`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  assert.ok(result.quality);
  assert.equal(result.quality!.components.safety, 75); // 95 - 20
});

test('SEC-INSECURE-CRYPTO-ALGORITHM affects safety score (medium deduction)', () => {
  const source = `crypto.createHash("aes-ecb");`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  assert.ok(result.quality);
  assert.equal(result.quality!.components.safety, 85); // 95 - 10
});

test('SEC-SENSITIVE-INFO-IN-LOGS affects safety score (low deduction)', () => {
  // Uses a call-expression argument so the medium-confidence/string-literal path does not trigger.
  const source = `function getPassword(){ return "x"; }\nconsole.log(getPassword());`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  assert.ok(result.quality);
  assert.equal(result.quality!.components.safety, 90); // 95 - 5
});

test('Clean code keeps baseline safety score (95)', () => {
  const source = `function f(){ return 1; }`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  assert.ok(result.quality);
  assert.equal(result.quality!.components.safety, 95);
});

test('Safety score does not duplicate deductions for consolidated SEC-SENSITIVE-INFO-IN-LOGS', () => {
  const source = `console.log("password=abc");`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  const findings = findAllFindings(result.ruleFindings, 'SEC-SENSITIVE-INFO-IN-LOGS');
  assert.equal(findings.length, 1);
  assert.equal(result.quality!.components.safety, 85); // consolidated single medium finding: 95 - 10
});

test('Safety score clamps to 0 when many high-severity security findings exist', () => {
  const source = `eval("2+2");\nnew Function("return 1");\ncrypto.createHash("md5");\nconst el:any = {};\nel.innerHTML = "<b>t</b>";\nsetTimeout("alert(1)", 10);`;
  const result = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.ts',
    language: 'typescript'
  });

  assert.ok(result.quality);
  assert.equal(result.quality!.components.safety, 0); // 95 - 5*20 => clamped
});

test('POST /api/analyze includes ruleFindings on success', async () => {
  const res = await postAnalyze({
    sourceCode: `function f() {\n  return 1;\n  console.log("x");\n}`,
    filename: 'sample.ts',
    language: 'typescript'
  });

  assert.equal(res.status, 200);
  const data = res.data as any;
  assert.ok(data.ruleFindings);
  assert.ok(findAllFindings(data.ruleFindings, 'BUG-UNREACHABLE-CODE').length > 0);
});

  // -------- Phase 5A: Local Ollama status/generation (mocked) --------

  test('GET /api/ai/status reports available + modelAvailable when /api/tags includes configured model (mocked)', async () => {
    const originalFetch = globalThis.fetch;

    const oldEnv = {
      OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
      OLLAMA_MODEL: process.env.OLLAMA_MODEL,
      OLLAMA_REQUEST_TIMEOUT_MS: process.env.OLLAMA_REQUEST_TIMEOUT_MS
    };

    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
    process.env.OLLAMA_MODEL = 'qwen2.5-coder:1.5b';
    process.env.OLLAMA_REQUEST_TIMEOUT_MS = '5000';

    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;

      if (url.includes(':11434/api/tags')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({ models: [{ name: 'qwen2.5-coder:1.5b' }] })
        } as any;
      }

      return originalFetch(input as any, init);
    }) as any;

    try {
      const res = await getAiStatus();
      assert.equal(res.status, 200);
      assert.equal((res.data as any).ollamaAvailability, true);
      assert.equal((res.data as any).modelAvailable, true);
      assert.equal((res.data as any).configuredModel, 'qwen2.5-coder:1.5b');
    } finally {
      globalThis.fetch = originalFetch;
      process.env.OLLAMA_BASE_URL = oldEnv.OLLAMA_BASE_URL;
      process.env.OLLAMA_MODEL = oldEnv.OLLAMA_MODEL;
      process.env.OLLAMA_REQUEST_TIMEOUT_MS = oldEnv.OLLAMA_REQUEST_TIMEOUT_MS;
    }
  });

  test('Ollama generateText throws on empty response and detects truncation (mocked)', async () => {
    const originalFetch = globalThis.fetch;

    const oldEnv = {
      OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
      OLLAMA_MODEL: process.env.OLLAMA_MODEL,
      OLLAMA_REQUEST_TIMEOUT_MS: process.env.OLLAMA_REQUEST_TIMEOUT_MS
    };

    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
    process.env.OLLAMA_MODEL = 'qwen2.5-coder:1.5b';
    process.env.OLLAMA_REQUEST_TIMEOUT_MS = '5000';

    globalThis.fetch = (async (input: any) => {
      const url = typeof input === 'string' ? input : input.url;

      if (url.includes(':11434/api/generate')) {
        // Two sequential calls: first returns empty, second returns truncated.
        const callCountKey = '__callCount';
        (globalThis as any)[callCountKey] = ((globalThis as any)[callCountKey] ?? 0) + 1;
        const n = (globalThis as any)[callCountKey];

        if (n === 1) {
          return {
            ok: true,
            status: 200,
            headers: new Headers(),
            json: async () => ({ response: '' })
          } as any;
        }

        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({ response: 'hello', done_reason: 'length' })
        } as any;
      }

      return originalFetch(input as any);
    }) as any;

    try {
      const config = getOllamaConfigFromEnv();
      const service = new OllamaService(config);

      await assert.rejects(() => service.generateText('prompt'), /Empty Ollama response/);

      const out = await service.generateText('prompt');
      assert.equal(out.truncated, true);
      assert.equal(out.text, 'hello');
    } finally {
      globalThis.fetch = originalFetch;
      process.env.OLLAMA_BASE_URL = oldEnv.OLLAMA_BASE_URL;
      process.env.OLLAMA_MODEL = oldEnv.OLLAMA_MODEL;
      process.env.OLLAMA_REQUEST_TIMEOUT_MS = oldEnv.OLLAMA_REQUEST_TIMEOUT_MS;
    }
  });

  test('GET /api/ai/status reports timeout when /api/tags does not respond (mocked)', async () => {
    const originalFetch = globalThis.fetch;

    const oldEnv = {
      OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
      OLLAMA_MODEL: process.env.OLLAMA_MODEL,
      OLLAMA_REQUEST_TIMEOUT_MS: process.env.OLLAMA_REQUEST_TIMEOUT_MS
    };

    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
    process.env.OLLAMA_MODEL = 'qwen2.5-coder:1.5b';
    process.env.OLLAMA_REQUEST_TIMEOUT_MS = '1';

    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.includes(':11434/api/tags')) {
        const signal = init?.signal as AbortSignal | undefined;
        return new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(signal.reason ?? new Error('timeout'));
          });
        });
      }

      return originalFetch(input as any, init);
    }) as any;

    try {
      const res = await getAiStatus();
      assert.equal(res.status, 200);
      assert.equal((res.data as any).ollamaAvailability, false);
      assert.equal((res.data as any).connectionStatus, 'timeout');
    } finally {
      globalThis.fetch = originalFetch;
      process.env.OLLAMA_BASE_URL = oldEnv.OLLAMA_BASE_URL;
      process.env.OLLAMA_MODEL = oldEnv.OLLAMA_MODEL;
      process.env.OLLAMA_REQUEST_TIMEOUT_MS = oldEnv.OLLAMA_REQUEST_TIMEOUT_MS;
    }
  });

  test('GET /api/ai/status reports model_missing when /api/tags does not include configured model (mocked)', async () => {
    const originalFetch = globalThis.fetch;

    const oldEnv = {
      OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
      OLLAMA_MODEL: process.env.OLLAMA_MODEL,
      OLLAMA_REQUEST_TIMEOUT_MS: process.env.OLLAMA_REQUEST_TIMEOUT_MS
    };

    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
    process.env.OLLAMA_MODEL = 'qwen2.5-coder:1.5b';
    process.env.OLLAMA_REQUEST_TIMEOUT_MS = '5000';

    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;

      if (url.includes(':11434/api/tags')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({ models: [{ name: 'qwen3:1.7b' }] })
        } as any;
      }

      return originalFetch(input as any, init);
    }) as any;

    try {
      const res = await getAiStatus();
      assert.equal(res.status, 200);
      assert.equal((res.data as any).ollamaAvailability, true);
      assert.equal((res.data as any).modelAvailable, false);
      assert.equal((res.data as any).connectionStatus, 'model_missing');
    } finally {
      globalThis.fetch = originalFetch;
      process.env.OLLAMA_BASE_URL = oldEnv.OLLAMA_BASE_URL;
      process.env.OLLAMA_MODEL = oldEnv.OLLAMA_MODEL;
      process.env.OLLAMA_REQUEST_TIMEOUT_MS = oldEnv.OLLAMA_REQUEST_TIMEOUT_MS;
    }
  });

  test('GET /api/ai/status reports malformed_response when /api/tags returns malformed JSON (mocked)', async () => {
    const originalFetch = globalThis.fetch;

    const oldEnv = {
      OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
      OLLAMA_MODEL: process.env.OLLAMA_MODEL,
      OLLAMA_REQUEST_TIMEOUT_MS: process.env.OLLAMA_REQUEST_TIMEOUT_MS
    };

    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
    process.env.OLLAMA_MODEL = 'qwen2.5-coder:1.5b';
    process.env.OLLAMA_REQUEST_TIMEOUT_MS = '5000';

    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;

      if (url.includes(':11434/api/tags')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({})
        } as any;
      }

      return originalFetch(input as any, init);
    }) as any;

    try {
      const res = await getAiStatus();
      assert.equal(res.status, 200);
      assert.equal((res.data as any).ollamaAvailability, true);
      assert.equal((res.data as any).modelAvailable, false);
      assert.equal((res.data as any).connectionStatus, 'malformed_response');
    } finally {
      globalThis.fetch = originalFetch;
      process.env.OLLAMA_BASE_URL = oldEnv.OLLAMA_BASE_URL;
      process.env.OLLAMA_MODEL = oldEnv.OLLAMA_MODEL;
      process.env.OLLAMA_REQUEST_TIMEOUT_MS = oldEnv.OLLAMA_REQUEST_TIMEOUT_MS;
    }
  });

  test('GET /api/ai/status rejects non-loopback OLLAMA_BASE_URL with invalid_base_url', async () => {
    const oldEnv = {
      OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
      OLLAMA_MODEL: process.env.OLLAMA_MODEL,
      OLLAMA_REQUEST_TIMEOUT_MS: process.env.OLLAMA_REQUEST_TIMEOUT_MS
    };

    process.env.OLLAMA_BASE_URL = 'http://example.com:11434';

    try {
      const res = await getAiStatus();
      assert.equal(res.status, 200);
      assert.equal((res.data as any).ollamaAvailability, false);
      assert.equal((res.data as any).connectionStatus, 'invalid_base_url');
    } finally {
      process.env.OLLAMA_BASE_URL = oldEnv.OLLAMA_BASE_URL;
      process.env.OLLAMA_MODEL = oldEnv.OLLAMA_MODEL;
      process.env.OLLAMA_REQUEST_TIMEOUT_MS = oldEnv.OLLAMA_REQUEST_TIMEOUT_MS;
    }
  });

  test('GET /api/ai/status reports redirect_detected when /api/tags returns a 3xx with Location (mocked)', async () => {
    const originalFetch = globalThis.fetch;

    const oldEnv = {
      OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
      OLLAMA_MODEL: process.env.OLLAMA_MODEL,
      OLLAMA_REQUEST_TIMEOUT_MS: process.env.OLLAMA_REQUEST_TIMEOUT_MS
    };

    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
    process.env.OLLAMA_MODEL = 'qwen2.5-coder:1.5b';
    process.env.OLLAMA_REQUEST_TIMEOUT_MS = '5000';

    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;

      if (url.includes(':11434/api/tags')) {
        const headers = new Headers();
        headers.set('location', 'http://127.0.0.1:9999/api/tags');

        return {
          ok: false,
          status: 302,
          headers,
          json: async () => ({})
        } as any;
      }

      return originalFetch(input as any, init);
    }) as any;

    try {
      const res = await getAiStatus();
      assert.equal(res.status, 200);
      assert.equal((res.data as any).ollamaAvailability, false);
      assert.equal((res.data as any).connectionStatus, 'redirect_detected');
    } finally {
      globalThis.fetch = originalFetch;
      process.env.OLLAMA_BASE_URL = oldEnv.OLLAMA_BASE_URL;
      process.env.OLLAMA_MODEL = oldEnv.OLLAMA_MODEL;
      process.env.OLLAMA_REQUEST_TIMEOUT_MS = oldEnv.OLLAMA_REQUEST_TIMEOUT_MS;
    }
  });

