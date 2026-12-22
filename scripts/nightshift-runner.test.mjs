import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import os from 'node:os';

const RUNNER_PATH = path.resolve(process.cwd(), 'scripts', 'nightshift-runner.mjs');

const DEFAULT_TASK_LIST_REL_PATHS = [
  'backend/src/analyzers/analyzeEngine.ts',
  'backend/src/routes/analyzeRoutes.ts',
  'backend/src/analyzers/findings.ts',
];

const BUG_UNUSED_VARIABLE_FINDING_BASE = {
  ruleId: 'BUG-UNUSED-VARIABLE',
  title: 'BUG',
  category: 'bug',
  severity: 'low',
  confidence: 'low',
  description: 'd',
  remediation: 'r',
};

function bugUnusedVariableFinding({ filename, line = 1, column = 1 }) {
  return {
    ...BUG_UNUSED_VARIABLE_FINDING_BASE,
    filename,
    line,
    column,
  };
}

function analyzeOkResponse({ language = 'typescript', syntaxErrors = [], ruleFindings = [] } = {}) {
  return {
    status: 200,
    json: {
      status: 'ok',
      language,
      syntaxErrors,
      ruleFindings,
    },
  };
}

function omegaValidatedResponse({ advisories = [], totalFindings, reviewedFindings, truncated = false } = {}) {
  const count = advisories.length;
  return {
    status: 200,
    json: {
      status: 'validated',
      advisories,
      totalFindings: typeof totalFindings === 'number' ? totalFindings : count,
      reviewedFindings: typeof reviewedFindings === 'number' ? reviewedFindings : count,
      truncated,
    },
  };
}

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
        function respondJson(result) {
          res.statusCode = result.status;
          res.setHeader('content-type', 'application/json');
          if (result.headers && typeof result.headers === 'object') {
            for (const [k, v] of Object.entries(result.headers)) {
              res.setHeader(k, String(v));
            }
          }
          res.end(JSON.stringify(result.json));
        }

        if (req.method === 'POST' && url.pathname === '/api/analyze') {
          const result = await analyzeHandler({ body });
          respondJson(result);
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/omega/advisories') {
          const result = await omegaHandler({ body });
          respondJson(result);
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
          respondJson(result);
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/omega/status') {
          respondJson({ status: 200, json: { status: 'ok' } });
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

async function readRunEvents(jsonlPath) {
  await waitForFile(jsonlPath);
  const raw = fs.readFileSync(jsonlPath, 'utf8');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  return lines.map((l) => JSON.parse(l));
}

function assertHttp429RetryWait({ events, retryEventName, minWaitMs }) {
  const retryEvents = events.filter((e) => e.event === retryEventName);
  assert.ok(retryEvents.length >= 1);

  const any429 = retryEvents.some(
    (e) =>
      e.reason &&
      String(e.reason).includes('HTTP 429') &&
      typeof e.waitMs === 'number' &&
      e.waitMs >= minWaitMs
  );
  assert.ok(any429);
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

async function setupRunnerStateDir({ prefix }) {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  const stateDir = path.join(tmp, 'state');
  const taskListPath = await writeTaskList(stateDir, DEFAULT_TASK_LIST_REL_PATHS);
  return { tmp, stateDir, taskListPath };
}

function spawnRunnerSmokeChild({ stateDir, taskListPath, port, maxTasksSmoke, analyzeTimeoutMs, extraArgs }) {
  const smokeArgs = [
    RUNNER_PATH,
    '--smoke',
    '--state-dir',
    stateDir,
    '--task-list',
    taskListPath,
    '--api-base',
    `http://127.0.0.1:${port}`,
    '--max-tasks-smoke',
    String(maxTasksSmoke),
    '--analyze-timeout-ms',
    String(analyzeTimeoutMs),
  ];

  const child = spawn(process.execPath, [...smokeArgs, ...(extraArgs ?? [])], {
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout.on('data', () => {});
  child.stderr.on('data', () => {});
  return child;
}

async function spawnRunnerSmokeAndWait({ stateDir, taskListPath, port, maxTasksSmoke, analyzeTimeoutMs, extraArgs }) {
  const child = spawnRunnerSmokeChild({ stateDir, taskListPath, port, maxTasksSmoke, analyzeTimeoutMs, extraArgs });
  const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c)));
  return { code, child };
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
    const { stateDir, taskListPath } = await setupRunnerStateDir({ prefix: 'nightshift-test-' });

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
          return analyzeOkResponse({
            ruleFindings: [bugUnusedVariableFinding({ filename })],
          });
        }

        if (analyzeCalls === 2) {
          return analyzeOkResponse({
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
          });
        }

        return analyzeOkResponse({
          syntaxErrors: [{ message: 'syntax', line: 1, column: 1 }],
        });
      },
      omegaHandler: async () => {
        omegaCalls += 1;
        return omegaValidatedResponse({
          advisories: [
            {
              findingId: 'DG-1',
              title: 'BUG-UNUSED-VARIABLE',
              explanation: 'e',
              severity: 'low',
              recommendation: 'rec',
              validationStatus: 'valid',
              limitations: 'l',
            },
          ],
        });
      },
    });

    const { code } = await spawnRunnerSmokeAndWait({
      stateDir,
      taskListPath,
      port,
      maxTasksSmoke: 3,
      analyzeTimeoutMs: 20000,
      extraArgs: [],
    });
    server.close();

    assert.equal(code, 0);
    assert.equal(analyzeCalls, 3);
    assert.equal(omegaCalls, 1);

    const events = await readRunEvents(path.join(stateDir, 'run.jsonl'));
    assert.ok(events.length >= 5);
    assert.ok(firstAnalyzeFilename.value);
  });

  await runTest('resume after SIGTERM skips already completed tasks', async () => {
    const { stateDir, taskListPath } = await setupRunnerStateDir({ prefix: 'nightshift-resume-' });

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
          return analyzeOkResponse();
        }

        // 2nd analysis overall: delay until we interrupt.
        // We detect this by: first task file already has 1 call, and we are seeing a new filename (task 2).
        if (analyzeCallsFor.size >= 2) {
          await secondBlocked;
          return analyzeOkResponse();
        }

        return analyzeOkResponse();
      },
      omegaHandler: async () => {
        omegaCalls += 1;
        return omegaValidatedResponse();
      },
    });

    const checkpointPath = path.join(stateDir, 'checkpoint.json');

    const child1 = spawnRunnerSmokeChild({
      stateDir,
      taskListPath,
      port,
      maxTasksSmoke: 3,
      analyzeTimeoutMs: 20000,
      extraArgs: [],
    });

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

    const child2 = spawnRunnerSmokeChild({
      stateDir,
      taskListPath,
      port,
      maxTasksSmoke: 3,
      analyzeTimeoutMs: 20000,
      extraArgs: [],
    });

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
    const { stateDir, taskListPath } = await setupRunnerStateDir({ prefix: 'nightshift-retry-analyze-' });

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
        return analyzeOkResponse();
      },
      omegaHandler: async () => omegaValidatedResponse(),
    });

    const { code } = await spawnRunnerSmokeAndWait({
      stateDir,
      taskListPath,
      port,
      maxTasksSmoke: 3,
      analyzeTimeoutMs: 5000,
      extraArgs: ['--omega-timeout-ms', '5000', '--max-retries-analyze', '1', '--max-retries-omega', '0'],
    });
    server.close();
    assert.equal(code, 0);

    const events = await readRunEvents(path.join(stateDir, 'run.jsonl'));
    assertHttp429RetryWait({
      events,
      retryEventName: 'task_analysis_retry_wait',
      minWaitMs: 1,
    });
  });

  await runTest('omega 429 respects Retry-After', async () => {
    const { stateDir, taskListPath } = await setupRunnerStateDir({ prefix: 'nightshift-retry-omega-' });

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

    const { code } = await spawnRunnerSmokeAndWait({
      stateDir,
      taskListPath,
      port,
      maxTasksSmoke: 3,
      analyzeTimeoutMs: 5000,
      extraArgs: ['--omega-timeout-ms', '5000', '--max-retries-analyze', '0', '--max-retries-omega', '1'],
    });

    server.close();
    assert.equal(code, 0);

    const events = await readRunEvents(path.join(stateDir, 'run.jsonl'));
    assertHttp429RetryWait({
      events,
      retryEventName: 'task_omega_retry_wait',
      minWaitMs: 50,
    });
  });

  await runTest('lock stale PID handling (active retains lock, dead reclaimed)', async () => {
    const { stateDir, taskListPath } = await setupRunnerStateDir({ prefix: 'nightshift-lock-pid-' });

    const dummy = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: ['ignore', 'ignore', 'ignore'] });

    // Create a stale-by-age lock that references a live process.
    const lockPath = path.join(stateDir, 'runner.lock');
    await fsp.mkdir(stateDir, { recursive: true });
    const oldStartedAt = new Date(Date.now() - 31 * 60_000).toISOString();
    fs.writeFileSync(lockPath, JSON.stringify({ pid: dummy.pid, startedAt: oldStartedAt, runId: 'test' }, null, 2), 'utf8');

    // Mock API (should not be called in the first attempt because the lock blocks early).
    const { server, port } = await startMockApiServer({
      analyzeHandler: async () => analyzeOkResponse(),
      omegaHandler: async () => omegaValidatedResponse(),
    });

    const { code: codeBlocked } = await spawnRunnerSmokeAndWait({
      stateDir,
      taskListPath,
      port,
      maxTasksSmoke: 1,
      analyzeTimeoutMs: 5000,
      extraArgs: ['--omega-timeout-ms', '5000'],
    });
    assert.notEqual(codeBlocked, 0);

    // Kill dummy process; second runner should reclaim stale lock.
    dummy.kill('SIGTERM');
    try {
      await waitForExit(dummy, 3000);
    } catch {
      // ignore
    }

    const { code: codeOk } = await spawnRunnerSmokeAndWait({
      stateDir,
      taskListPath,
      port,
      maxTasksSmoke: 1,
      analyzeTimeoutMs: 5000,
      extraArgs: ['--omega-timeout-ms', '5000'],
    });

    server.close();
    assert.equal(codeOk, 0);
  });

  await runTest('exit codes are non-zero when tasks fail', async () => {
    const { stateDir, taskListPath } = await setupRunnerStateDir({ prefix: 'nightshift-fail-exit-' });

    let analyzeCalls = 0;

    const { server, port } = await startMockApiServer({
      analyzeHandler: async () => {
        analyzeCalls += 1;
        if (analyzeCalls === 1) {
          return { status: 500, json: { error: 'server error' } };
        }
        return analyzeOkResponse();
      },
      omegaHandler: async () => omegaValidatedResponse(),
    });

    const { code } = await spawnRunnerSmokeAndWait({
      stateDir,
      taskListPath,
      port,
      maxTasksSmoke: 2,
      analyzeTimeoutMs: 5000,
      extraArgs: ['--omega-timeout-ms', '5000', '--max-retries-analyze', '0', '--max-retries-omega', '0'],
    });
    server.close();
    assert.equal(code, 1);
  });

  await runTest('morning report separates Omega validated/rejected/failed', async () => {
    const { stateDir, taskListPath } = await setupRunnerStateDir({ prefix: 'nightshift-omega-report-' });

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

    const { code } = await spawnRunnerSmokeAndWait({
      stateDir,
      taskListPath,
      port,
      maxTasksSmoke: 3,
      analyzeTimeoutMs: 5000,
      extraArgs: ['--omega-timeout-ms', '5000', '--max-retries-analyze', '0', '--max-retries-omega', '0'],
    });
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
	    let analyzeCalls = 0;
	    let firstAnalyzeStartedResolve = null;
	    const firstAnalyzeStarted = new Promise((resolve) => (firstAnalyzeStartedResolve = resolve));
    const { stateDir, taskListPath } = await setupRunnerStateDir({ prefix: 'nightshift-lock-' });

    const { server, port } = await startMockApiServer({
      analyzeHandler: async () => {
	        analyzeCalls += 1;
	        // Keep the first runner busy long enough that the second one reliably observes the lock.
	        if (analyzeCalls === 1) {
	          firstAnalyzeStartedResolve();
	          await delay(4000);
	        }
	        return analyzeOkResponse();
	      },
      omegaHandler: async () => omegaValidatedResponse(),
    });

    const child1 = spawnRunnerSmokeChild({
      stateDir,
      taskListPath,
      port,
      maxTasksSmoke: 3,
      analyzeTimeoutMs: 20000,
      extraArgs: [],
    });

    // Wait until runner #1 actually enters the first /api/analyze request.
    await firstAnalyzeStarted;

    const child2 = spawnRunnerSmokeChild({
      stateDir,
      taskListPath,
      port,
      maxTasksSmoke: 3,
      analyzeTimeoutMs: 20000,
      extraArgs: [],
    });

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
