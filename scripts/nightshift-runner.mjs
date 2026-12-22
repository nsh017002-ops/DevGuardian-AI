#!/usr/bin/env node

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

// ---------- Configuration / defaults ----------

const DEFAULT_API_BASE = 'http://localhost:5000';
const DEFAULT_STATE_DIR = path.resolve(process.cwd(), '.nightshift', 'nightshift-runner');

const DEFAULT_ANALYZE_TIMEOUT_MS = 60_000;
const DEFAULT_OMEGA_TIMEOUT_MS = 120_000;

const DEFAULT_MAX_RETRIES_ANALYZE = 2; // bounded retries
const DEFAULT_MAX_RETRIES_OMEGA = 2; // bounded retries

// Backoff (bounded) for retry waits (does not count as active work).
const RETRY_BASE_BACKOFF_MS = 500;
const RETRY_MAX_BACKOFF_MS = 10_000;
const RETRY_JITTER_MS = 250;

const OMEGA_BUSY_BASE_BACKOFF_MS = 1000;
const OMEGA_BUSY_MAX_BACKOFF_MS = 15_000;

// Omega route internally re-analyses, but we decide whether to call it
// based on whether supported ruleIds exist in `analysis.ruleFindings`.
const SUPPORTED_OMEGA_RULE_IDS = new Set([
  'BUG-UNREACHABLE-CODE',
  'BUG-EMPTY-CATCH',
  'BUG-DUPLICATE-SWITCH-CASE',
  'BUG-SUSPICIOUS-ASSIGNMENT-IN-CONDITION',
  'BUG-SWITCH-FALLTHROUGH',
  'BUG-SUSPICIOUS-EQUALITY-COMPARISON',
  'BUG-DUPLICATE-DECLARATION',
  'BUG-UNUSED-VARIABLE',
  'SEC-HARDCODED-CREDENTIALS',
  'SEC-UNSAFE-DYNAMIC-CODE',
  'SEC-INSECURE-CRYPTO-ALGORITHM',
  'SEC-UNSAFE-HTML-INSERTION',
  'SEC-SENSITIVE-INFO-IN-LOGS',
]);

const RUNNER_VERSION = '1.0.0';

// ---------- CLI parsing ----------

