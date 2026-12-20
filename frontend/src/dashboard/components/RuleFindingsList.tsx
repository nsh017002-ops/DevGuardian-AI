import { useEffect, useMemo, useState } from 'react';
import type { AnalysisPhase } from '../types';
import type { AnalyzeResponse, RuleFinding } from '../../services/api';
import { EmptyState, LoadingState } from './States';
import { PremiumCard } from './PremiumCard';

export type FindingsCategoryFilter = 'all' | 'bug' | 'security';
export type FindingSeverity = 'low' | 'medium' | 'high';

const severityTone = (severity: FindingSeverity) => {
  switch (severity) {
    case 'high':
      return {
        chip: 'border-rose-400/30 bg-rose-400/10 text-rose-100',
        dot: 'bg-rose-300'
      };
    case 'medium':
      return {
        chip: 'border-amber-400/30 bg-amber-400/10 text-amber-100',
        dot: 'bg-amber-300'
      };
    default:
      return {
        chip: 'border-cyan-400/30 bg-cyan-400/10 text-cyan-100',
        dot: 'bg-cyan-300'
      };
  }
};

function confidenceLabel(confidence: RuleFinding['confidence']) {
  if (confidence === 'high') return { text: 'High confidence', cls: 'text-cyan-100' };
  if (confidence === 'medium') return { text: 'Potential risk', cls: 'text-amber-100' };
  return { text: 'Potential risk (low confidence)', cls: 'text-slate-200' };
}

function findingKey(f: RuleFinding) {
  return `${f.ruleId}::${f.filename}:${f.line}:${f.column}`;
}

