import { useEffect, useRef, useState } from 'react';
import {
  getOmegaStatus,
  getOmegaAdvisories
} from '../../services/omegaApi';

import type {
  OmegaStatusResponse,
  OmegaAdvisoryResponse
} from '../../services/omegaApi';

type Props = {
  sourceCode: string;
  language: 'typescript' | 'javascript';
  ready: boolean;
  reportId: string | null;
  onOmegaGenerated: (reportId: string, response: OmegaAdvisoryResponse) => void;
};

export function OmegaAdvisoryPanel({
  sourceCode,
  language,
  ready,
  reportId,
  onOmegaGenerated
}: Props) {
  const [status, setStatus] =
    useState<OmegaStatusResponse | null>(null);

  const [result, setResult] =
    useState<OmegaAdvisoryResponse | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    getOmegaStatus(controller.signal)
      .then(setStatus)
      .catch(() => {
        if (!controller.signal.aborted) setStatus(null);
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    requestRef.current?.abort();
    requestRef.current = null;
    setResult(null);
    setError(null);
    setLoading(false);

    return () => requestRef.current?.abort();
  }, [sourceCode, language, ready, reportId]);

  async function generate() {
    if (!ready || !reportId || loading) return;

    requestRef.current?.abort();

    const controller = new AbortController();
    requestRef.current = controller;

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await getOmegaAdvisories(
        sourceCode,
        language,
        controller.signal
      );

      if (controller.signal.aborted) return;
      setResult(response);

      if (response.status === 'validated') {
        onOmegaGenerated(reportId, response);
      }

      if (response.status !== 'validated') {
        setError(
          response.status === 'rejected'
            ? 'Omega output did not pass validation.'
            : 'Omega is currently unavailable.'
        );
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(
          e instanceof Error ? e.message : 'Omega request failed.'
        );
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border border-cyan-400/20 bg-slate-900/60 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-cyan-300">
            Omega Advisory Engine
          </h3>
          <p className="mt-1 text-sm text-slate-400">
            Multi-agent review of sanitized static findings.
          </p>
        </div>

        <span className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1 text-xs text-cyan-300">
          {status?.omegaCliPath === 'configured'
            ? 'CLI configured'
            : 'CLI status unavailable or missing'}
        </span>
      </div>

      <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-4 text-sm text-slate-300">
        <p>Model: {status?.model ?? 'Not verified'}</p>
        <p className="mt-2 text-xs text-slate-400">
          The local backend analyzes your source code.
          Omega receives filtered static findings rather than raw source.
          AI recommendations require human review.
        </p>
      </div>

      <button
        type="button"
        onClick={generate}
        disabled={
          !ready ||
          !reportId ||
          loading ||
          status?.omegaCliPath !== 'configured'
        }
        className="mt-4 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {loading ? 'Running Omega agents...' : 'Generate Omega Advisory'}
      </button>

      {!ready && (
        <p className="mt-3 text-sm text-slate-400">
          Complete static analysis first.
        </p>
      )}

      <div aria-live="polite">
        {loading && (
          <p className="mt-4 animate-pulse text-sm text-cyan-300">
            Reviewing findings and validating recommendations.
            This may take up to two minutes.
          </p>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-red-400/20 bg-red-400/10 p-4 text-sm text-red-300">
            {error}
          </div>
        )}

        {result?.status === 'validated' && (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 p-3 text-sm text-emerald-300">
              Output validation passed. Human review required.
            </div>

            {result.truncated && (
              <p className="text-sm text-amber-300">
                Reviewed {result.reviewedFindings} of {result.totalFindings} findings.
              </p>
            )}

            {result.advisories?.length === 0 && (
              <p className="text-sm text-slate-300">
                No supported static findings to review.
              </p>
            )}

            {result.advisories?.map((item) => (
              <article
                key={item.findingId}
                className="rounded-xl border border-white/10 bg-white/5 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-semibold text-white">
                    {item.title}
                  </h4>

                  <span className={
                    'rounded-full px-3 py-1 text-xs uppercase ' +
                    (item.severity === 'high'
                      ? 'bg-red-400/10 text-red-300'
                      : item.severity === 'medium'
                      ? 'bg-amber-400/10 text-amber-300'
                      : 'bg-cyan-400/10 text-cyan-300')
                  }>
                    {item.severity}
                  </span>
                </div>

                <p className="mt-3 text-sm text-slate-300">
                  {item.explanation}
                </p>

                <h5 className="mt-4 text-sm font-semibold text-cyan-300">
                  Recommendation
                </h5>

                <p className="mt-1 text-sm text-slate-200">
                  {item.recommendation}
                </p>

                <p className="mt-3 text-xs text-slate-400">
                  Agent assessment: {item.validationStatus}
                </p>

                <p className="mt-2 text-xs text-slate-400">
                  {item.limitations}
                </p>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
