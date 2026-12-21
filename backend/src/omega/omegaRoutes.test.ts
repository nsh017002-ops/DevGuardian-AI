import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { createApp } from '../app';

function startServer(app: any) {
  return new Promise<{ baseUrl: string; close: () => Promise<void> }>((resolve) => {
    const server = http.createServer(app);
    server.listen(0, () => {
      const addr: any = server.address();
      assert.ok(addr && typeof addr === 'object');
      const port = addr.port as number;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise<void>((res) => {
            server.close(() => res());
          })
      });
    });
  });
}

type SpawnScenario =
  | {
      kind: 'success';
      exitCode: number;
      stdoutObj: any;
    }
  | {
      kind: 'malformed_json';
      exitCode: number;
      stdoutText: string;
    }
  | {
      kind: 'rejected_advisory';
      exitCode: number;
      stdoutObj: any;
    }
  | {
      kind: 'timeout';
    };

function makeSpawnStub(scenario: SpawnScenario) {
  const { PassThrough } = require('node:stream');

  return function spawnStub(_cmd: string, _args: string[]) {
    const stdout = new PassThrough();
    const stderr = new PassThrough();

    const events: Record<string, Array<(...args: any[]) => void>> = {};
    const on = (event: string, cb: (...args: any[]) => void) => {
      events[event] = events[event] ?? [];
      events[event].push(cb);
    };

    const child: any = {
      stdout,
      stderr,
      on,
      kill: () => {
        // no-op; tests rely on service timeout
      }
    };

    setImmediate(() => {
      if (scenario.kind === 'timeout') {
        // Do not emit close; the service's timeout should resolve.
        return;
      }

      if (scenario.kind === 'malformed_json') {
        stdout.write(scenario.stdoutText);
        stdout.end();
        events['close']?.forEach((fn) => fn(scenario.exitCode));
        return;
      }

      // success-ish
      const text = JSON.stringify(scenario.stdoutObj);
      stdout.write(text);
      stdout.end();
      events['close']?.forEach((fn) => fn(scenario.exitCode));
    });

    return child;
  };
}