export function RuleFindingsList({
  phase,
  analysis,
  defaultCategory
}: {
  phase: AnalysisPhase;
  analysis: AnalyzeResponse | null;
  defaultCategory: Extract<RuleFinding['category'], 'bug' | 'security'>;
}) {
  const [categoryFilter, setCategoryFilter] = useState<FindingsCategoryFilter>(defaultCategory);
  const [selectedSeverities, setSelectedSeverities] = useState<Set<FindingSeverity>>(
    () => new Set<FindingSeverity>(['low', 'medium', 'high'])
  );
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const allFindings = analysis?.ruleFindings ?? [];

  const counts = useMemo(() => {
    const confirmed = allFindings.filter((f) => f.confidence === 'high').length;
    const total = allFindings.length;
    const heuristic = total - confirmed;

    const bySeverity: Record<FindingSeverity, number> = {
      low: 0,
      medium: 0,
      high: 0
    };
    for (const f of allFindings) bySeverity[f.severity] += 1;

    return { confirmed, heuristic, total, bySeverity };
  }, [allFindings]);

  const filtered = useMemo(() => {
    let list = allFindings;

    if (categoryFilter !== 'all') {
      list = list.filter((f) => f.category === categoryFilter);
    }

    list = list.filter((f) => selectedSeverities.has(f.severity));

    return list;
  }, [allFindings, categoryFilter, selectedSeverities]);

  const activeCount = filtered.length;

  const toggleSeverity = (s: FindingSeverity) => {
    setSelectedSeverities((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });
  };

  const resetFilters = () => {
    setCategoryFilter(defaultCategory);
    setSelectedSeverities(new Set<FindingSeverity>(['low', 'medium', 'high']));
    setExpanded(new Set());
  };

  // When a new analysis starts, the parent will swap `analysis`.
  // We intentionally keep local filter selections stable but we clear expanded details.
  const analysisId = analysis
    ? `${analysis.language}:${(analysis.ruleFindings ?? [])
        .map((f) => `${f.ruleId}:${f.filename}:${f.line}:${f.column}`)
        .join('|')}`
    : 'none';

  useEffect(() => {
    setExpanded(new Set());
  }, [analysisId]);

  if (phase === 'idle') {
    return (
      <EmptyState
        title="Waiting for source input"
        hint="Paste or upload code, then click Analyze Code to run static checks."
      />
    );
  }

  if (phase === 'loading') {
    return <LoadingState label="Running static security & bug checks…" />;
  }

  if (phase === 'error') {
    return (
      <EmptyState
        title="Analysis failed"
        hint="Fix syntax errors (or re-submit) and run analysis again."
      />
    );
  }

  const noFindings = counts.total === 0;

  return (
    <div className="space-y-4">
      <PremiumCard className="bg-gradient-to-br from-white/5 to-white/0">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <div className="text-sm font-semibold">Rule findings</div>
            <div className="mt-1 text-xs text-slate-300">
              Static AST rules (best-effort). Zero findings does not guarantee the code is secure.
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="rounded-xl border border-white/10 bg-white/5 px-3 py-1 text-xs font-semibold text-slate-100">
                {counts.total} total
              </span>
              <span className="rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-3 py-1 text-xs font-semibold text-cyan-100">
                {counts.confirmed} high confidence
              </span>
              <span className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-100">
                {counts.heuristic} heuristic
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
              onClick={resetFilters}
            >
              Reset
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-white/10 bg-black/10 p-3">
            <div className="text-xs font-semibold text-slate-100">Category</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {(['all', 'bug', 'security'] as FindingsCategoryFilter[]).map((c) => {
                const selected = categoryFilter === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategoryFilter(c)}
                    className={
                      selected
                        ? 'rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-2.5 py-1 text-xs font-semibold text-cyan-100'
                        : 'rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-300 hover:bg-white/10'
                    }
                  >
                    {c === 'all' ? 'All' : c === 'bug' ? 'Bugs' : 'Security'}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-black/10 p-3 md:col-span-2">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-semibold text-slate-100">Severity</div>
              <div className="text-xs text-slate-400">Showing {activeCount}</div>
            </div>

            <div className="mt-2 flex flex-wrap gap-2">
              {(['high', 'medium', 'low'] as FindingSeverity[]).map((s) => {
                const selected = selectedSeverities.has(s);
                const tone = severityTone(s);
                const count = counts.bySeverity[s];
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => toggleSeverity(s)}
                    className={
                      selected
                        ? `rounded-xl border px-2.5 py-1 text-xs font-semibold ${tone.chip}`
                        : 'rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-300 hover:bg-white/10'
                    }
                    aria-pressed={selected}
                  >
                    {s[0].toUpperCase() + s.slice(1)} ({count})
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </PremiumCard>

      {noFindings ? (
        <EmptyState
          title="Analysis completed: zero findings"
          hint="No configured static rules matched. This does not guarantee security."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No findings match selected filters"
          hint="Try different severity/category filters to view additional findings."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((f) => {
            const key = findingKey(f);
            const isOpen = expanded.has(key);
            const tone = severityTone(f.severity);
            const conf = confidenceLabel(f.confidence);

            return (
              <div key={key} className="rounded-2xl border border-white/10 bg-white/5">
                <button
                  type="button"
                  className="w-full text-left"
                  onClick={() => {
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(key)) next.delete(key);
                      else next.add(key);
                      return next;
                    });
                  }}
                >
                  <div className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`mt-0.5 h-2 w-2 rounded-full ${tone.dot}`} />
                        <div className="text-sm font-semibold text-slate-100">{f.title}</div>
                      </div>
                      <div className="mt-1 text-xs text-slate-400">
                        {f.ruleId} • {f.category.toUpperCase()} • {f.filename}:{f.line}:{f.column}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold ${tone.chip}`}>
                          {f.severity}
                        </span>
                        <span className={`rounded-xl border border-white/10 bg-black/10 px-2.5 py-1 text-[11px] font-semibold ${conf.cls}`}>
                          {conf.text} ({f.confidence})
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-400">{isOpen ? 'Hide' : 'Details'}</span>
                      <span className="text-xs text-slate-300">{isOpen ? '−' : '+'}</span>
                    </div>
                  </div>
                </button>

                {isOpen ? (
                  <div className="border-t border-white/10 px-4 pb-4">
                    <div className="mt-3 text-xs text-slate-200">{f.description}</div>
                    <div className="mt-3 text-xs text-slate-300">
                      <span className="font-semibold text-slate-100">Remediation:</span> {f.remediation}
                    </div>
                    <div className="mt-3 text-[11px] text-slate-400">
                      Location: {f.filename}:{f.line}:{f.column}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