function parseArgs(argv) {
  const args = {
    mode: 'full',
    apiBase: DEFAULT_API_BASE,
    stateDir: DEFAULT_STATE_DIR,
    maxTasksSmoke: 3,
    analyzeTimeoutMs: DEFAULT_ANALYZE_TIMEOUT_MS,
    omegaTimeoutMs: DEFAULT_OMEGA_TIMEOUT_MS,
    aiTimeoutMs: 390_000,
    maxRetriesAnalyze: DEFAULT_MAX_RETRIES_ANALYZE,
    maxRetriesOmega: DEFAULT_MAX_RETRIES_OMEGA,
    maxRetriesAi: DEFAULT_MAX_RETRIES_OMEGA,
    taskListPath: null,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--smoke') args.mode = 'smoke';
    else if (a === '--full') args.mode = 'full';
    else if (a === '--api-base') args.apiBase = argv[++i];
    else if (a === '--state-dir') args.stateDir = path.resolve(argv[++i]);
    else if (a === '--max-tasks-smoke') args.maxTasksSmoke = Number(argv[++i]);
    else if (a === '--analyze-timeout-ms') args.analyzeTimeoutMs = Number(argv[++i]);
    else if (a === '--omega-timeout-ms') args.omegaTimeoutMs = Number(argv[++i]);
    else if (a === '--max-retries-analyze') args.maxRetriesAnalyze = Number(argv[++i]);
    else if (a === '--max-retries-omega') args.maxRetriesOmega = Number(argv[++i]);
    else if (a === '--task-list') args.taskListPath = path.resolve(argv[++i]);
    else if (a === '--help' || a === '-h') {
      printHelpAndExit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }

  if (!Number.isFinite(args.maxTasksSmoke) || args.maxTasksSmoke < 1) {
    throw new Error('--max-tasks-smoke must be >= 1');
  }
  if (!Number.isFinite(args.analyzeTimeoutMs) || args.analyzeTimeoutMs < 1000) {
    throw new Error('--analyze-timeout-ms must be >= 1000');
  }
  if (!Number.isFinite(args.omegaTimeoutMs) || args.omegaTimeoutMs < 1000) {
    throw new Error('--omega-timeout-ms must be >= 1000');
  }

  if (args.taskListPath) {
    if (!fs.existsSync(args.taskListPath)) {
      throw new Error(`--task-list file not found: ${args.taskListPath}`);
    }
  }

  return args;
}

function printHelpAndExit(code) {
  const help = `NightShift runner (DevGuardian-AI)

Usage:
  node scripts/nightshift-runner.mjs [--full|--smoke]

Options:
  --api-base <url>              API base (default: ${DEFAULT_API_BASE})
  --state-dir <path>           State/log directory (default: .nightshift/nightshift-runner)
  --max-tasks-smoke <n>        Smoke mode limit (default: 3)
  --analyze-timeout-ms <ms>    Per-file /api/analyze timeout (default: 60000)
  --omega-timeout-ms <ms>      Per-file /api/omega/advisories timeout (default: 120000)
  --max-retries-analyze <n>    Retries after failures for /api/analyze (default: 1)
  --max-retries-omega <n>      Retries after failures for /api/omega/advisories (default: 2)
  --task-list <path>          JSON file with an array of relative file paths to process (deterministic)

Examples:
  Smoke: node scripts/nightshift-runner.mjs --smoke
  Full:  node scripts/nightshift-runner.mjs --full
`;
  console.log(help);
  process.exit(code);
}

// ---------- Helpers ----------

function toIsoUtc(d = new Date()) {
  return d.toISOString();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeGitPath(p) {
  return p.replaceAll('\\', '/');
}

function isGeneratedOrBuildArtifact(relPath) {
  const s = relPath.toLowerCase();
  const tokens = [
    '/dist/',
    '/build/',
    '/coverage/',
    '/generated/',
    '/__generated__/',
    '/.next/',
    '/node_modules/',
    '/build_output/',
    '/tmp/',
    '/out/',
  ];
  if (tokens.some((t) => s.includes(t))) return true;
  if (s.includes('.generated.')) return true;
  return false;
}

function isSecretOrEnvLike(relPath) {
  const base = path.basename(relPath).toLowerCase();
  const s = relPath.toLowerCase();
  if (base.startsWith('.env') || s.includes('/.env') || base.includes('env.')) return true;
  const tokens = ['secret', 'token', 'password', 'credential', 'privatekey', 'api_key', 'apikey'];
  return tokens.some((t) => s.includes(t) || base.includes(t));
}

function fileLanguageForRelPath(relPath) {
  const ext = path.extname(relPath).toLowerCase();
  if (ext === '.ts' || ext === '.tsx') return 'typescript';
  if (ext === '.js' || ext === '.jsx' || ext === '.mjs' || ext === '.cjs') return 'javascript';
  return null;
}

function isEligibleSourceFile(relPath) {
  if (relPath.endsWith('.d.ts')) return false;
  if (isGeneratedOrBuildArtifact(relPath)) return false;
  if (isSecretOrEnvLike(relPath)) return false;

  const lang = fileLanguageForRelPath(relPath);
  if (!lang) return false;

  // Exclude lockfiles etc.
  const base = path.basename(relPath).toLowerCase();
  if (base === 'package-lock.json' || base.endsWith('.lock')) return false;

  return true;
}

function taskCategoryForRelPath(relPath) {
  const s = relPath.toLowerCase();
  const isTest =
    s.includes('/__tests__/') ||
    s.includes('\\__tests__\\') ||
    s.endsWith('.test.ts') ||
    s.endsWith('.spec.ts') ||
    s.includes('/test/') ||
    s.includes('/tests/') ||
    s.includes('.test.') ||
    s.includes('.spec.');
  if (isTest) return 'test';
  if (s.startsWith('backend/src/') || s.startsWith('backend/')) return 'backend';
  if (s.startsWith('frontend/src/') || s.startsWith('frontend/')) return 'frontend';
  if (s.startsWith('omega-advisory/')) return 'omega-advisory';
  if (s.startsWith('scripts/')) return 'scripts';
  return 'source';
}

async function gitLsTrackedFiles() {
  // Deterministic: we sort afterwards.
  const { execFileSync } = await import('node:child_process');
  const out = execFileSync(
    'git',
    ['ls-files', 'backend', 'frontend', 'omega-advisory', 'scripts'],
    { cwd: process.cwd(), encoding: 'utf8' }
  );

  return out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map(normalizeGitPath);
}

function buildTaskQueueFromGitFiles({
  allTrackedFiles,
  tsxSupported,
  jsxSupported,
  restrictToOrderedList,
}) {
  const trackedSet = new Set(allTrackedFiles.map(normalizeGitPath));

  const orderedCandidates = (restrictToOrderedList ?? allTrackedFiles)
    .map(normalizeGitPath)
    .filter((p) => trackedSet.has(p));

  const includedUnsorted = orderedCandidates
    .filter(isEligibleSourceFile)
    .filter((relPath) => {
      const ext = path.extname(relPath).toLowerCase();
      if (ext === '.tsx' && !tsxSupported) return false;
      if (ext === '.jsx' && !jsxSupported) return false;
      return true;
    });

  const included = Array.isArray(restrictToOrderedList)
    ? includedUnsorted
    : includedUnsorted.sort((a, b) => a.localeCompare(b, 'en'));

  return included.map((relPath) => ({
    id: relPath,
    relPath,
    absPath: path.resolve(process.cwd(), relPath),
    language: fileLanguageForRelPath(relPath),
    category: taskCategoryForRelPath(relPath),
  }));
}

async function ensureDir(dirPath) {
  await fsp.mkdir(dirPath, { recursive: true });
}

async function atomicWriteJson(filePath, data) {
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  const json = JSON.stringify(data, null, 2);
  await fsp.writeFile(tmp, json, { encoding: 'utf8' });
  await fsp.rename(tmp, filePath);
}

async function readJsonIfExists(filePath) {
  try {
    const raw = await fsp.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return null;
    throw e;
  }
}

function formatMs(ms) {
  if (!Number.isFinite(ms)) return 'n/a';
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(2)}s`;
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  return `${m}m ${rem.toFixed(1)}s`;
}

function isAbortError(e) {
  const msg = String(e?.message ?? '');
  return e?.name === 'AbortError' || msg.toLowerCase().includes('aborted');
}

function defaultErrorSummary(err) {
  if (!err) return { message: 'Unknown error' };
  if (typeof err === 'string') return { message: err };
  if (err instanceof Error) return { message: err.message, name: err.name };
  return { message: String(err) };
}

function safeToString(x) {
  try {
    return typeof x === 'string' ? x : JSON.stringify(x);
  } catch {
    return String(x);
  }
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

async function verifyTsxJsxSupport({ apiBase, analyzeTimeoutMs, abortSignal, checkTsx, checkJsx }) {
  // Minimal snippets; backend is AST-only (no execution), but we still keep them tiny.
  checkTsx = checkTsx ?? true;
  checkJsx = checkJsx ?? true;

  const tsxPayload = {
    sourceCode: 'const x = <div />;\nexport default x;',
    filename: 'verify.tsx',
    language: 'typescript',
  };
  const jsxPayload = {
    sourceCode: 'const x = <div />;\nexport default x;',
    filename: 'verify.jsx',
    language: 'javascript',
  };

  async function check(payload) {
    const url = `${apiBase}/api/analyze`;
    const { res, body } = await fetchJsonWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      analyzeTimeoutMs,
      abortSignal
    );

    if (!res.ok) return false;
    if (body && Array.isArray(body.syntaxErrors)) return body.syntaxErrors.length === 0;
    // If server returns syntaxErrors or ruleFindings differently, be conservative.
    return true;
  }

  const tsxSupported = checkTsx ? await check(tsxPayload) : true;
  const jsxSupported = checkJsx ? await check(jsxPayload) : true;

  return { tsxSupported, jsxSupported };
}

async function fetchJsonWithTimeout(url, options, timeoutMs, abortSignal) {
  const controller = new AbortController();

  // Tie the request to both the timeout and any external abort signal.
  const onExternalAbort = () => {
    try {
      controller.abort(new Error('Aborted'));
    } catch {
      // ignore
    }
  };

  if (abortSignal) {
    if (abortSignal.aborted) onExternalAbort();
    else abortSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => controller.abort(new Error('Timeout')), timeoutMs);

  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const contentType = res.headers.get('content-type') ?? '';
    let body;
    if (contentType.includes('application/json')) {
      body = await res.json();
    } else {
      body = await res.text();
    }

    return { res, body };
  } finally {
    clearTimeout(timer);
    if (abortSignal) {
      try {
        abortSignal.removeEventListener('abort', onExternalAbort);
      } catch {
        // ignore
      }
    }
  }
}

function isRetryableHttpStatus(status) {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

function parseRetryAfterMs(value) {
  if (!value) return null;

  const trimmed = String(value).trim();

  // Retry-After can be HTTP-date or seconds.
  const asSeconds = Number.parseFloat(trimmed);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.max(0, Math.floor(asSeconds * 1000));
  }

  const asDate = Date.parse(trimmed);
  if (Number.isFinite(asDate)) {
    const ms = asDate - Date.now();
    return ms > 0 ? ms : 0;
  }

  return null;
}

function computeBackoffMs({ attemptIndex, baseMs, maxMs }) {
  // attemptIndex: 0 for first retry wait
  const exp = Math.pow(2, attemptIndex);
  const raw = baseMs * exp;
  // Deterministic jitter to keep tests stable.
  const jitter = ((attemptIndex + 1) * 137) % (RETRY_JITTER_MS + 1);
  const ms = raw + jitter;
  return Math.min(maxMs, Math.max(0, ms));
}

async function waitWithAbort(abortSignal, ms) {
  if (!ms || ms <= 0) return;
  if (!abortSignal) {
    await new Promise((r) => setTimeout(r, ms));
    return;
  }

  if (abortSignal.aborted) return;

  await new Promise((resolve) => {
    let t;

    const onAbort = () => {
      if (t) clearTimeout(t);
      abortSignal.removeEventListener('abort', onAbort);
      resolve();
    };

    t = setTimeout(() => {
      abortSignal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    abortSignal.addEventListener('abort', onAbort, { once: true });
  });
}

// ---------- Checkpointing + locking ----------

function initialState(queueOrder) {
  return {
    runnerVersion: RUNNER_VERSION,
    runId: null,
    startedAt: null,
    updatedAt: null,
    mode: null,
    apiBase: null,
    stateDir: null,
    queue: {
      createdAt: null,
      order: queueOrder,
    },
    tasks: {},
    stats: {
      elapsedMs: null,
      activeWorkMs: null,
      retryWaitMs: null,
      downtimeMs: null,
      continuousExecutionMs: null,
      completed: 0,
      failed: 0,
      interrupted: 0,
      pending: 0,
    },
    currentTaskId: null,
  };
}

function reconcileStateWithQueue(state, queueOrder, taskById) {
  // Keep task entries keyed by id. Do not delete completed tasks.
  const newOrderSet = new Set(queueOrder);
  if (!state.tasks) state.tasks = {};
  if (!state.queue || !Array.isArray(state.queue.order)) {
    state.queue = { createdAt: toIsoUtc(), order: queueOrder };
  } else {
    state.queue.order = queueOrder;
  }

  // Intentionally keep previously checkpointed tasks even if the queue expanded.
  // This preserves recovery history and prevents accidental loss of prior outcomes.

  // Initialize any missing tasks as pending; also fill defaults on existing tasks.
  for (const id of queueOrder) {
    if (!state.tasks[id]) {
      state.tasks[id] = {
        id,
        relPath: id,
        status: 'pending',
        attempts: 0,
        lastError: null,
        analysis: null,
        omega: null,
        ai: null,
        startedAt: null,
        finishedAt: null,
        durationMs: null,
        retryWaitMs: 0,
        contentHash: null,
        language: taskById?.get(id)?.language ?? 'typescript',
        category: taskById?.get(id)?.category ?? 'source',
      };
    } else {
      const existing = state.tasks[id];
      existing.retryWaitMs = existing.retryWaitMs ?? 0;
      existing.contentHash = existing.contentHash ?? null;
      existing.language = existing.language ?? (taskById?.get(id)?.language ?? 'typescript');
      existing.category = existing.category ?? (taskById?.get(id)?.category ?? 'source');
      existing.durationMs = existing.durationMs ?? null;
      existing.ai = existing.ai ?? null;

    }
  }

  // Convert in_progress to interrupted on restart.
  if (state.currentTaskId) {
    const t = state.tasks[state.currentTaskId];
    if (t && t.status === 'in_progress') {
      t.status = 'interrupted';
      t.lastError = { message: 'Interrupted during shutdown/restart' };
    }
  }

  for (const [id, t] of Object.entries(state.tasks)) {
    if (t.status === 'in_progress') {
      t.status = 'interrupted';
      t.lastError = t.lastError ?? { message: 'Interrupted during restart' };
    }
  }

  return state;
}

async function acquireLockOrExit(lockPath, { runId }) {
  await ensureDir(path.dirname(lockPath));

  const now = Date.now();
  while (true) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: toIsoUtc(), runId }, null, 2));
      fs.closeSync(fd);
      return;
    } catch (e) {
      if (e && e.code === 'EEXIST') {
        // Check staleness.
        try {
          const raw = fs.readFileSync(lockPath, 'utf8');
          const lock = JSON.parse(raw);
          const pid = lock?.pid;
          const startedAt = lock?.startedAt ? Date.parse(lock.startedAt) : null;
          const ageMs = startedAt ? now - startedAt : null;

          // If we can't parse the lock timestamp, treat it as active.
          if (ageMs == null) {
            console.error(`NightShift runner lock at ${lockPath} is unreadable/stale timestamp`);
            process.exit(2);
          }

          const staleByAge = ageMs != null && ageMs > 30 * 60_000; // 30m

          // Verify owner PID (best-effort; EPERM means “alive but inaccessible”).
          let pidAlive = false;
          if (typeof pid === 'number' && pid > 0) {
            try {
              process.kill(pid, 0);
              pidAlive = true;
            } catch (err) {
              const code = err && typeof err === 'object' ? err.code : undefined;
              if (code === 'ESRCH') pidAlive = false;
              else if (code === 'EPERM') pidAlive = true;
              else pidAlive = true;
            }
          }

          // Only reclaim when stale-by-age *and* the owner PID is not alive.
          if (staleByAge && !pidAlive) {
            try {
              fs.unlinkSync(lockPath);
            } catch {
              // ignore
            }
            continue;
          }

          // Active lock: block.
          console.error(`NightShift runner already running (lock at ${lockPath}). pid=${pid ?? 'unknown'}`);
          process.exit(2);
        } catch {
          // Can't read lock; treat as blocking.
          console.error(`NightShift runner lock exists at ${lockPath}; cannot acquire.`);
          process.exit(2);
        }
      } else {
        throw e;
      }

      // Avoid hot loop.
      await sleep(100);
      continue;
    }
  }
}

function releaseLock(lockPath) {
  try {
    fs.unlinkSync(lockPath);
  } catch {
    // ignore
  }
}

// ---------- Logging ----------

function makeJsonlWriter(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const stream = fs.createWriteStream(filePath, { flags: 'a', encoding: 'utf8' });

  function write(obj) {
    stream.write(JSON.stringify(obj) + '\n');
  }

  const close = () => new Promise((resolve) => stream.end(resolve));
  return { write, close };
}

// ---------- API calls ----------

async function aiSuggestions({
  apiBase,
  filename,
  language,
  sourceCode,
  timeoutMs,
  maxRetries,
  onAttempt,
  onRetry,
  abortSignal,
}) {
  const url = `${apiBase}/api/ai/suggestions`;

  let totalActiveWorkMs = 0;
  let totalWaitMs = 0;
  let lastHttpStatus = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const attemptNo = attempt + 1;
    onAttempt?.(attemptNo);

    const requestStarted = Date.now();
    try {
      const { res, body } = await fetchJsonWithTimeout(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceCode,
            filename,
            language,
          }),
        },
        timeoutMs,
        abortSignal
      );

      const activeMs = Date.now() - requestStarted;
      totalActiveWorkMs += activeMs;
      lastHttpStatus = res.status;

      if (!res.ok) {
        const retryable = attempt < maxRetries && isRetryableHttpStatus(res.status);
        if (retryable) {
          let waitMs = null;
          if (res.status === 429) {
            const retryAfter = parseRetryAfterMs(res.headers.get('retry-after'));
            waitMs = retryAfter ?? computeBackoffMs({
              attemptIndex: attempt,
              baseMs: OMEGA_BUSY_BASE_BACKOFF_MS,
              maxMs: OMEGA_BUSY_MAX_BACKOFF_MS,
            });
          } else {
            waitMs = computeBackoffMs({
              attemptIndex: attempt,
              baseMs: RETRY_BASE_BACKOFF_MS,
              maxMs: RETRY_MAX_BACKOFF_MS,
            });
          }

          totalWaitMs += waitMs;
          onRetry?.({
            attemptNo,
            nextAttemptNo: attemptNo + 1,
            httpStatus: res.status,
            reason: `HTTP ${res.status}`,
            waitMs,
          });

          await waitWithAbort(abortSignal, waitMs);
          continue;
        }

        return {
          ok: false,
          activeWorkMs: totalActiveWorkMs,
          waitMs: totalWaitMs,
          httpStatus: res.status,
          error: body,
        };
      }

      return {
        ok: true,
        activeWorkMs: totalActiveWorkMs,
        waitMs: totalWaitMs,
        httpStatus: res.status,
        data: body,
      };
    } catch (e) {
      const activeMs = Date.now() - requestStarted;
      totalActiveWorkMs += activeMs;

      const retryable = attempt < maxRetries && (
        isAbortError(e) ||
        String(e?.message ?? '').toLowerCase().includes('fetch') ||
        String(e?.message ?? '').toLowerCase().includes('network')
      );

      if (retryable) {
        const waitMs = computeBackoffMs({
          attemptIndex: attempt,
          baseMs: RETRY_BASE_BACKOFF_MS,
          maxMs: RETRY_MAX_BACKOFF_MS,
        });

        totalWaitMs += waitMs;
        onRetry?.({
          attemptNo,
          nextAttemptNo: attemptNo + 1,
          httpStatus: lastHttpStatus,
          reason: defaultErrorSummary(e).message,
          waitMs,
        });

        await waitWithAbort(abortSignal, waitMs);
        continue;
      }

      return {
        ok: false,
        activeWorkMs: totalActiveWorkMs,
        waitMs: totalWaitMs,
        httpStatus: null,
        error: defaultErrorSummary(e),
      };
    }
  }

  return {
    ok: false,
    activeWorkMs: totalActiveWorkMs,
    waitMs: totalWaitMs,
    httpStatus: lastHttpStatus,
    error: { message: 'ai suggestions retries exhausted' },
  };
}

async function analyzeSource({
  apiBase,
  filename,
  language,
  sourceCode,
  timeoutMs,
  maxRetries,
  onAttempt,
  onRetry,
  abortSignal,
}) {
  const url = `${apiBase}/api/analyze`;

  let totalActiveWorkMs = 0;
  let totalWaitMs = 0;
  let lastHttpStatus = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const attemptNo = attempt + 1;
    onAttempt?.(attemptNo);

    const requestStarted = Date.now();
    try {
      const { res, body } = await fetchJsonWithTimeout(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sourceCode, filename, language }),
        },
        timeoutMs,
        abortSignal
      );

      const activeMs = Date.now() - requestStarted;
      totalActiveWorkMs += activeMs;
      lastHttpStatus = res.status;

      if (!res.ok) {
        const retryable = isRetryableHttpStatus(res.status) && attempt < maxRetries;
        if (retryable) {
          const waitMs = computeBackoffMs({
            attemptIndex: attempt,
            baseMs: RETRY_BASE_BACKOFF_MS,
            maxMs: RETRY_MAX_BACKOFF_MS,
          });

          totalWaitMs += waitMs;
          onRetry?.({
            attemptNo,
            nextAttemptNo: attemptNo + 1,
            httpStatus: res.status,
            reason: `HTTP ${res.status}`,
            waitMs,
          });

          await waitWithAbort(abortSignal, waitMs);
          continue;
        }

        return {
          ok: false,
          activeWorkMs: totalActiveWorkMs,
          waitMs: totalWaitMs,
          httpStatus: res.status,
          error: body,
        };
      }

      return {
        ok: true,
        activeWorkMs: totalActiveWorkMs,
        waitMs: totalWaitMs,
        httpStatus: res.status,
        data: body,
      };
    } catch (e) {
      const activeMs = Date.now() - requestStarted;
      totalActiveWorkMs += activeMs;

      const retryable = attempt < maxRetries && (
        isAbortError(e) ||
        String(e?.message ?? '').toLowerCase().includes('fetch') ||
        String(e?.message ?? '').toLowerCase().includes('network')
      );

      if (retryable) {
        const waitMs = computeBackoffMs({
          attemptIndex: attempt,
          baseMs: RETRY_BASE_BACKOFF_MS,
          maxMs: RETRY_MAX_BACKOFF_MS,
        });

        totalWaitMs += waitMs;
        onRetry?.({
          attemptNo,
          nextAttemptNo: attemptNo + 1,
          httpStatus: lastHttpStatus,
          reason: defaultErrorSummary(e).message,
          waitMs,
        });

        await waitWithAbort(abortSignal, waitMs);
        continue;
      }

      return {
        ok: false,
        activeWorkMs: totalActiveWorkMs,
        waitMs: totalWaitMs,
        httpStatus: null,
        error: defaultErrorSummary(e),
      };
    }
  }

  return {
    ok: false,
    activeWorkMs: totalActiveWorkMs,
    waitMs: totalWaitMs,
    httpStatus: lastHttpStatus,
    error: { message: 'analyze retries exhausted' },
  };
}

async function omegaAdvisories({
  apiBase,
  language,
  sourceCode,
  timeoutMs,
  maxRetries,
  onAttempt,
  onRetry,
  abortSignal,
}) {
  const url = `${apiBase}/api/omega/advisories`;

  let totalActiveWorkMs = 0;
  let totalWaitMs = 0;
  let lastHttpStatus = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const attemptNo = attempt + 1;
    onAttempt?.(attemptNo);

    const requestStarted = Date.now();
    try {
      const { res, body } = await fetchJsonWithTimeout(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sourceCode, language }),
        },
        timeoutMs,
        abortSignal
      );

      const activeMs = Date.now() - requestStarted;
      totalActiveWorkMs += activeMs;
      lastHttpStatus = res.status;

      if (!res.ok) {
        const retryable = attempt < maxRetries && (res.status === 408 || res.status === 429 || (res.status >= 500 && res.status <= 599));
        if (retryable) {
          let waitMs = null;

          if (res.status === 429) {
            // Respect Retry-After when available.
            const retryAfter = parseRetryAfterMs(res.headers.get('retry-after'));
            if (retryAfter != null) {
              waitMs = retryAfter;
            } else {
              waitMs = computeBackoffMs({
                attemptIndex: attempt,
                baseMs: OMEGA_BUSY_BASE_BACKOFF_MS,
                maxMs: OMEGA_BUSY_MAX_BACKOFF_MS,
              });
            }
          } else {
            waitMs = computeBackoffMs({
              attemptIndex: attempt,
              baseMs: RETRY_BASE_BACKOFF_MS,
              maxMs: RETRY_MAX_BACKOFF_MS,
            });
          }

          totalWaitMs += waitMs;
          onRetry?.({
            attemptNo,
            nextAttemptNo: attemptNo + 1,
            httpStatus: res.status,
            reason: `HTTP ${res.status}`,
            waitMs,
          });

          await waitWithAbort(abortSignal, waitMs);
          continue;
        }

        return {
          ok: false,
          activeWorkMs: totalActiveWorkMs,
          waitMs: totalWaitMs,
          httpStatus: res.status,
          error: body,
        };
      }

      return {
        ok: true,
        activeWorkMs: totalActiveWorkMs,
        waitMs: totalWaitMs,
        httpStatus: res.status,
        data: body,
      };
    } catch (e) {
      const activeMs = Date.now() - requestStarted;
      totalActiveWorkMs += activeMs;

      const retryable = attempt < maxRetries && (
        isAbortError(e) ||
        String(e?.message ?? '').toLowerCase().includes('fetch') ||
        String(e?.message ?? '').toLowerCase().includes('network')
      );

      if (retryable) {
        const waitMs = computeBackoffMs({
          attemptIndex: attempt,
          baseMs: RETRY_BASE_BACKOFF_MS,
          maxMs: RETRY_MAX_BACKOFF_MS,
        });

        totalWaitMs += waitMs;
        onRetry?.({
          attemptNo,
          nextAttemptNo: attemptNo + 1,
          httpStatus: lastHttpStatus,
          reason: defaultErrorSummary(e).message,
          waitMs,
        });

        await waitWithAbort(abortSignal, waitMs);
        continue;
      }

      return {
        ok: false,
        activeWorkMs: totalActiveWorkMs,
        waitMs: totalWaitMs,
        httpStatus: null,
        error: defaultErrorSummary(e),
      };
    }
  }

  return {
    ok: false,
    activeWorkMs: totalActiveWorkMs,
    waitMs: totalWaitMs,
    httpStatus: lastHttpStatus,
    error: { message: 'omega retries exhausted' },
  };
}

// ---------- Report generation ----------

function computeStatsFromState(state) {
  let completed = 0;
  let failed = 0;
  let interrupted = 0;
  let pending = 0;

  for (const t of Object.values(state.tasks)) {
    switch (t.status) {
      case 'completed':
        completed += 1;
        break;
      case 'failed':
        failed += 1;
        break;
      case 'interrupted':
        interrupted += 1;
        break;
      case 'pending':
      default:
        pending += 1;
        break;
    }
  }

  return { completed, failed, interrupted, pending, total: completed + failed + interrupted + pending };
}

function writeMorningReports({ state, outDir, runId }) {
  const stats = computeStatsFromState(state);
  const endedAt = toIsoUtc();
  const elapsedMs = state.stats.elapsedMs ?? null;
  const activeWorkMs = state.stats.activeWorkMs ?? null;

  let omegaValidated = 0;
  let omegaRejected = 0;
  let omegaFailed = 0;
  for (const t of Object.values(state.tasks)) {
    if (!t.omega) continue;

    if (!t.omega.ok) {
      omegaFailed += 1;
      continue;
    }

    const s = t.omega.apiResult?.status;
    if (s === 'validated') omegaValidated += 1;
    else if (s === 'rejected') omegaRejected += 1;
    else omegaFailed += 1;
  }

  const reportJson = {
    runId,
    runnerVersion: state.runnerVersion,
    mode: state.mode,
    apiBase: state.apiBase,
    startedAt: state.startedAt,
    endedAt,
    elapsedMs,
    activeWorkMs,
    stats,
    generatedAt: endedAt,
    omegaOutcomes: { validated: omegaValidated, rejected: omegaRejected, failed: omegaFailed },
    // Per task (no raw source code): only outcomes and advisory info.
    tasks: Object.fromEntries(
      Object.entries(state.tasks)
        .sort((a, b) => a[0].localeCompare(b[0], 'en'))
        .map(([id, t]) => [id, {
          status: t.status,
          attempts: t.attempts,
          lastError: t.lastError,
          durationMs: t.durationMs,
          startedAt: t.startedAt,
          finishedAt: t.finishedAt,
          analysis: t.analysis,
          omega: t.omega,
        }])
    ),
  };

  const date = endedAt.slice(0, 10);
  const jsonPath = path.join(outDir, `morning-report-${date}.json`);
  const mdPath = path.join(outDir, `morning-report-${date}.md`);

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(jsonPath, JSON.stringify(reportJson, null, 2), 'utf8');

  const mdLines = [];
  mdLines.push(`# DevGuardian-AI NightShift Morning Report`);
  mdLines.push('');
  mdLines.push('- RunId: `' + runId + '`');
  mdLines.push(`- Mode: **${state.mode}**`);
  mdLines.push(`- Started (UTC): ${state.startedAt}`);
  mdLines.push(`- Ended (UTC): ${endedAt}`);
  mdLines.push(`- Elapsed wall time: **${formatMs(elapsedMs ?? NaN)}**`);
  mdLines.push(`- Active work time: **${formatMs(activeWorkMs ?? NaN)}**`);
  mdLines.push('');
  mdLines.push('## Task summary');
  mdLines.push('');
  mdLines.push('| Total | Completed | Failed | Interrupted | Pending |');
  mdLines.push('|---:|---:|---:|---:|---:|');
  mdLines.push(`| ${stats.total} | ${stats.completed} | ${stats.failed} | ${stats.interrupted} | ${stats.pending} |`);
  mdLines.push('');

  const failedTasks = Object.entries(state.tasks)
    .filter(([, t]) => t.status === 'failed' || t.status === 'interrupted')
    .sort((a, b) => a[0].localeCompare(b[0], 'en'));

  mdLines.push('## Task outcomes (failed/interrupted)');
  mdLines.push('');
  if (failedTasks.length === 0) {
    mdLines.push('_None_');
  } else {
    mdLines.push('| Task | Status | Attempts | Duration | Error |');
    mdLines.push('|---|---|---:|---:|---|');
    for (const [id, t] of failedTasks) {
      const err = t.lastError?.message ? t.lastError.message : safeToString(t.lastError);
          mdLines.push('| `' + id + '` | ' + t.status + ' | ' + t.attempts + ' | ' + formatMs(t.durationMs ?? NaN) + ' | ' + err.replaceAll('|', '\\|') + ' |');
    }
  }

  mdLines.push('');
  mdLines.push('## Omega outcomes');
  mdLines.push('');
  mdLines.push('| Validated | Rejected | Failed |');
  mdLines.push('|---:|---:|---:|');
  mdLines.push(`| ${omegaValidated} | ${omegaRejected} | ${omegaFailed} |`);

  fs.writeFileSync(mdPath, mdLines.join('\n'), 'utf8');

  return { jsonPath, mdPath };
}

// ---------- Main runner ----------

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let finalExitCode = 0;

  await ensureDir(args.stateDir);
  const lockPath = path.join(args.stateDir, 'runner.lock');
  const checkpointPath = path.join(args.stateDir, 'checkpoint.json');
  const logPath = path.join(args.stateDir, 'run.jsonl');
  const reportsDir = path.join(args.stateDir, 'reports');

  const runId = crypto.randomUUID();

  // Lock to prevent simultaneous instances.
  await acquireLockOrExit(lockPath, { runId });

  // For graceful shutdown.
  let shuttingDown = false;
  let currentTaskId = null;
  let currentAbortControllers = [];
  let lockEagerlyReleased = false;

  function abortCurrentRequests() {
    shuttingDown = true;

    // Ensure restart recovery isn't blocked by a stale lock file.
    if (!lockEagerlyReleased) {
      lockEagerlyReleased = true;
      try {
        releaseLock(lockPath);
      } catch {
        // ignore
      }
    }

    for (const c of currentAbortControllers) {
      try {
        c.abort();
      } catch {
        // ignore
      }
    }
  }

  process.on('SIGINT', () => abortCurrentRequests());
  process.on('SIGTERM', () => abortCurrentRequests());

  // Load / build queue.
  const allTracked = await gitLsTrackedFiles();

  let restrictToOrderedList = null;
  if (args.taskListPath) {
    const raw = await fsp.readFile(args.taskListPath, 'utf8');
    restrictToOrderedList = JSON.parse(raw);
    if (!Array.isArray(restrictToOrderedList)) {
      throw new Error('--task-list must be a JSON array of relative file paths');
    }
    restrictToOrderedList = restrictToOrderedList.map((p) => normalizeGitPath(String(p))).filter(Boolean);
  }

  const needsTsx = (restrictToOrderedList ?? allTracked).some((p) => p.toLowerCase().endsWith('.tsx'));
  const needsJsx = (restrictToOrderedList ?? allTracked).some((p) => p.toLowerCase().endsWith('.jsx'));

  const { tsxSupported, jsxSupported } = (needsTsx || needsJsx)
    ? await verifyTsxJsxSupport({
        apiBase: args.apiBase,
        analyzeTimeoutMs: Math.min(args.analyzeTimeoutMs, 15_000),
        abortSignal: undefined,
        checkTsx: needsTsx,
        checkJsx: needsJsx,
      })
    : { tsxSupported: true, jsxSupported: true };

  const tasks = buildTaskQueueFromGitFiles({
    allTrackedFiles: allTracked,
    tsxSupported,
    jsxSupported,
    restrictToOrderedList,
  });

  const maxTasks = args.mode === 'smoke' ? Math.min(args.maxTasksSmoke, tasks.length) : tasks.length;
  const orderedTaskIds = tasks.slice(0, maxTasks).map((t) => t.id);
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  let state = await readJsonIfExists(checkpointPath);
  if (!state) {
    state = initialState(orderedTaskIds);
    state.queue.order = orderedTaskIds;
    state.queue.createdAt = toIsoUtc();
  }

  state = reconcileStateWithQueue(state, orderedTaskIds, taskById);

  state.runId = runId;
  state.startedAt = state.startedAt ?? toIsoUtc();
  state.updatedAt = toIsoUtc();
  state.mode = args.mode;
  state.apiBase = args.apiBase;
  state.stateDir = args.stateDir;

  // Setup log writer.
  const logger = makeJsonlWriter(logPath);
  const log = (obj) => logger.write({ runId, utc: toIsoUtc(), ...obj });

  async function persistCheckpoint() {
    state.updatedAt = toIsoUtc();
    // Ensure currentTaskId reflects current processing.
    state.currentTaskId = currentTaskId;
    // Mark any stale in_progress tasks as interrupted? we only do on restart.
    await atomicWriteJson(checkpointPath, state);
  }

  try {
    log({ event: 'run_start', mode: args.mode, taskCount: orderedTaskIds.length });

    let activeWorkMs = 0;

    for (const taskId of orderedTaskIds) {
      const t = state.tasks[taskId];
      if (!t) continue;

      const relPath = taskId;
      const absPath = path.resolve(process.cwd(), relPath);

      // If already completed, only re-run when the file content changed.
      if (t.status === 'completed') {
        let currentSource = '';
        try {
          currentSource = fs.readFileSync(absPath, 'utf8');
        } catch {
          // If we can’t read it anymore, treat as failure.
          t.status = 'failed';
          t.lastError = { message: `Failed to read source file: ${relPath}` };
          t.finishedAt = toIsoUtc();
          t.durationMs = 0;
          t.retryWaitMs = 0;
          await persistCheckpoint();
          continue;
        }

        const currentHash = sha256Hex(currentSource);
        if (t.contentHash && t.contentHash === currentHash) {
          continue;
        }

        // Content changed: reset for reprocessing.
        t.status = 'pending';
        t.attempts = 0;
        t.lastError = null;
        t.analysis = null;
        t.omega = null;
        t.startedAt = null;
        t.finishedAt = null;
        t.durationMs = null;
        t.retryWaitMs = 0;
        // contentHash will be updated after we read the file for analysis.
        await persistCheckpoint();
      }

      const maxTaskAttempts = 1 + Math.max(args.maxRetriesAnalyze, args.maxRetriesOmega);
      const attempts = t.attempts ?? 0;

      if (attempts >= maxTaskAttempts && t.status !== 'completed') {
        t.status = 'failed';
        continue;
      }

      currentTaskId = taskId;

      // Move to in_progress and persist atomically.
      t.status = 'in_progress';
      t.startedAt = toIsoUtc();
      t.finishedAt = null;
      t.durationMs = null;
      t.lastError = null;
      t.analysis = null;
      t.omega = null;
      t.attempts = (t.attempts ?? 0) + 1;

      await persistCheckpoint();

      const taskWallStartedMs = Date.now();
      let taskActiveWorkMs = 0;
      let taskWaitMs = 0;

      let sourceCode = '';
      let currentHash = null;
      try {
        sourceCode = fs.readFileSync(absPath, 'utf8');
        currentHash = sha256Hex(sourceCode);
        t.contentHash = currentHash;
      } catch (e) {
        t.status = 'failed';
        t.lastError = { message: `Failed to read source file: ${e instanceof Error ? e.message : String(e)}` };
        t.contentHash = t.contentHash ?? null;
        t.finishedAt = toIsoUtc();
        t.durationMs = taskActiveWorkMs;
        t.retryWaitMs = taskWaitMs;
        log({ event: 'task_failed', taskId, relPath, error: t.lastError, activeWorkMs: t.durationMs, waitMs: t.retryWaitMs });
        await persistCheckpoint();
        continue;
      }

      log({ event: 'task_analysis_start', taskId, relPath, attempt: t.attempts });

      // Per-request abort tracking.
      let localAbortController = new AbortController();
      currentAbortControllers = [localAbortController];

      let analysisResult;
      try {
        const analysisRes = await analyzeSource({
          apiBase: args.apiBase,
          filename: path.basename(relPath),
          language: t.language ?? 'typescript',
          sourceCode,
          timeoutMs: args.analyzeTimeoutMs,
          maxRetries: args.maxRetriesAnalyze,
          abortSignal: localAbortController.signal,
          onAttempt: (n) => log({ event: 'task_analysis_attempt', taskId, attemptNo: n }),
          onRetry: (r) => {
            log({
              event: 'task_analysis_retry_wait',
              taskId,
              attemptNo: r.attemptNo,
              nextAttemptNo: r.nextAttemptNo,
              httpStatus: r.httpStatus,
              reason: r.reason,
              waitMs: r.waitMs,
            });
          },
        });

        taskActiveWorkMs += analysisRes.activeWorkMs;
        taskWaitMs += analysisRes.waitMs;

        t.analysis = {
          ok: analysisRes.ok,
          httpStatus: analysisRes.httpStatus,
          activeWorkMs: analysisRes.activeWorkMs,
          waitMs: analysisRes.waitMs,
          data: analysisRes.ok ? analysisRes.data : undefined,
          error: analysisRes.ok ? undefined : analysisRes.error,
        };

        if (!analysisRes.ok) {
          t.status = 'failed';
          t.lastError = typeof analysisRes.error === 'object' && analysisRes.error ? analysisRes.error : defaultErrorSummary(analysisRes.error);
          t.finishedAt = toIsoUtc();
          t.durationMs = taskActiveWorkMs;
          t.retryWaitMs = taskWaitMs;
          log({
            event: 'task_failed',
            taskId,
            relPath,
            step: 'analysis',
            error: t.lastError,
            activeWorkMs: t.durationMs,
            waitMs: t.retryWaitMs,
          });
          activeWorkMs += t.durationMs;
          await persistCheckpoint();
          continue;
        }

        // If syntax errors exist, we consider the task complete without calling Omega.
        const analysisData = analysisRes.data;
        const syntaxErrors = Array.isArray(analysisData?.syntaxErrors) ? analysisData.syntaxErrors : [];
        const ruleFindings = Array.isArray(analysisData?.ruleFindings) ? analysisData.ruleFindings : null;

        t.analysis = {
          ok: true,
          httpStatus: analysisRes.httpStatus,
          activeWorkMs: analysisRes.activeWorkMs,
          waitMs: analysisRes.waitMs,
          syntaxErrorsCount: syntaxErrors.length,
          ruleFindingsCount: ruleFindings ? ruleFindings.length : 0,
          ruleFindings: ruleFindings
            ? ruleFindings.map((f) => ({
                ruleId: f.ruleId,
                title: f.title,
                category: f.category,
                severity: f.severity,
                confidence: f.confidence,
                filename: f.filename,
                line: f.line,
                column: f.column,
              }))
            : undefined,
        };

        log({
          event: 'task_analysis_result',
          taskId,
          syntaxErrorsCount: t.analysis.syntaxErrorsCount,
          ruleFindingsCount: t.analysis.ruleFindingsCount,
        });

        if (syntaxErrors.length > 0) {
          t.status = 'completed';
          t.analysis.outcome = 'syntax_errors';
          t.finishedAt = toIsoUtc();
          t.durationMs = taskActiveWorkMs;
          t.retryWaitMs = taskWaitMs;
          activeWorkMs += t.durationMs;

          log({ event: 'task_completed', taskId, outcome: 'syntax_errors', durationMs: t.durationMs });
          await persistCheckpoint();
          continue;
        }

        // AI finding review stage (code quality / maintainability).
        log({ event: 'task_ai_start', taskId, relPath });

        // Track abort per AI request.
        localAbortController = new AbortController();
        currentAbortControllers = [localAbortController];

        const aiRes = await aiSuggestions({
          apiBase: args.apiBase,
          filename: path.basename(relPath),
          language: t.language ?? 'typescript',
          sourceCode,
          timeoutMs: args.aiTimeoutMs,
          maxRetries: args.maxRetriesAi,
          abortSignal: localAbortController.signal,
          onAttempt: (n) => log({ event: 'task_ai_attempt', taskId, attemptNo: n }),
          onRetry: (r) => {
            log({
              event: 'task_ai_retry_wait',
              taskId,
              attemptNo: r.attemptNo,
              nextAttemptNo: r.nextAttemptNo,
              httpStatus: r.httpStatus,
              reason: r.reason,
              waitMs: r.waitMs,
            });
          },
        });

        taskActiveWorkMs += aiRes.activeWorkMs;
        taskWaitMs += aiRes.waitMs;

        if (!aiRes.ok) {
          t.ai = {
            ok: false,
            httpStatus: aiRes.httpStatus,
            activeWorkMs: aiRes.activeWorkMs,
            waitMs: aiRes.waitMs,
            error: aiRes.error,
          };
          t.status = 'failed';
          t.lastError = typeof aiRes.error === 'object' && aiRes.error ? aiRes.error : defaultErrorSummary(aiRes.error);
          t.finishedAt = toIsoUtc();
          t.durationMs = taskActiveWorkMs;
          t.retryWaitMs = taskWaitMs;
          log({
            event: 'task_failed',
            taskId,
            relPath,
            step: 'ai',
            error: t.lastError,
            activeWorkMs: t.durationMs,
            waitMs: t.retryWaitMs,
          });
          activeWorkMs += t.durationMs;
          await persistCheckpoint();
          continue;
        }

        t.ai = {
          ok: true,
          httpStatus: aiRes.httpStatus,
          activeWorkMs: aiRes.activeWorkMs,
          waitMs: aiRes.waitMs,
          apiResult: aiRes.data,
        };

        log({ event: 'task_ai_result', taskId, summary: aiRes.data?.ai?.summary });

        // Determine whether supported findings exist.
        const supported = !!(ruleFindings && ruleFindings.some((f) => SUPPORTED_OMEGA_RULE_IDS.has(f.ruleId)));

        t.analysis.outcome = supported ? 'supported_findings_detected' : 'no_supported_findings';

        let omegaCalled = false;
        if (supported) {
          omegaCalled = true;
          log({ event: 'task_omega_start', taskId, relPath });

          // Track abort per omega request.
          localAbortController = new AbortController();
          currentAbortControllers = [localAbortController];

          const omegaRes = await omegaAdvisories({
            apiBase: args.apiBase,
            language: t.language ?? 'typescript',
            sourceCode,
            timeoutMs: args.omegaTimeoutMs,
            maxRetries: args.maxRetriesOmega,
            abortSignal: localAbortController.signal,
            onAttempt: (n) => log({ event: 'task_omega_attempt', taskId, attemptNo: n }),
            onRetry: (r) => {
              log({
                event: 'task_omega_retry_wait',
                taskId,
                attemptNo: r.attemptNo,
                nextAttemptNo: r.nextAttemptNo,
                httpStatus: r.httpStatus,
                reason: r.reason,
                waitMs: r.waitMs,
              });
            },
          });

          taskActiveWorkMs += omegaRes.activeWorkMs;
          taskWaitMs += omegaRes.waitMs;

          if (!omegaRes.ok) {
            t.omega = {
              ok: false,
              httpStatus: omegaRes.httpStatus,
              activeWorkMs: omegaRes.activeWorkMs,
              waitMs: omegaRes.waitMs,
              error: omegaRes.error,
            };
            t.status = 'failed';
            t.lastError = typeof omegaRes.error === 'object' && omegaRes.error ? omegaRes.error : defaultErrorSummary(omegaRes.error);
            t.finishedAt = toIsoUtc();
            t.durationMs = taskActiveWorkMs;
            t.retryWaitMs = taskWaitMs;
            log({
              event: 'task_failed',
              taskId,
              relPath,
              step: 'omega',
              error: t.lastError,
              activeWorkMs: t.durationMs,
              waitMs: t.retryWaitMs,
            });
            activeWorkMs += t.durationMs;
            await persistCheckpoint();
            continue;
          }

          const dataOmega = omegaRes.data;
          const advisoryValidationStatuses = Array.isArray(dataOmega?.advisories)
            ? dataOmega.advisories.map((a) => ({ findingId: a.findingId, validationStatus: a.validationStatus }))
            : undefined;

          t.omega = {
            ok: true,
            httpStatus: omegaRes.httpStatus,
            activeWorkMs: omegaRes.activeWorkMs,
            waitMs: omegaRes.waitMs,
            apiResult: {
              status: dataOmega?.status,
              reason: dataOmega?.reason,
              error: dataOmega?.error,
              errors: dataOmega?.errors,
              advisories: Array.isArray(dataOmega?.advisories)
                ? dataOmega.advisories.map((a) => ({
                    findingId: a.findingId,
                    title: a.title,
                    severity: a.severity,
                    recommendation: a.recommendation,
                    validationStatus: a.validationStatus,
                    limitations: a.limitations,
                  }))
                : undefined,
            },
            totalFindings: dataOmega?.totalFindings,
            reviewedFindings: dataOmega?.reviewedFindings,
            truncated: dataOmega?.truncated,
            advisoryValidationStatuses,
            outcome: dataOmega?.status,
          };

          log({
            event: 'task_omega_result',
            taskId,
            omegaStatus: t.omega.apiResult.status,
            validationStatuses: advisoryValidationStatuses,
          });
        }

        t.status = 'completed';
        t.analysis.omegaCalled = omegaCalled;
        t.finishedAt = toIsoUtc();
        t.durationMs = taskActiveWorkMs;
        t.retryWaitMs = taskWaitMs;
        activeWorkMs += t.durationMs;

        log({ event: 'task_completed', taskId, outcome: t.analysis.outcome, durationMs: t.durationMs });
        await persistCheckpoint();
      } catch (e) {
        const err = defaultErrorSummary(e);
        // If shutdown aborted, mark interrupted.
        if (shuttingDown && isAbortError(e)) {
          t.status = 'interrupted';
          t.lastError = err;
          t.finishedAt = toIsoUtc();
          t.durationMs = taskActiveWorkMs;
          t.retryWaitMs = taskWaitMs;
          log({ event: 'task_interrupted', taskId, error: err, activeWorkMs: t.durationMs, waitMs: t.retryWaitMs });
          activeWorkMs += t.durationMs;
          await persistCheckpoint();
          break;
        }

        t.status = 'failed';
        t.lastError = err;
        t.finishedAt = toIsoUtc();
        t.durationMs = taskActiveWorkMs;
        t.retryWaitMs = taskWaitMs;
        log({ event: 'task_failed', taskId, relPath, error: err, activeWorkMs: t.durationMs, waitMs: t.retryWaitMs });
        activeWorkMs += t.durationMs;
        await persistCheckpoint();
      } finally {
        currentAbortControllers = [];
        currentTaskId = null;
      }

      // Stop after shutdown request.
      if (shuttingDown) break;
    }

    const endMs = Date.now();
    const startedMs = Date.parse(state.startedAt ?? toIsoUtc());

    const elapsedMs = Number.isFinite(startedMs) ? endMs - startedMs : null;
    state.stats.elapsedMs = elapsedMs;

    let computedActive = 0;
    let computedRetryWait = 0;
    for (const t of Object.values(state.tasks ?? {})) {
      if (typeof t.durationMs === 'number' && Number.isFinite(t.durationMs)) computedActive += t.durationMs;
      if (typeof t.retryWaitMs === 'number' && Number.isFinite(t.retryWaitMs)) computedRetryWait += t.retryWaitMs;
    }

    state.stats.activeWorkMs = computedActive;
    state.stats.retryWaitMs = computedRetryWait;
    state.stats.continuousExecutionMs = computedActive + computedRetryWait;
    state.stats.downtimeMs = elapsedMs != null
      ? Math.max(0, elapsedMs - state.stats.continuousExecutionMs)
      : null;

    const stats = computeStatsFromState(state);
    state.stats.completed = stats.completed;
    state.stats.failed = stats.failed;
    state.stats.interrupted = stats.interrupted;
    state.stats.pending = stats.pending;

    await atomicWriteJson(checkpointPath, state);

    log({ event: 'run_end', stats: state.stats, mode: state.mode });

    const reports = writeMorningReports({ state, outDir: reportsDir, runId });
    log({ event: 'reports_written', ...reports });

    // Exit codes: 0=all good, 1=any failed tasks, 2=interrupted tasks.
    finalExitCode = state.stats.failed > 0 ? 1 : (state.stats.interrupted > 0 ? 2 : 0);
  } finally {
    await logger.close();
    releaseLock(lockPath);
  }

  return finalExitCode;
}

main().then((code) => process.exit(code)).catch((e) => {
  console.error('NightShift runner failed:', e instanceof Error ? e.stack ?? e.message : e);
  process.exit(1);
});