test('GET /api/omega/status returns ok', async () => {
  const app = createApp();
  const { baseUrl, close } = await startServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/omega/status`);
    assert.equal(res.status, 200);
    const data: any = await res.json();
    assert.equal(data.status, 'ok');
  } finally {
    await close();
  }
});

test('POST /api/omega/advisories missing OMEGA_CLI_PATH returns unavailable', async () => {
  const original = process.env.OMEGA_CLI_PATH;
  delete process.env.OMEGA_CLI_PATH;

  const app = createApp();
  const { baseUrl, close } = await startServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/omega/advisories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceCode: 'try { Math.random(); } catch {}',
        language: 'typescript'
      })
    });
    assert.equal(res.status, 200);
    const data: any = await res.json();
    assert.equal(data.status, 'unavailable');
  } finally {
    if (original === undefined) delete process.env.OMEGA_CLI_PATH;
    else process.env.OMEGA_CLI_PATH = original;
    await close();
  }
});

test('POST /api/omega/advisories validates accepted advisory', async () => {
  const originalCli = process.env.OMEGA_CLI_PATH;
  const originalTimeout = process.env.OMEGA_ADVISORY_TIMEOUT_MS;

  process.env.OMEGA_CLI_PATH = 'omega-launch.cjs';
  process.env.OMEGA_ADVISORY_TIMEOUT_MS = '2000';

  const app = createApp();
  (app as any).locals.omegaCliSpawn = makeSpawnStub({
    kind: 'success',
    exitCode: 0,
    stdoutObj: {
      provider: 'chat-completions',
      workflow: 'devguardian-advisory-workflow',
      traceEvents: [],
      runStore: null,
      run: {
        status: 'succeeded',
        output: {
          content: JSON.stringify({
            advisories: [
              {
                findingId: 'DG-1',
                title: 'Empty catch block',
                explanation: 'x',
                severity: 'medium',
                recommendation: 'Handle errors appropriately in the catch block.',
                validationStatus: 'valid',
                limitations: 'ok'
              }
            ]
          })
        }
      }
    }
  });

  const { baseUrl, close } = await startServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/omega/advisories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceCode: 'try { Math.random(); } catch {}',
        language: 'typescript'
      })
    });
    assert.equal(res.status, 200);
    const data: any = await res.json();
    assert.equal(data.status, 'validated');
    assert.equal(Array.isArray(data.advisories), true);
  } finally {
    if (originalCli === undefined) delete process.env.OMEGA_CLI_PATH;
    else process.env.OMEGA_CLI_PATH = originalCli;

    if (originalTimeout === undefined) delete process.env.OMEGA_ADVISORY_TIMEOUT_MS;
    else process.env.OMEGA_ADVISORY_TIMEOUT_MS = originalTimeout;

    await close();
  }
});

test('POST /api/omega/advisories rejects malformed JSON', async () => {
  const originalCli = process.env.OMEGA_CLI_PATH;
  const originalTimeout = process.env.OMEGA_ADVISORY_TIMEOUT_MS;

  process.env.OMEGA_CLI_PATH = 'omega-launch.cjs';
  process.env.OMEGA_ADVISORY_TIMEOUT_MS = '2000';

  const app = createApp();
  (app as any).locals.omegaCliSpawn = makeSpawnStub({
    kind: 'malformed_json',
    exitCode: 0,
    stdoutText: '{ not json '
  });

  const { baseUrl, close } = await startServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/omega/advisories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceCode: 'try { Math.random(); } catch {}',
        language: 'typescript'
      })
    });
    assert.equal(res.status, 200);
    const data: any = await res.json();
    assert.equal(data.status, 'unavailable');
    assert.equal(data.errors[0].code, 'omega_malformed_json');
  } finally {
    if (originalCli === undefined) delete process.env.OMEGA_CLI_PATH;
    else process.env.OMEGA_CLI_PATH = originalCli;

    if (originalTimeout === undefined) delete process.env.OMEGA_ADVISORY_TIMEOUT_MS;
    else process.env.OMEGA_ADVISORY_TIMEOUT_MS = originalTimeout;

    await close();
  }
});

test('POST /api/omega/advisories rejects invalid advisory (C# recommendation)', async () => {
  const originalCli = process.env.OMEGA_CLI_PATH;
  const originalTimeout = process.env.OMEGA_ADVISORY_TIMEOUT_MS;

  process.env.OMEGA_CLI_PATH = 'omega-launch.cjs';
  process.env.OMEGA_ADVISORY_TIMEOUT_MS = '2000';

  const app = createApp();
  (app as any).locals.omegaCliSpawn = makeSpawnStub({
    kind: 'rejected_advisory',
    exitCode: 0,
    stdoutObj: {
      provider: 'chat-completions',
      workflow: 'devguardian-advisory-workflow',
      traceEvents: [],
      runStore: null,
      run: {
        status: 'succeeded',
        output: {
          content: JSON.stringify({
            advisories: [
              {
                findingId: 'DG-1',
                title: 'Empty catch block',
                explanation: 'x',
                severity: 'medium',
                recommendation:
                  'namespace MyApp { public class A { void M() { System.Console.WriteLine("x"); } } }',
                validationStatus: 'valid',
                limitations: 'ok'
              }
            ]
          })
        }
      }
    }
  });

  const { baseUrl, close } = await startServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/omega/advisories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceCode: 'try { Math.random(); } catch {}',
        language: 'typescript'
      })
    });
    assert.equal(res.status, 200);
    const data: any = await res.json();
    assert.equal(data.status, 'rejected');
    assert.equal(data.errors[0].code, 'output_recommendation_non_js_ts');
  } finally {
    if (originalCli === undefined) delete process.env.OMEGA_CLI_PATH;
    else process.env.OMEGA_CLI_PATH = originalCli;

    if (originalTimeout === undefined) delete process.env.OMEGA_ADVISORY_TIMEOUT_MS;
    else process.env.OMEGA_ADVISORY_TIMEOUT_MS = originalTimeout;

    await close();
  }
});

test('POST /api/omega/advisories times out', async () => {
  const originalCli = process.env.OMEGA_CLI_PATH;
  const originalTimeout = process.env.OMEGA_ADVISORY_TIMEOUT_MS;

  process.env.OMEGA_CLI_PATH = 'omega-launch.cjs';
  process.env.OMEGA_ADVISORY_TIMEOUT_MS = '50';

  const app = createApp();
  (app as any).locals.omegaCliSpawn = makeSpawnStub({ kind: 'timeout' });

  const { baseUrl, close } = await startServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/omega/advisories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceCode: 'try { Math.random(); } catch {}',
        language: 'typescript'
      })
    });
    assert.equal(res.status, 200);
    const data: any = await res.json();
    assert.equal(data.status, 'unavailable');
    assert.equal(data.errors[0].code, 'omega_timeout');
  } finally {
    if (originalCli === undefined) delete process.env.OMEGA_CLI_PATH;
    else process.env.OMEGA_CLI_PATH = originalCli;

    if (originalTimeout === undefined) delete process.env.OMEGA_ADVISORY_TIMEOUT_MS;
    else process.env.OMEGA_ADVISORY_TIMEOUT_MS = originalTimeout;

    await close();
  }
});

test('POST /api/omega/advisories rejects oversized output', async () => {
  const originalCli = process.env.OMEGA_CLI_PATH;
  const originalTimeout = process.env.OMEGA_ADVISORY_TIMEOUT_MS;
  const originalMax = process.env.OMEGA_ADVISORY_MAX_OUTPUT_CHARS;

  process.env.OMEGA_CLI_PATH = 'omega-launch.cjs';
  process.env.OMEGA_ADVISORY_TIMEOUT_MS = '2000';
  process.env.OMEGA_ADVISORY_MAX_OUTPUT_CHARS = '50';

  const hugeContent = JSON.stringify({
    advisories: [
      {
        findingId: 'DG-1',
        title: 'Empty catch block',
        explanation: 'x',
        severity: 'medium',
        recommendation: 'x'.repeat(200),
        validationStatus: 'valid',
        limitations: 'ok'
      }
    ]
  });

  const app = createApp();
  (app as any).locals.omegaCliSpawn = makeSpawnStub({
    kind: 'success',
    exitCode: 0,
    stdoutObj: {
      provider: 'chat-completions',
      workflow: 'devguardian-advisory-workflow',
      traceEvents: [],
      runStore: null,
      run: {
        status: 'succeeded',
        output: {
          content: hugeContent
        }
      }
    }
  });

  const { baseUrl, close } = await startServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/omega/advisories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceCode: 'try { Math.random(); } catch {}',
        language: 'typescript'
      })
    });
    assert.equal(res.status, 200);
    const data: any = await res.json();
    assert.equal(data.status, 'unavailable');
    assert.equal(data.errors[0].code, 'output_too_large');
  } finally {
    if (originalCli === undefined) delete process.env.OMEGA_CLI_PATH;
    else process.env.OMEGA_CLI_PATH = originalCli;

    if (originalTimeout === undefined) delete process.env.OMEGA_ADVISORY_TIMEOUT_MS;
    else process.env.OMEGA_ADVISORY_TIMEOUT_MS = originalTimeout;

    if (originalMax === undefined) delete process.env.OMEGA_ADVISORY_MAX_OUTPUT_CHARS;
    else process.env.OMEGA_ADVISORY_MAX_OUTPUT_CHARS = originalMax;

    await close();
  }
});


test('Omega rejects client-supplied findings', async () => {
  const { baseUrl, close } = await startServer(createApp());
  try {
    const res = await fetch(`${baseUrl}/api/omega/advisories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sanitizedFindings: [{ findingId: 'FAKE', severity: 'high' }]
      })
    });
    assert.equal(res.status, 400);
  } finally {
    await close();
  }
});

