import * as childProcess from 'node:child_process';
import { setTimeout as setNodeTimeout } from 'node:timers';
import path from 'node:path';
import fs from 'node:fs';

import {
  gateOmegaWorkflowOutput,
  type OmegaWorkflowRunResultLike
} from '../omegaAdvisoryShared/workflowOutputGate';
import type { SanitizedFinding } from '../omegaAdvisoryShared/advisoryOutputValidator';

import type {
  OmegaAdvisoriesApiResult,
  OmegaSanitizedFinding
} from './omegaTypes';

const DEFAULT_MODEL_ID = 'qwen2.5-coder:1.5b';
const DEFAULT_BASE_URL = 'http://127.0.0.1:11434/v1';

function getEnv(name: string): string | undefined {
  const v = process.env[name];
  if (!v) return undefined;
  return v;
}

function parsePositiveInt(env: string | undefined, fallback: number): number {
  if (!env) return fallback;
  const n = Number(env);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.floor(n);
}

function parseNonNegativeInt(env: string | undefined, fallback: number): number {
  if (!env) return fallback;
  const n = Number(env);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

function sanitizeFindingsForOmega(findings: OmegaSanitizedFinding[]): SanitizedFinding[] {
  // The advisory workflow treats all input as untrusted; we ensure we do not send filenames/source.
  return findings.map((f) => ({
    findingId: f.findingId,
    language: f.language,
    severity: f.severity,
    title: f.title,
    explanation: f.explanation
  }));
}

function toApiResult(result: ReturnType<typeof gateOmegaWorkflowOutput>): OmegaAdvisoriesApiResult {
  if (result.status === 'validated') {
    return { status: 'validated', advisories: result.advisories };
  }
  if (result.status === 'rejected') {
    return {
      status: 'rejected',
      reason: result.reason,
      errors: result.errors
    };
  }
  return {
    status: 'unavailable',
    reason: result.reason,
    errors: result.errors
  };
}

export type OmegaRunOptions = {
  provider: 'chat-completions';
  providerId: string;
  model: string;
  baseUrl: string;
  maxTurns: number;
  maxSupersteps: number;
  timeoutMs: number;
  maxOutputChars: number;
  cliPath: string;
  workflowPath: string;
};

type SpawnFn = typeof childProcess.spawn;

type OmegaCliDeps = {
  spawn?: SpawnFn;
};

export class OmegaCliService {
  private readonly spawn: SpawnFn;

  constructor(deps?: OmegaCliDeps) {
    this.spawn = deps?.spawn ?? childProcess.spawn;
  }

  async runAdvisories(params: {
    sanitizedFindings: OmegaSanitizedFinding[];
  }): Promise<OmegaAdvisoriesApiResult> {
    const modelId = getEnv('OMEGA_ADVISORY_MODEL_ID') ?? DEFAULT_MODEL_ID;
    const baseUrl = DEFAULT_BASE_URL;

    const cliPath = getEnv('OMEGA_CLI_PATH');
    if (!cliPath) {
      return {
        status: 'unavailable',
        reason: 'Missing OMEGA_CLI_PATH environment variable',
        errors: [{ code: 'omega_cli_missing', message: 'OMEGA_CLI_PATH is not set' }]
      };
    }

    const timeoutMs = parsePositiveInt(getEnv('OMEGA_ADVISORY_TIMEOUT_MS'), 120_000);
    const maxOutputChars = parseNonNegativeInt(getEnv('OMEGA_ADVISORY_MAX_OUTPUT_CHARS'), 100_000);

    const maxTurns = parseNonNegativeInt(getEnv('OMEGA_ADVISORY_MAX_TURNS'), 3);
    const maxSupersteps = parseNonNegativeInt(getEnv('OMEGA_ADVISORY_MAX_SUPERSTEPS'), 10);

    const workflowCandidates = [
      path.resolve(process.cwd(), 'omega-advisory', 'omega.workflow.local.json'),
      path.resolve(process.cwd(), '..', 'omega-advisory', 'omega.workflow.local.json'),
      path.resolve(__dirname, '../../../omega-advisory/omega.workflow.local.json')
    ];

    const workflowPath = workflowCandidates.find((p) => fs.existsSync(p));
    if (!workflowPath) {
      return {
        status: 'unavailable',
        reason: 'Omega workflow file not found',
        errors: [{ code: 'omega_workflow_missing', message: 'omega.workflow.local.json not found' }]
      };
    }

    const options: OmegaRunOptions = {
      provider: 'chat-completions',
      providerId: modelId,
      model: modelId,
      baseUrl,
      maxTurns,
      maxSupersteps,
      timeoutMs,
      maxOutputChars,
      cliPath,
      workflowPath
    };

    const inputPayload = {
      sanitizedFindings: sanitizeFindingsForOmega(params.sanitizedFindings)
    };

    const originalSanitizedFindings = sanitizeFindingsForOmega(params.sanitizedFindings);

    const deadline = Date.now() + timeoutMs;

    for (let attempt = 0; attempt < 2; attempt++) {
      const remainingMs = deadline - Date.now();

      if (remainingMs <= 0) {
        return {
          status: 'unavailable',
          reason: 'Omega execution timed out',
          errors: [{
            code: 'omega_timeout',
            message: 'Total execution budget exhausted'
          }]
        };
      }

      const { json, ok } = await this.runOmegaWorkflow({
        options: {
          ...options,
          timeoutMs: remainingMs
        },
        inputPayload,
        maxOutputChars
      });

      if (!ok) {
        return json as OmegaAdvisoriesApiResult;
      }

      try {
        const runObj = (json as any)?.run ?? json;

        const gated = gateOmegaWorkflowOutput({
          workflowRunResult: runObj as OmegaWorkflowRunResultLike,
          originalSanitizedFindings,
          maxOutputChars
        });

        const result = toApiResult(gated);

        const retryable =
          result.status === 'rejected' &&
          result.errors.length > 0 &&
          result.errors.every(
            (error) => error.code === 'output_missing_advisories'
          );

        if (
          retryable &&
          attempt === 0 &&
          deadline - Date.now() >= 15000
        ) {
          continue;
        }

        return result;
      } catch {
        return {
          status: 'unavailable',
          reason: 'Workflow output could not be validated',
          errors: [{
            code: 'omega_output_validate_failed',
            message: 'Output validation failed'
          }]
        };
      }
    }

    return {
      status: 'unavailable',
      reason: 'Omega attempts exhausted',
      errors: [{
        code: 'omega_attempts_exhausted',
        message: 'No accepted advisory output'
      }]
    };
  }

  private async runOmegaWorkflow(params: {
    options: OmegaRunOptions;
    inputPayload: unknown;
    maxOutputChars: number;
  }): Promise<{ ok: true; json: any } | { ok: false; json: OmegaAdvisoriesApiResult }> {
    const { options, inputPayload } = params;

    // Telemetry off where supported.
    const env = {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      USERPROFILE: process.env.USERPROFILE,
      HOME: process.env.HOME,
      APPDATA: process.env.APPDATA,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      OMEGA_TELEMETRY: '0',
      DO_NOT_TRACK: '1'
    };

    // Ensure we follow the verified CLI usage.
    const omegaArgs = [
      'workflow',
      'run',
      options.workflowPath,
      '--input-json',
      JSON.stringify(inputPayload),
      '--provider',
      options.provider,
      '--provider-id',
      options.providerId,
      '--model',
      options.model,
      '--base-url',
      options.baseUrl,
      '--max-turns',
      String(options.maxTurns),
      '--max-supersteps',
      String(options.maxSupersteps),
      '--no-run-store',
      '--json'
    ];

    const childArgs = omegaArgs;

    return await new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      let stdoutBytes = 0;
      let stderrBytes = 0;

      const maxStdoutBytes = Math.max(50_000, options.maxOutputChars * 2);
      const maxStderrBytes = 50_000;

      const spawnError = (reason: string, code: string): void => {
        resolve({
          ok: false,
          json: {
            status: 'unavailable',
            reason,
            errors: [{ code, message: reason }]
          }
        });
      };

      const child = this.spawn(process.execPath, [options.cliPath, ...childArgs], {
        shell: false,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      });

      child.stdout?.on('data', (chunk) => {
        const s = chunk.toString('utf8');
        stdoutBytes += Buffer.byteLength(s, 'utf8');
        if (stdoutBytes > maxStdoutBytes) {
          // Stop consuming; treat as unavailable.
          child.kill('SIGKILL');
          resolve({
            ok: false,
            json: {
              status: 'unavailable',
              reason: 'Omega output exceeded maximum size',
              errors: [{ code: 'omega_output_too_large', message: 'stdout too large' }]
            }
          });
          return;
        }
        stdout += s;
      });

      child.stderr?.on('data', (chunk) => {
        const s = chunk.toString('utf8');
        stderrBytes += Buffer.byteLength(s, 'utf8');
        if (stderrBytes > maxStderrBytes) return;
        stderr += s;
      });

      let timeout: NodeJS.Timeout | undefined;
      const started = Date.now();
      timeout = setNodeTimeout(() => {
        // Cleanup.
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve({
          ok: false,
          json: {
            status: 'unavailable',
            reason: 'Omega execution timed out',
            errors: [{ code: 'omega_timeout', message: 'Omega workflow execution timed out' }]
          }
        });
      }, options.timeoutMs);

      child.on('error', (err) => {
        if (timeout) clearTimeout(timeout);
        // Donâ€™t leak details.
        spawnError('Omega CLI could not be started', err && typeof err === 'object' && 'code' in err ? String((err as any).code) : 'omega_cli_start_failed');
      });

      child.on('close', (code) => {
        if (timeout) clearTimeout(timeout);
        if (code !== 0) {
          resolve({
            ok: false,
            json: {
              status: 'unavailable',
              reason: 'Omega workflow failed',
              errors: [{ code: 'omega_cli_exit_nonzero', message: `exit_code_${code}` }]
            }
          });
          return;
        }

        try {
          const parsed = JSON.parse(stdout);
          resolve({ ok: true, json: parsed });
        } catch {
          resolve({
            ok: false,
            json: {
              status: 'unavailable',
              reason: 'Omega returned malformed JSON',
              errors: [{ code: 'omega_malformed_json', message: 'stdout was not valid JSON' }]
            }
          });
        }
      });
    });
  }
}
