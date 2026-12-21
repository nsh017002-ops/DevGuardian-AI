import { createPortal } from 'react-dom';
﻿import { useEffect, useRef, useState } from 'react';

import type { ReportSnapshot, SeverityDistribution } from '../reportModel';
import type { RuleFinding } from '../../services/api';

function SeverityBadge({ severity }: { severity: RuleFinding['severity'] }) {
  const cls =
    severity === 'high'
      ? 'border-rose-400/30 bg-rose-100 text-rose-900'
      : severity === 'medium'
        ? 'border-amber-400/30 bg-amber-100 text-amber-900'
        : 'border-cyan-400/30 bg-cyan-100 text-cyan-900';

  return (
    <span className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold ${cls}`}>{severity}</span>
  );
}

function ConfidencePill({ confidence }: { confidence: RuleFinding['confidence'] }) {
  const cls =
    confidence === 'high'
      ? 'border-cyan-500/30 bg-cyan-50 text-cyan-900'
      : confidence === 'medium'
        ? 'border-amber-500/30 bg-amber-50 text-amber-900'
        : 'border-slate-300/50 bg-slate-50 text-slate-800';

  const text = confidence === 'high' ? 'High confidence' : confidence === 'medium' ? 'Potential risk' : 'Low confidence';
  return (
    <span className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold ${cls}`}>{text}</span>
  );
}

function formatDateTime(iso: string) {
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

function SeverityDistributionCard({ dist }: { dist: SeverityDistribution }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <div className="text-[11px] text-slate-500">Low</div>
        <div className="mt-1 text-lg font-semibold text-slate-900">{dist.low}</div>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <div className="text-[11px] text-slate-500">Medium</div>
        <div className="mt-1 text-lg font-semibold text-slate-900">{dist.medium}</div>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <div className="text-[11px] text-slate-500">High</div>
        <div className="mt-1 text-lg font-semibold text-slate-900">{dist.high}</div>
      </div>
    </div>
  );
}

function FindingCard({ f }: { f: RuleFinding }) {
  return (
    <div className="dg-finding-card rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900">{f.title}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <SeverityBadge severity={f.severity} />
            <ConfidencePill confidence={f.confidence} />
            <span className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
              {f.ruleId}
            </span>
          </div>
          <div className="mt-2 text-[12px] text-slate-700">
            Location: {f.filename}:{f.line}:{f.column}
          </div>
        </div>
      </div>

      <div className="mt-3 text-[13px] text-slate-800">
        <div className="font-semibold text-slate-900">Explanation</div>
        <div className="mt-1 whitespace-pre-wrap">{f.description}</div>
      </div>

      <div className="mt-3 text-[13px] text-slate-800">
        <div className="font-semibold text-slate-900">Remediation</div>
        <div className="mt-1 whitespace-pre-wrap">{f.remediation}</div>
      </div>
    </div>
  );
}