test('Omega rejects unsupported language', async () => {
  const { baseUrl, close } = await startServer(createApp());
  try {
    const res = await fetch(`${baseUrl}/api/omega/advisories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceCode: 'print("hello")',
        language: 'python'
      })
    });
    assert.equal(res.status, 400);
  } finally {
    await close();
  }
});

test('Omega rejects invalid source syntax', async () => {
  const { baseUrl, close } = await startServer(createApp());
  try {
    const res = await fetch(`${baseUrl}/api/omega/advisories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceCode: 'const x = ;',
        language: 'typescript'
      })
    });
    assert.equal(res.status, 422);
  } finally {
    await close();
  }
});

test('Omega returns empty advisories for clean code', async () => {
  const { baseUrl, close } = await startServer(createApp());
  try {
    const res = await fetch(`${baseUrl}/api/omega/advisories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceCode: 'function add(a: number, b: number) { return a + b; }',
        language: 'typescript'
      })
    });
    assert.equal(res.status, 200);
    const data: any = await res.json();
    assert.equal(data.status, 'validated');
    assert.deepEqual(data.advisories, []);
  } finally {
    await close();
  }
});

const retryTestAdvisory = {
  findingId: 'DG-1',
  title: 'BUG-EMPTY-CATCH',
  explanation: 'An empty catch block may silently ignore errors.',
  severity: 'medium',
  recommendation: 'Handle errors appropriately in the catch block.',
  validationStatus: 'valid',
  limitations: 'Human review required.'
};

function advisoryScenario(advisories: any[]): SpawnScenario {
  return {
    kind: 'success',
    exitCode: 0,
    stdoutObj: {
      run: {
        status: 'succeeded',
        output: {
          content: JSON.stringify({ advisories })
        }
      }
    }
  };
}

async function runRetryTest(scenarios: SpawnScenario[]) {
  const originalCli = process.env.OMEGA_CLI_PATH;
  const originalTimeout = process.env.OMEGA_ADVISORY_TIMEOUT_MS;

  process.env.OMEGA_CLI_PATH = 'omega-launch.cjs';
  process.env.OMEGA_ADVISORY_TIMEOUT_MS = '120000';

  let calls = 0;
  const capturedArgs: string[][] = [];

  const app = createApp();

  app.locals.omegaCliSpawn = (cmd: string, args: string[]) => {
    capturedArgs.push([...args]);

    const scenario = scenarios[calls];
    calls++;

    if (!scenario) {
      throw new Error('Unexpected extra Omega attempt');
    }

    return makeSpawnStub(scenario)(cmd, args);
  };

  const { baseUrl, close } = await startServer(app);

  try {
    const res = await fetch(`${baseUrl}/api/omega/advisories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceCode: 'try { Math.random(); } catch {} // PRIVATE_TEST_MARKER',
        language: 'typescript'
      })
    });

    assert.equal(res.status, 200);

    const data: any = await res.json();

    return { data, calls, capturedArgs };
  } finally {
    if (originalCli === undefined) delete process.env.OMEGA_CLI_PATH;
    else process.env.OMEGA_CLI_PATH = originalCli;

    if (originalTimeout === undefined) {
      delete process.env.OMEGA_ADVISORY_TIMEOUT_MS;
    } else {
      process.env.OMEGA_ADVISORY_TIMEOUT_MS = originalTimeout;
    }

    await close();
  }
}

