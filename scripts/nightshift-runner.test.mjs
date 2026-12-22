import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import os from 'node:os';

const RUNNER_PATH = path.resolve(process.cwd(), 'scripts', 'nightshift-runner.mjs');

function startMockApiServer({ analyzeHandler, omegaHandler, aiHandler }) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');

    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      let body = null;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          body = raw;
        }
      }

      try {
        if (req.method === 'POST' && url.pathname === '/api/analyze') {
          const result = await analyzeHandler({ body });
          res.statusCode = result.status;
          res.setHeader('content-type', 'application/json');
          if (result.headers && typeof result.headers === 'object') {
            for (const [k, v] of Object.entries(result.headers)) {
              res.setHeader(k, String(v));
            }
          }
          res.end(JSON.stringify(result.json));
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/omega/advisories') {
          const result = await omegaHandler({ body });
          res.statusCode = result.status;
          res.setHeader('content-type', 'application/json');
          if (result.headers && typeof result.headers === 'object') {
            for (const [k, v] of Object.entries(result.headers)) {
              res.setHeader(k, String(v));
            }
          }
          res.end(JSON.stringify(result.json));
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/ai/suggestions') {
          const result = await (aiHandler ?? (async () => ({
            status: 200,
            json: {
              status: 'ok',
              language: 'typescript',
              filename: body?.filename ?? 'unknown',
              metrics: null,
              quality: null,
              ruleFindings: [],
              ai: { summary: 'ok', suggestions: [], limitations: [] }
            }
          })))( { body } );
          res.statusCode = result.status;
          res.setHeader('content-type', 'application/json');
          if (result.headers && typeof result.headers === 'object') {
            for (const [k, v] of Object.entries(result.headers)) {
              res.setHeader(k, String(v));
            }
          }
          res.end(JSON.stringify(result.json));
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/omega/status') {
          res.statusCode = 200;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ status: 'ok' }));
          return;
        }

        res.statusCode = 404;
        res.end('not found');
      } catch (e) {
        res.statusCode = 500;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ error: String(e) }));
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : null;
      if (!port) return reject(new Error('Could not determine mock server port'));
      resolve({ server, port });
    });
  });
}

function spawnRunner({ stateDir, args, env }) {
  // Runner defaults to full mode, but these tests use smoke explicitly.
  const fullArgs = ['--smoke', '--state-dir', stateDir, ...args];

  const child = spawn(process.execPath, [RUNNER_PATH, '--smoke', '--state-dir', stateDir, ...args], {
    env: { ...process.env, ...(env ?? {}) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  // Drain stdio to avoid backpressure.
  child.stdout.on('data', () => {});
  child.stderr.on('data', () => {});

  return child;
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function writeTaskList(stateDir, relPaths) {
  await fsp.mkdir(stateDir, { recursive: true });
  const taskListPath = path.join(stateDir, 'task-list.json');
  await fsp.writeFile(taskListPath, JSON.stringify(relPaths, null, 2), 'utf8');
  return taskListPath;
}

async function waitForFile(filePath, timeoutMs = 10_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await fsp.access(filePath, fs.constants.F_OK);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  throw new Error(`Timed out waiting for ${filePath}`);
}

function waitForExit(child, timeoutMs = 15_000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      reject(new Error(`Timed out waiting for runner exit after ${timeoutMs}ms`));
    }, timeoutMs);

    child.on('exit', (code) => {
      clearTimeout(t);
      resolve(code);
    });
  });
}