function sanitizeForExport(input: string): string {
  const privateKeyBlock = /-----BEGIN [\s\S]*?PRIVATE KEY[\s\S]*?-----END [\s\S]*?PRIVATE KEY[\s\S]*?-----/gi;
  const tokenLike =
    /((?:password|passphrase|secret|token|apikey|api[_-]?key|jwt|access[_-]?key|authorization)[^\n:=]{0,40}[:=]\s*)(['"`]?)([^\s'"`]{6,})(\2)/gi;
  const longKeyLike = /(['"`])([A-Za-z0-9\-_=]{20,})\1/g;

  return input
    .replace(privateKeyBlock, '[REDACTED]')
    .replace(tokenLike, (_m, prefix: string, q1: string, _value: string) => `${prefix}${q1}[REDACTED]${q1}`)
    .replace(longKeyLike, (_m, q: string) => `${q}[REDACTED]${q}`);
}

export function ReportPreview({
  report,
  onClose
}: {
  report: ReportSnapshot;
  onClose: () => void;
}) {
  const restoreRef = useRef<{ scrollY: number; focus: HTMLElement | null } | null>(null);

  const [pdfError, setPdfError] = useState<string | null>(null);

  useEffect(() => {
    restoreRef.current = {
      scrollY: window.scrollY,
      focus: document.activeElement as HTMLElement | null
    };

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;

      const restore = restoreRef.current;
      if (restore) {
        window.scrollTo(0, restore.scrollY);
        restore.focus?.focus?.();
      }
    };
  }, [onClose]);

  const ai = report.ai;
  const hasAi = !!ai;
  const aiSuggestions = ai?.suggestions ?? [];

  const [bugFindings, securityFindings] = [report.staticFindings.bugFindings, report.staticFindings.securityFindings];
  const dist = report.staticFindings.severityDistribution;

  const buildReportForJsonDownload = () => {
    const exportObj: any = {
      id: report.id,
      filename: report.filename,
      language: report.language,
      analyzedAt: report.analyzedAt,
      overallQualityScore: report.overallQualityScore,
      qualityComponents: report.qualityComponents,
      codeMetrics: report.codeMetrics,
      staticFindings: {
        bugFindings: report.staticFindings.bugFindings.map((f) => ({
          ...f,
          title: sanitizeForExport(f.title),
          description: sanitizeForExport(f.description),
          remediation: sanitizeForExport(f.remediation)
        })),
        securityFindings: report.staticFindings.securityFindings.map((f) => ({
          ...f,
          title: sanitizeForExport(f.title),
          description: sanitizeForExport(f.description),
          remediation: sanitizeForExport(f.remediation)
        })),
        severityDistribution: report.staticFindings.severityDistribution
      },
      heuristicQualityFindings: report.heuristicQualityFindings.map((q) => ({
        ...q,
        title: sanitizeForExport(q.title),
        description: sanitizeForExport(q.description),
        recommendation: sanitizeForExport(q.recommendation)
      })),
      staticAnalysisLimitations: report.staticAnalysisLimitations.map(sanitizeForExport),
      summary: sanitizeForExport(report.summary),
      topHeuristicFindings: (report.topHeuristicFindings ?? []).map((f) => ({
        ...f,
        title: sanitizeForExport(f.title),
        recommendation: sanitizeForExport(f.recommendation)
      }))
    };

    if (report.ai) {
      exportObj.ai = {
        summary: sanitizeForExport(report.ai.summary),
        limitations: (report.ai.limitations ?? []).map(sanitizeForExport),
        suggestions: (report.ai.suggestions ?? []).map((s) => ({
          id: s.id,
          title: sanitizeForExport(s.title),
          category: s.category,
          priority: s.priority,
          explanation: sanitizeForExport(s.explanation),
          recommendation: sanitizeForExport(s.recommendation),
          relatedRuleId: s.relatedRuleId,
          lineNumber: s.lineNumber
        }))
      };
    }

    if (report.omega) {
      exportObj.omega = {
        totalFindings: report.omega.totalFindings,
        reviewedFindings: report.omega.reviewedFindings,
        truncated: report.omega.truncated,
        limitations: report.omega.limitations.map(sanitizeForExport),
        advisories: report.omega.advisories.map((item) => ({
          findingId: sanitizeForExport(item.findingId),
          title: sanitizeForExport(item.title),
          explanation: sanitizeForExport(item.explanation),
          severity: item.severity,
          recommendation: sanitizeForExport(item.recommendation),
          validationStatus: item.validationStatus,
          limitations: sanitizeForExport(item.limitations)
        }))
      };
    }

    return exportObj;
  };

  const onDownloadJson = () => {
    try {
      const exportObj = buildReportForJsonDownload();
      const json = JSON.stringify(exportObj, null, 2);

      const safeId = report.id.replace(/[^a-zA-Z0-9_\-]/g, '_');
      const filename = `DevGuardian-AI-Report-${safeId}.json`;

      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);

      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();

      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e) {
      // Graceful failure.
      // eslint-disable-next-line no-console
      console.error('Failed to download JSON report', e);
    }
  };

  const onDownloadPdf = async () => {
    setPdfError(null);
    try {
      const mod = await import('../reportPdfExporter');
      await mod.downloadReportAsPdf(report);
    } catch (e) {
      setPdfError(e instanceof Error ? e.message : 'Failed to generate PDF');
      // eslint-disable-next-line no-console
      console.error('Failed to generate PDF', e);
    }
  };

  return createPortal(
    <div className="dg-print-backdrop fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-black/60 p-3 sm:p-6">
      <div className="w-full max-w-5xl">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full report preview"
          className="dg-report-print flex max-h-[calc(100dvh-3rem)] w-full flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl"
        >
          <div className="flex flex-col gap-3 border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold tracking-tight text-slate-900">DevGuardian-AI</div>
                <div className="mt-1 text-xs text-slate-600">Code Analysis and Security Report</div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="dg-no-print rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100"
                  onClick={() => {
                    void onDownloadPdf();
                  }}
                >
                  Download PDF
                </button>
                <button
                  type="button"
                  className="dg-no-print rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100"
                  onClick={onDownloadJson}
                >
                  Download JSON
                </button>
                <button
                  type="button"
                  className="dg-no-print rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100"
                  onClick={onClose}
                >
                  Close
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-slate-600">
                <span className="font-semibold text-slate-900">Report ID:</span> {report.id}
              </div>
              <div className="text-xs text-slate-600">
                <span className="font-semibold text-slate-900">Analyzed:</span> {formatDateTime(report.analyzedAt)}
              </div>
            </div>

            {pdfError ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{pdfError}</div>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5 sm:p-8">
            <section>
              <div className="text-sm font-semibold text-slate-900">File</div>
              <div className="mt-1 text-sm text-slate-800">
                <span className="font-semibold">{report.filename}</span> • {report.language}
              </div>
            </section>

            <section>
              <div className="text-sm font-semibold text-slate-900">Executive summary</div>
              <div className="mt-2 text-[13px] leading-relaxed text-slate-800">{report.summary}</div>
            </section>

            <section>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <div className="text-sm font-semibold text-slate-900">Overall quality score</div>
                  <div className="mt-1 text-xs text-slate-600">Heuristic, best-effort only.</div>
                </div>
                <div className="text-3xl font-bold text-slate-900">{report.overallQualityScore}/100</div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-3">
                  <div className="text-[11px] text-slate-500">Readability</div>
                  <div className="mt-1 text-lg font-semibold text-slate-900">{report.qualityComponents.readability}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-3">
                  <div className="text-[11px] text-slate-500">Maintainability</div>
                  <div className="mt-1 text-lg font-semibold text-slate-900">{report.qualityComponents.maintainability}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-3">
                  <div className="text-[11px] text-slate-500">Complexity</div>
                  <div className="mt-1 text-lg font-semibold text-slate-900">{report.qualityComponents.complexity}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-3">
                  <div className="text-[11px] text-slate-500">Safety (heuristic)</div>
                  <div className="mt-1 text-lg font-semibold text-slate-900">{report.qualityComponents.safety}</div>
                </div>
              </div>
            </section>

            {report.codeMetrics ? (
              <section>
                <div className="text-sm font-semibold text-slate-900">Code metrics</div>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="text-[11px] text-slate-500">Total lines</div>
                    <div className="mt-1 text-lg font-semibold text-slate-900">{report.codeMetrics.totalLines}</div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="text-[11px] text-slate-500">Functions</div>
                    <div className="mt-1 text-lg font-semibold text-slate-900">{report.codeMetrics.numFunctions}</div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="text-[11px] text-slate-500">Cyclomatic (max)</div>
                    <div className="mt-1 text-lg font-semibold text-slate-900">{report.codeMetrics.complexity.maxCyclomaticComplexity}</div>
                  </div>
                </div>
                <div className="mt-3 text-xs text-slate-600">Metrics are derived via AST parsing/heuristics (no execution).</div>
              </section>
            ) : null}

            <section>
              <div className="text-sm font-semibold text-slate-900">Severity distribution (static rules)</div>
              <div className="mt-2">
                <SeverityDistributionCard dist={dist} />
              </div>
            </section>

            <section>
              <div className="text-sm font-semibold text-slate-900">Detailed static security findings</div>
              <div className="mt-2 text-xs text-slate-600">AST-based defensive checks (best-effort).</div>
              <div className="mt-3 space-y-3">
                {securityFindings.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700">No static security findings for this run.</div>
                ) : (
                  securityFindings.map((f) => <FindingCard key={`${f.ruleId}:${f.filename}:${f.line}:${f.column}`} f={f} />)
                )}
              </div>
            </section>

            <section>
              <div className="text-sm font-semibold text-slate-900">Detailed static bug findings</div>
              <div className="mt-2 text-xs text-slate-600">AST-based bug detection (best-effort).</div>
              <div className="mt-3 space-y-3">
                {bugFindings.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700">No static bug findings for this run.</div>
                ) : (
                  bugFindings.map((f) => <FindingCard key={`${f.ruleId}:${f.filename}:${f.line}:${f.column}`} f={f} />)
                )}
              </div>
            </section>

            <section>
              <div className="text-sm font-semibold text-slate-900">Heuristic quality findings</div>
              <div className="mt-3 space-y-3">
                {report.heuristicQualityFindings.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700">No heuristic quality findings reported for this run.</div>
                ) : (
                  report.heuristicQualityFindings.map((q) => (
                    <div key={q.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <div className="text-sm font-semibold text-slate-900">{q.title}</div>
                          <div className="mt-1 text-xs text-slate-600">{q.id}</div>
                        </div>
                        <SeverityBadge severity={q.severity} />
                      </div>
                      <div className="mt-2 text-[13px] text-slate-800">
                        <div className="font-semibold text-slate-900">Recommendation</div>
                        <div className="mt-1">{q.recommendation}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {hasAi ? (
              <section>
                <div className="text-sm font-semibold text-slate-900">AI-generated recommendations</div>
                <div className="mt-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                  <div className="font-semibold">Human review notice</div>
                  <div className="mt-1 text-slate-700">AI-generated recommendations may be inaccurate and require human review.</div>
                </div>

                <div className="mt-4">
                  <div className="text-xs text-slate-600">Executive note</div>
                  <div className="mt-1 text-[13px] text-slate-800">{ai?.summary}</div>
                </div>

                {aiSuggestions.length === 0 ? (
                  <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
                    No meaningful AI recommendations were generated for this run.
                  </div>
                ) : (
                  <div className="mt-4 space-y-3">
                    {aiSuggestions.map((s) => {
                      const hasRuleRef = typeof s.relatedRuleId === 'string';
                      const hasValidated = typeof s.lineNumber === 'number' && hasRuleRef;
                      return (
                        <div key={s.id} className="dg-finding-card rounded-2xl border border-slate-200 bg-white p-4">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-slate-900">{s.title}</div>
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <span className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                                  {s.category}
                                </span>
                                <span className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                                  {s.priority}
                                </span>
                                <span className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                                  {hasValidated ? 'Validated reference' : hasRuleRef ? 'Grounded rule (line unverified)' : 'Unverified AI recommendation'}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="mt-3 text-[13px] text-slate-800">
                            <div className="font-semibold text-slate-900">Explanation</div>
                            <div className="mt-1 whitespace-pre-wrap">{s.explanation}</div>
                          </div>

                          <div className="mt-3 text-[13px] text-slate-800">
                            <div className="font-semibold text-slate-900">Recommendation</div>
                            <div className="mt-1 whitespace-pre-wrap">{s.recommendation}</div>
                          </div>

                          {hasValidated ? (
                            <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-[12px] text-slate-700">
                              <div>
                                <span className="font-semibold">Validated reference:</span> line {s.lineNumber} • {s.relatedRuleId}
                              </div>
                              <div className="mt-1 text-slate-600">Validated rule/line references do not guarantee recommendation correctness.</div>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-4">
                  <div className="text-xs font-semibold text-slate-900">AI limitations</div>
                  <ul className="mt-2 space-y-1 text-[13px] text-slate-700">
                    {(ai?.limitations ?? [])
                      .filter((l) => !/require human review/i.test(l))
                      .map((l, idx) => (
                        <li key={`${idx}-${l}`}>• {l}</li>
                      ))}
                  </ul>
                </div>
              </section>
            ) : null}

            {report.omega && (
              <section>
                <div className="text-sm font-semibold text-slate-900">
                  Omega Multi-Agent Advisory
                </div>

                <div className="mt-3 rounded-2xl border border-cyan-200 bg-cyan-50 p-4">
                  <div className="text-sm font-semibold text-cyan-900">
                    Output validation passed
                  </div>
                  <div className="mt-1 text-xs text-slate-700">
                    Reviewed {report.omega.reviewedFindings} of {report.omega.totalFindings} static findings.
                  </div>
                  {report.omega.truncated && (
                    <div className="mt-2 text-xs text-amber-800">
                      Review limited to a subset of findings.
                    </div>
                  )}
                </div>

                {report.omega.advisories.length === 0 && (
                  <div className="mt-3 text-sm text-slate-700">
                    No supported static findings to review.
                  </div>
                )}

                <div className="mt-4 space-y-3">
                  {report.omega.advisories.map((item) => (
                    <div
                      key={item.findingId}
                      className="dg-finding-card rounded-2xl border border-slate-200 bg-white p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-slate-900">
                          {item.title}
                        </div>
                        <SeverityBadge severity={item.severity} />
                      </div>

                      <div className="mt-2 text-xs text-slate-600">
                        Finding ID: {item.findingId}
                      </div>

                      <div className="mt-3 text-[13px] text-slate-800">
                        <div className="font-semibold">Explanation</div>
                        <div className="mt-1 whitespace-pre-wrap break-words">
                          {item.explanation}
                        </div>
                      </div>

                      <div className="mt-3 text-[13px] text-slate-800">
                        <div className="font-semibold">Recommendation</div>
                        <div className="mt-1 whitespace-pre-wrap break-words">
                          {item.recommendation}
                        </div>
                      </div>

                      <div className="mt-3 text-xs text-slate-600">
                        Agent assessment: {item.validationStatus}
                      </div>

                      <div className="mt-2 text-xs text-slate-600">
                        {item.limitations}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                  <div className="text-sm font-semibold text-amber-900">
                    Omega limitations
                  </div>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-700">
                    {report.omega.limitations.map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                </div>
              </section>
            )}

            <section>
              <div className="text-sm font-semibold text-slate-900">Analysis limitations & privacy notice</div>
              <div className="mt-2 text-xs text-slate-600">Static analysis is best-effort and does not guarantee security.</div>

              <div className="mt-3 space-y-2">
                {(report.staticAnalysisLimitations ?? []).length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700">No static analysis limitations were provided for this run.</div>
                ) : (
                  <ul className="space-y-1 text-[13px] text-slate-700">
                    {report.staticAnalysisLimitations.map((l) => (
                      <li key={l}>• {l}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 text-[13px] text-slate-700">
                Credential detection and redaction are <span className="font-semibold">best-effort</span> (not guaranteed). The backend masks obvious secret-like literals, but human review is still required.
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