test('Omega retries once when advisories are missing', async () => {
  const result = await runRetryTest([
    advisoryScenario([]),
    advisoryScenario([retryTestAdvisory])
  ]);

  assert.equal(result.calls, 2);
  assert.equal(result.data.status, 'validated');
  assert.equal(result.data.advisories.length, 1);
});

test('Omega stops after two incomplete attempts', async () => {
  const result = await runRetryTest([
    advisoryScenario([]),
    advisoryScenario([])
  ]);

  assert.equal(result.calls, 2);
  assert.equal(result.data.status, 'rejected');

  assert.ok(
    result.data.errors.some(
      (error: any) => error.code === 'output_missing_advisories'
    )
  );
});

test('Omega does not retry invalid recommendations', async () => {
  const result = await runRetryTest([
    advisoryScenario([
      {
        ...retryTestAdvisory,
        validationStatus: 'invalid'
      }
    ])
  ]);

  assert.equal(result.calls, 1);
  assert.equal(result.data.status, 'rejected');
});

test('Omega CLI receives only allowlisted finding metadata', async () => {
  const result = await runRetryTest([
    advisoryScenario([retryTestAdvisory])
  ]);

  assert.equal(result.calls, 1);
  assert.equal(result.data.status, 'validated');

  const args = result.capturedArgs[0];
  const index = args.indexOf('--input-json');

  assert.ok(index >= 0);

  const payload = JSON.parse(args[index + 1]);

  assert.deepEqual(payload, {
    sanitizedFindings: [
      {
        findingId: 'DG-1',
        language: 'typescript',
        severity: 'medium',
        title: 'BUG-EMPTY-CATCH',
        explanation: 'An empty catch block may silently ignore errors.'
      }
    ]
  });

  assert.ok(!JSON.stringify(payload).includes('PRIVATE_TEST_MARKER'));
  assert.ok(!JSON.stringify(payload).includes('Math.random'));
  assert.ok(!JSON.stringify(payload).includes('filename'));
});