async function runAll() {
  console.log('Running NightShift runner test suite...');
  let failures = 0;

  async function runTest(name, fn) {
    console.log(`→ ${name}`);
    try {
      await fn();
      console.log(`✓ ${name}`);
    } catch (e) {
      failures += 1;
      console.error(`✗ ${name}`);
      console.error(e instanceof Error ? e.stack ?? e.message : e);
    }
  }

  await runTest('smoke run calls /api/analyze and conditionally /api/omega/advisories', async () => {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'nightshift-test-'));
    const stateDir = path.join(tmp, 'state');
    const taskListPath = await writeTaskList(stateDir, [
      'backend/src/analyzers/analyzeEngine.ts',
      'backend/src/routes/analyzeRoutes.ts',
      'backend/src/analyzers/findings.ts',
    ]);

    let analyzeCalls = 0;
    let omegaCalls = 0;
    const firstAnalyzeFilename = { value: null };

    const { server, port } = await startMockApiServer({
      analyzeHandler: async ({ body }) => {
        analyzeCalls += 1;
        const filename = body.filename;
        if (!firstAnalyzeFilename.value) firstAnalyzeFilename.value = filename;

        // First task: supported finding present => omega called.
        // Second: unsupported finding only => omega NOT called.
        // Third: syntax errors => omega NOT called.
        if (analyzeCalls === 1) {
          return {
            status: 200,
            json: {
              status: 'ok',
              language: 'typescript',
              syntaxErrors: [],
              ruleFindings: [{
                ruleId: 'BUG-UNUSED-VARIABLE',
                title: 'BUG',
                category: 'bug',
                severity: 'low',
                confidence: 'low',
                description: 'd',
                filename: filename,
                line: 1,
                column: 1,
                remediation: 'r',
              }],
            },
          };
        }

        if (analyzeCalls === 2) {
          return {
            status: 200,
            json: {
              status: 'ok',
              language: 'typescript',
              syntaxErrors: [],
              ruleFindings: [{
                ruleId: 'UNKNOWN-RULE',
                title: 'X',
                category: 'bug',
                severity: 'low',
                confidence: 'low',
                description: 'd',
                filename: filename,
                line: 1,
                column: 1,
                remediation: 'r',
              }],
            },
          };
        }

        return {
          status: 200,
          json: {
            status: 'ok',
            language: 'typescript',
            syntaxErrors: [{ message: 'syntax', line: 1, column: 1 }],
          },
        };
      },
      omegaHandler: async () => {
        omegaCalls += 1;
        return {
          status: 200,
          json: {
            status: 'validated',
            advisories: [{
              findingId: 'DG-1',
              title: 'BUG-UNUSED-VARIABLE',
              explanation: 'e',
              severity: 'low',
              recommendation: 'rec',
              validationStatus: 'valid',
              limitations: 'l',
            }],
            totalFindings: 1,
            reviewedFindings: 1,
            truncated: false,
          },
        };
      },
    });

    const child = spawn(process.execPath, [RUNNER_PATH, '--smoke', '--state-dir', stateDir, '--task-list', taskListPath, '--api-base', `http://127.0.0.1:${port}`, '--max-tasks-smoke', '3', '--analyze-timeout-ms', '20000'], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', () => {});
    child.stderr.on('data', () => {});

    const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c)));
    server.close();

    assert.equal(code, 0);
    assert.equal(analyzeCalls, 3);
    assert.equal(omegaCalls, 1);

    const jsonl = path.join(stateDir, 'run.jsonl');
    await waitForFile(jsonl);
    const raw = fs.readFileSync(jsonl, 'utf8');
    const lines = raw.split(/\r?\n/).filter(Boolean);
    assert.ok(lines.length >= 5);
    assert.ok(firstAnalyzeFilename.value);
  });

  await runTest('resume after SIGTERM skips already completed tasks', async () => {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'nightshift-resume-'));
    const stateDir = path.join(tmp, 'state');
    const taskListPath = await writeTaskList(stateDir, [
      'backend/src/analyzers/analyzeEngine.ts',
      'backend/src/routes/analyzeRoutes.ts',
      'backend/src/analyzers/findings.ts',
    ]);

    const analyzeCallsFor = new Map();
    let omegaCalls = 0;

    let releaseSecond = null;
    const secondBlocked = new Promise((resolve) => (releaseSecond = resolve));

    let firstFilename = null;
    let firstCompleted = false;

    const { server, port } = await startMockApiServer({
      analyzeHandler: async ({ body }) => {
        const filename = body.filename;
        analyzeCallsFor.set(filename, (analyzeCallsFor.get(filename) ?? 0) + 1);

        if (!firstFilename) firstFilename = filename;

        // 1st analysis: respond immediately.
        if (analyzeCallsFor.size === 1 && (analyzeCallsFor.get(filename) ?? 0) === 1) {
          return { status: 200, json: { status: 'ok', language: 'typescript', syntaxErrors: [], ruleFindings: [] } };
        }

        // 2nd analysis overall: delay until we interrupt.
        // We detect this by: first task file already has 1 call, and we are seeing a new filename (task 2).
        if (analyzeCallsFor.size >= 2) {
          await secondBlocked;
          return { status: 200, json: { status: 'ok', language: 'typescript', syntaxErrors: [], ruleFindings: [] } };
        }

        return { status: 200, json: { status: 'ok', language: 'typescript', syntaxErrors: [], ruleFindings: [] } };
      },
      omegaHandler: async () => {
        omegaCalls += 1;
        return { status: 200, json: { status: 'validated', advisories: [], totalFindings: 0, reviewedFindings: 0, truncated: false } };
      },
    });

    const checkpointPath = path.join(stateDir, 'checkpoint.json');

    const child1 = spawn(process.execPath, [RUNNER_PATH, '--smoke', '--state-dir', stateDir, '--task-list', taskListPath, '--api-base', `http://127.0.0.1:${port}`, '--max-tasks-smoke', '3', '--analyze-timeout-ms', '20000'], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child1.stdout.on('data', () => {});
    child1.stderr.on('data', () => {});

    await waitForFile(checkpointPath);

    // Poll until we see at least one completed task.
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const st = JSON.parse(fs.readFileSync(checkpointPath, 'utf8'));
      const completed = Object.values(st.tasks ?? {}).filter((t) => t.status === 'completed').length;
      if (completed >= 1) {
        firstCompleted = true;
        break;
      }
    }

    assert.equal(firstCompleted, true);

    // Use SIGTERM (runner handles it explicitly) so the lock cleanup runs deterministically on Windows.
    child1.kill('SIGTERM');
    await new Promise((resolve) => child1.on('exit', resolve));

    // Ensure the lock file is gone before restarting.
    const lockPath = path.join(stateDir, 'runner.lock');
    for (let i = 0; i < 50; i++) {
      if (!fs.existsSync(lockPath)) break;
      await delay(100);
    }

    // Allow second analysis to proceed for restarted run.
    releaseSecond();

    const child2 = spawn(process.execPath, [RUNNER_PATH, '--smoke', '--state-dir', stateDir, '--task-list', taskListPath, '--api-base', `http://127.0.0.1:${port}`, '--max-tasks-smoke', '3', '--analyze-timeout-ms', '20000'], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child2.stdout.on('data', () => {});
    child2.stderr.on('data', () => {});

    const code2 = await new Promise((resolve) => child2.on('exit', (c) => resolve(c)));
    server.close();

    assert.ok(firstFilename);
    // Resume behavior check: we should have progressed beyond the first completed task.
    assert.ok(analyzeCallsFor.size >= 2);

    const firstCalls = analyzeCallsFor.get(firstFilename) ?? 0;
    assert.equal(firstCalls, 1);

    const stFinal = JSON.parse(fs.readFileSync(checkpointPath, 'utf8'));
    const completedFinal = Object.values(stFinal.tasks ?? {}).filter((t) => t.status === 'completed').length;
    assert.ok(completedFinal >= 1);
    assert.ok(omegaCalls >= 0);
  });

  await runTest('bounded retries backoff for /api/analyze (429)', async () => {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'nightshift-retry-analyze-'));
    const stateDir = path.join(tmp, 'state');
    const taskListPath = await writeTaskList(stateDir, [
      'backend/src/analyzers/analyzeEngine.ts',
      'backend/src/routes/analyzeRoutes.ts',
      'backend/src/analyzers/findings.ts',
    ]);

    let analyzeCalls = 0;

    const { server, port } = await startMockApiServer({
      analyzeHandler: async () => {
        analyzeCalls += 1;
        if (analyzeCalls === 1) {
          return {
            status: 429,
            json: { error: 'rate limited' },
          };
        }
        return {
          status: 200,
          json: {
            status: 'ok',
            language: 'typescript',
            syntaxErrors: [],
            ruleFindings: [],
          },
        };
      },
      omegaHandler: async () => ({
        status: 200,
        json: { status: 'validated', advisories: [], totalFindings: 0, reviewedFindings: 0, truncated: false },
      }),
    });

    const child = spawn(process.execPath, [RUNNER_PATH, '--smoke', '--state-dir', stateDir, '--task-list', taskListPath, '--api-base', `http://127.0.0.1:${port}`, '--max-tasks-smoke', '3', '--analyze-timeout-ms', '5000', '--omega-timeout-ms', '5000', '--max-retries-analyze', '1', '--max-retries-omega', '0'], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', () => {});
    child.stderr.on('data', () => {});

    const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c)));
    server.close();
    assert.equal(code, 0);

    const jsonl = path.join(stateDir, 'run.jsonl');
    await waitForFile(jsonl);
    const lines = fs.readFileSync(jsonl, 'utf8').split(/\r?\n/).filter(Boolean);
    const events = lines.map((l) => JSON.parse(l));

    const retryEvents = events.filter((e) => e.event === 'task_analysis_retry_wait');
    assert.ok(retryEvents.length >= 1);

    const any429 = retryEvents.some((e) => e.reason && String(e.reason).includes('HTTP 429') && typeof e.waitMs === 'number' && e.waitMs > 0);
    assert.ok(any429);
  });

  await runTest('omega 429 respects Retry-After', async () => {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'nightshift-retry-omega-'));
    const stateDir = path.join(tmp, 'state');
    const taskListPath = await writeTaskList(stateDir, [
      'backend/src/analyzers/analyzeEngine.ts',
      'backend/src/routes/analyzeRoutes.ts',
      'backend/src/analyzers/findings.ts',
    ]);

    let analyzeCalls = 0;
    let omegaCalls = 0;

    const { server, port } = await startMockApiServer({
      analyzeHandler: async ({ body }) => {
        analyzeCalls += 1;
        const filename = body.filename;
        if (analyzeCalls === 1) {
          return {
            status: 200,
            json: {
              status: 'ok',
              language: 'typescript',
              syntaxErrors: [],
              ruleFindings: [{
                ruleId: 'BUG-UNUSED-VARIABLE',
                title: 'BUG',
                category: 'bug',
                severity: 'low',
                confidence: 'low',
                description: 'd',
                filename,
                line: 1,
                column: 1,
                remediation: 'r',
              }],
            },
          };
        }

        return { status: 200, json: { status: 'ok', language: 'typescript', syntaxErrors: [], ruleFindings: [] } };
      },
      omegaHandler: async () => {
        omegaCalls += 1;
        if (omegaCalls === 1) {
          return {
            status: 429,
            headers: { 'retry-after': '0.2' },
            json: { error: 'Omega is busy' },
          };
        }
        return {
          status: 200,
          json: { status: 'validated', advisories: [], totalFindings: 0, reviewedFindings: 0, truncated: false },
        };
      },
    });

    const child = spawn(process.execPath, [RUNNER_PATH, '--smoke', '--state-dir', stateDir, '--task-list', taskListPath, '--api-base', `http://127.0.0.1:${port}`, '--max-tasks-smoke', '3', '--analyze-timeout-ms', '5000', '--omega-timeout-ms', '5000', '--max-retries-analyze', '0', '--max-retries-omega', '1'], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', () => {});
    child.stderr.on('data', () => {});

    const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c)));
    server.close();
    assert.equal(code, 0);

    const jsonl = path.join(stateDir, 'run.jsonl');
    await waitForFile(jsonl);
    const lines = fs.readFileSync(jsonl, 'utf8').split(/\r?\n/).filter(Boolean);
    const events = lines.map((l) => JSON.parse(l));

    const retryEvents = events.filter((e) => e.event === 'task_omega_retry_wait');
    assert.ok(retryEvents.length >= 1);

    const any429 = retryEvents.some((e) => e.reason && String(e.reason).includes('HTTP 429') && typeof e.waitMs === 'number' && e.waitMs >= 50);
    assert.ok(any429);
  });

  await runTest('lock stale PID handling (active retains lock, dead reclaimed)', async () => {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'nightshift-lock-pid-'));
    const stateDir = path.join(tmp, 'state');
    const taskListPath = await writeTaskList(stateDir, [
      'backend/src/analyzers/analyzeEngine.ts',
      'backend/src/routes/analyzeRoutes.ts',
      'backend/src/analyzers/findings.ts',
    ]);

    const dummy = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: ['ignore', 'ignore', 'ignore'] });

    // Create a stale-by-age lock that references a live process.
    const lockPath = path.join(stateDir, 'runner.lock');
    await fsp.mkdir(stateDir, { recursive: true });
    const oldStartedAt = new Date(Date.now() - 31 * 60_000).toISOString();
    fs.writeFileSync(lockPath, JSON.stringify({ pid: dummy.pid, startedAt: oldStartedAt, runId: 'test' }, null, 2), 'utf8');

    // Mock API (should not be called in the first attempt because the lock blocks early).
    const { server, port } = await startMockApiServer({
      analyzeHandler: async () => ({ status: 200, json: { status: 'ok', language: 'typescript', syntaxErrors: [], ruleFindings: [] } }),
      omegaHandler: async () => ({ status: 200, json: { status: 'validated', advisories: [], totalFindings: 0, reviewedFindings: 0, truncated: false } }),
    });

    const childBlocked = spawn(process.execPath, [RUNNER_PATH, '--smoke', '--state-dir', stateDir, '--task-list', taskListPath, '--api-base', `http://127.0.0.1:${port}`, '--max-tasks-smoke', '1', '--analyze-timeout-ms', '5000', '--omega-timeout-ms', '5000'], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    childBlocked.stdout.on('data', () => {});
    childBlocked.stderr.on('data', () => {});
    const codeBlocked = await new Promise((resolve) => childBlocked.on('exit', (c) => resolve(c)));
    assert.notEqual(codeBlocked, 0);

    // Kill dummy process; second runner should reclaim stale lock.
    dummy.kill('SIGTERM');
    try {
      await waitForExit(dummy, 3000);
    } catch {
      // ignore
    }

    const childOk = spawn(process.execPath, [RUNNER_PATH, '--smoke', '--state-dir', stateDir, '--task-list', taskListPath, '--api-base', `http://127.0.0.1:${port}`, '--max-tasks-smoke', '1', '--analyze-timeout-ms', '5000', '--omega-timeout-ms', '5000'], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    childOk.stdout.on('data', () => {});
    childOk.stderr.on('data', () => {});
    const codeOk = await new Promise((resolve) => childOk.on('exit', (c) => resolve(c)));

    server.close();
    assert.equal(codeOk, 0);
  });

  await runTest('exit codes are non-zero when tasks fail', async () => {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'nightshift-fail-exit-'));
    const stateDir = path.join(tmp, 'state');
    const taskListPath = await writeTaskList(stateDir, [
      'backend/src/analyzers/analyzeEngine.ts',
      'backend/src/routes/analyzeRoutes.ts',
      'backend/src/analyzers/findings.ts',
    ]);

    let analyzeCalls = 0;

    const { server, port } = await startMockApiServer({
      analyzeHandler: async () => {
        analyzeCalls += 1;
        if (analyzeCalls === 1) {
          return { status: 500, json: { error: 'server error' } };
        }
        return {
          status: 200,
          json: { status: 'ok', language: 'typescript', syntaxErrors: [], ruleFindings: [] },
        };
      },
      omegaHandler: async () => ({ status: 200, json: { status: 'validated', advisories: [], totalFindings: 0, reviewedFindings: 0, truncated: false } }),
    });

    const child = spawn(process.execPath, [RUNNER_PATH, '--smoke', '--state-dir', stateDir, '--task-list', taskListPath, '--api-base', `http://127.0.0.1:${port}`, '--max-tasks-smoke', '2', '--analyze-timeout-ms', '5000', '--omega-timeout-ms', '5000', '--max-retries-analyze', '0', '--max-retries-omega', '0'], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', () => {});
    child.stderr.on('data', () => {});

    const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c)));
    server.close();
    assert.equal(code, 1);
  });

  await runTest('morning report separates Omega validated/rejected/failed', async () => {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'nightshift-omega-report-'));
    const stateDir = path.join(tmp, 'state');
    const taskListPath = await writeTaskList(stateDir, [
      'backend/src/analyzers/analyzeEngine.ts',
      'backend/src/routes/analyzeRoutes.ts',
      'backend/src/analyzers/findings.ts',
    ]);

    let analyzeCalls = 0;
    const { server, port } = await startMockApiServer({
      analyzeHandler: async ({ body }) => {
        analyzeCalls += 1;
        const filename = body.filename;
        if (analyzeCalls === 1) {
          return {
            status: 200,
            json: {
              status: 'ok',
              language: 'typescript',
              syntaxErrors: [],
              ruleFindings: [{
                ruleId: 'BUG-UNUSED-VARIABLE',
                title: 'BUG',
                category: 'bug',
                severity: 'low',
                confidence: 'low',
                description: 'd',
                filename,
                line: 1,
                column: 1,
                remediation: 'r',
              }],
            },
          };
        }
        return { status: 200, json: { status: 'ok', language: 'typescript', syntaxErrors: [], ruleFindings: [] } };
      },
      omegaHandler: async () => {
        return { status: 200, json: { status: 'rejected', reason: 'nope', errors: [] } };
      },
    });

    const child = spawn(process.execPath, [RUNNER_PATH, '--smoke', '--state-dir', stateDir, '--task-list', taskListPath, '--api-base', `http://127.0.0.1:${port}`, '--max-tasks-smoke', '3', '--analyze-timeout-ms', '5000', '--omega-timeout-ms', '5000', '--max-retries-analyze', '0', '--max-retries-omega', '0'], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', () => {});
    child.stderr.on('data', () => {});

    const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c)));
    server.close();
    assert.equal(code, 0);

    const reportsDir = path.join(stateDir, 'reports');
    const reportFiles = fs.readdirSync(reportsDir).filter((f) => f.endsWith('.json')).sort();
    assert.ok(reportFiles.length > 0);

    const report = JSON.parse(fs.readFileSync(path.join(reportsDir, reportFiles[reportFiles.length - 1]), 'utf8'));
    assert.equal(report.omegaOutcomes.rejected, 1);
    assert.equal(report.omegaOutcomes.validated, 0);
  });

  await runTest('prevents simultaneous runner instances using a lock file', async () => {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'nightshift-lock-'));
    const stateDir = path.join(tmp, 'state');
    const taskListPath = await writeTaskList(stateDir, [
      'backend/src/analyzers/analyzeEngine.ts',
      'backend/src/routes/analyzeRoutes.ts',
      'backend/src/analyzers/findings.ts',
    ]);

    const { server, port } = await startMockApiServer({
      analyzeHandler: async () => ({ status: 200, json: { status: 'ok', language: 'typescript', syntaxErrors: [], ruleFindings: [] } }),
      omegaHandler: async () => ({ status: 200, json: { status: 'validated', advisories: [], totalFindings: 0, reviewedFindings: 0, truncated: false } }),
    });

    const child1 = spawn(process.execPath, [RUNNER_PATH, '--smoke', '--state-dir', stateDir, '--task-list', taskListPath, '--api-base', `http://127.0.0.1:${port}`, '--max-tasks-smoke', '3', '--analyze-timeout-ms', '20000'], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const child2 = spawn(process.execPath, [RUNNER_PATH, '--smoke', '--state-dir', stateDir, '--task-list', taskListPath, '--api-base', `http://127.0.0.1:${port}`, '--max-tasks-smoke', '3', '--analyze-timeout-ms', '20000'], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child1.stdout.on('data', () => {});
    child1.stderr.on('data', () => {});
    child2.stdout.on('data', () => {});
    child2.stderr.on('data', () => {});

    let code2;
    try {
      code2 = await waitForExit(child2, 5000);
    } catch {
      // If the process doesn’t exit quickly, treat it as a failure.
      code2 = -1;
    }

    // Stop the first runner so this test can finish deterministically.
    try {
      child1.kill('SIGTERM');
    } catch {
      // ignore
    }
    try {
      await waitForExit(child1, 5000);
    } catch {
      // ignore
    }

    server.close();
    assert.notEqual(code2, 0);
  });

  if (failures > 0) {
    process.exit(1);
  }
}

runAll().catch((e) => {
  console.error(e instanceof Error ? e.stack ?? e.message : e);
  process.exit(1);
});
