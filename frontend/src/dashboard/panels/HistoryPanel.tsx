import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import type { AnalysisPhase, HistoryItem } from '../types';
import { EmptyState } from '../components/States';
import { PremiumCard } from '../components/PremiumCard';
const ReportPreview = lazy(() => import('../components/ReportPreview').then((m) => ({
  default: m.ReportPreview
})));

function fmtTime(iso: string) {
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

function SeverityBadge({ severity }: { severity: 'low' | 'medium' | 'high' }) {
  const cls =
    severity === 'high'
      ? 'border-rose-400/30 bg-rose-400/10 text-rose-100'
      : severity === 'medium'
        ? 'border-amber-400/30 bg-amber-400/10 text-amber-100'
        : 'border-cyan-400/30 bg-cyan-400/10 text-cyan-100';

  return <span className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold ${cls}`}>{severity}</span>;
}

export function HistoryPanel({
  phase,
  history
}: {
  phase: AnalysisPhase;
  history: HistoryItem[];
  analysis?: unknown;
}) {
  const [selectedId, setSelectedId] = useState<string>(() => history[0]?.id ?? '');
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  const selected = useMemo(
    () => history.find((h) => h.id === selectedId) ?? history[0],
    [history, selectedId]
  );

  useEffect(() => {
    if (!isPreviewOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsPreviewOpen(false);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPreviewOpen]);

  if (!selected) {
    return <EmptyState title="No history yet" hint="Run analysis to generate real analysis runs." />;
  }

  const previewOverlay = isPreviewOpen ? (
    <Suspense fallback={null}>
      <ReportPreview report={selected} onClose={() => setIsPreviewOpen(false)} />
    </Suspense>
  ) : null;

  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <PremiumCard className="lg:col-span-1">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">Runs</div>
            <div className="mt-1 text-xs text-slate-400">Real static analysis runs</div>
          </div>
          <div className="text-xs text-slate-400">Total {history.length}</div>
        </div>

        <div className="mt-4 space-y-2">
          {history.map((h) => {
            const active = h.id === selected.id;
            return (
              <button
                key={h.id}
                className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                  active
                    ? 'border-cyan-400/30 bg-cyan-400/10'
                    : 'border-white/10 bg-white/5 hover:bg-white/10'
                }`}
                onClick={() => setSelectedId(h.id)}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="text-xs font-semibold text-slate-100">{h.filename}</div>
                  <div className="text-[11px] text-slate-400">{h.language}</div>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">{fmtTime(h.analyzedAt)}</div>
                <div className="mt-1 line-clamp-2 text-[11px] text-slate-300">{h.summary}</div>
              </button>
            );
          })}
        </div>

        <div className="mt-4 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-400">
          {phase === 'loading' ? 'Analysis report is being generated…' : 'Select a run to view its findings.'}
        </div>
      </PremiumCard>

      <div className="lg:col-span-2 space-y-4">
        <PremiumCard className="bg-gradient-to-br from-cyan-400/10 to-purple-500/10">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-sm font-semibold">Report summary</div>
              <div className="mt-2 text-sm text-slate-300">{selected.summary}</div>
              <div className="mt-2 text-xs text-slate-400">Analyzed: {fmtTime(selected.analyzedAt)}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
              <div className="text-xs text-slate-400">Quality score</div>
              <div className="mt-1 text-lg font-semibold">{selected.overallQualityScore}/100</div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <QualityComponentChip label="Read" value={selected.qualityComponents.readability} />
            <QualityComponentChip label="Maintain" value={selected.qualityComponents.maintainability} />
            <QualityComponentChip label="Complex" value={selected.qualityComponents.complexity} />
            <QualityComponentChip label="Safety" value={selected.qualityComponents.safety} />
          </div>
        </PremiumCard>

        <PremiumCard className="bg-white/5">
          <div className="text-sm font-semibold">Top heuristic findings</div>
          <div className="mt-3 space-y-2">
            {selected.topHeuristicFindings.length === 0 ? (
              <div className="text-sm text-slate-300">No findings reported for this run.</div>
            ) : (
              selected.topHeuristicFindings.slice(0, 4).map((f) => (
                <div key={f.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold">{f.title}</div>
                      <div className="mt-1 text-xs text-slate-400">{f.id}</div>
                    </div>
                    <SeverityBadge severity={f.severity} />
                  </div>
                  <div className="mt-2 text-xs text-slate-200">
                    <span className="font-semibold text-slate-100">Recommendation:</span> {f.recommendation}
                  </div>
                </div>
              ))
            )}
          </div>
        </PremiumCard>

        <PremiumCard>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-semibold">Report details</div>
              <div className="mt-1 text-sm text-slate-300">
                Static findings + quality + (optional) AI recommendations for this specific analysis run.
              </div>
            </div>
            <button
              type="button"
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
              onClick={() => setIsPreviewOpen(true)}
            >
              View Full Report
            </button>
          </div>
        </PremiumCard>
      {selected.ai ? (
        <PremiumCard>
          <div className="text-sm font-semibold">AI recommendations (Ollama)</div>
          <div className="mt-2 text-sm text-slate-300">{selected.ai.summary}</div>

          <div className="mt-3 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3">
            <div className="text-xs font-semibold text-amber-100">Human review notice</div>
            <div className="mt-1 text-xs text-slate-300">
              AI-generated recommendations may be inaccurate and require human review.
            </div>
          </div>

          <div className="mt-3">
            <div className="text-xs font-semibold text-slate-200">Validated vs unverified AI recommendations</div>
            <div className="mt-2 space-y-3">
              {selected.ai.suggestions.map((s) => {
                const hasValidated = typeof s.lineNumber === 'number' && typeof s.relatedRuleId === 'string';

                const catCls =
                  s.category === 'security'
                    ? 'border-rose-400/30 bg-rose-400/10 text-rose-100'
                    : s.category === 'correctness'
                      ? 'border-amber-400/30 bg-amber-400/10 text-amber-100'
                      : s.category === 'performance'
                        ? 'border-cyan-400/30 bg-cyan-400/10 text-cyan-100'
                        : s.category === 'maintainability'
                          ? 'border-blue-400/30 bg-blue-400/10 text-blue-100'
                          : 'border-purple-400/30 bg-purple-400/10 text-purple-100';

                const prCls =
                  s.priority === 'high'
                    ? 'border-rose-400/30 bg-rose-400/10 text-rose-100'
                    : s.priority === 'medium'
                      ? 'border-amber-400/30 bg-amber-400/10 text-amber-100'
                      : 'border-cyan-400/30 bg-cyan-400/10 text-cyan-100';

                return (
                  <div key={s.id} className="rounded-2xl border border-white/10 bg-white/5 p-4">
                    <div className="flex flex-col gap-2">
                      <div className="text-sm font-semibold text-slate-100">{s.title}</div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold ${catCls}`}>{s.category}</span>
                        <span className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold ${prCls}`}>{s.priority}</span>
                        <span className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200">
                          {hasValidated ? 'Validated reference' : 'Unverified AI recommendation'}
                        </span>
                      </div>

                      <div className="mt-1 text-xs font-semibold text-slate-200">Explanation</div>
                      <div className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-300">{s.explanation}</div>

                      <div className="mt-1 text-xs font-semibold text-slate-200">Recommendation</div>
                      <div className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-300">{s.recommendation}</div>

                      {hasValidated ? (
                        <div className="mt-2 rounded-xl border border-white/10 bg-black/10 p-3 text-[11px] text-slate-300">
                          <span className="font-semibold text-slate-200">Validated reference:</span>{' '}
                          line {s.lineNumber} • {s.relatedRuleId}
                          <div className="mt-2 text-[11px] text-slate-400">
                            Validated rule/line references do not guarantee recommendation correctness.
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}

              {selected.ai.suggestions.length === 0 ? (
                <div className="text-sm text-slate-300">No meaningful AI improvements were generated for this run.</div>
              ) : null}
            </div>
          </div>

          <div className="mt-3">
            <div className="text-xs font-semibold text-slate-200">AI limitations</div>
            <ul className="mt-2 space-y-1 text-xs text-slate-300">
              {(selected.ai.limitations ?? [])
                .filter((l) => !/require human review/i.test(l))
                .map((l) => (
                  <li key={l}>• {l}</li>
                ))}
            </ul>
          </div>
        </PremiumCard>
      ) : null}

      </div>
    </div>

      {previewOverlay}
    </>
  );
}

function QualityComponentChip({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 px-3 py-2">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className="mt-1 text-lg font-semibold text-slate-100">{value}</div>
    </div>
  );
}
