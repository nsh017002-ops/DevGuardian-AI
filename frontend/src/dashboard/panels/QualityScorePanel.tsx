import type { AnalysisPhase } from '../types';
import type { AnalyzeResponse } from '../../services/api';
import { LoadingState, EmptyState } from '../components/States';
import { PremiumCard } from '../components/PremiumCard';

function ScoreChip({ value }: { value: number }) {
  const tone =
    value >= 90
      ? 'bg-cyan-400/10 text-cyan-100 border-cyan-400/30'
      : value >= 80
        ? 'bg-blue-500/10 text-blue-100 border-blue-500/30'
        : 'bg-purple-500/10 text-purple-100 border-purple-500/30';

  return (
    <span className={`rounded-xl border px-3 py-1 text-xs font-semibold ${tone}`}>
      {value}/100
    </span>
  );
}

export function QualityScorePanel({
  phase,
  analysis
}: {
  phase: AnalysisPhase;
  analysis: AnalyzeResponse | null;
}) {
  const quality = analysis?.quality;

  if (phase === 'idle') {
    return <EmptyState title="No quality results yet" hint="Run analysis to generate real quality component scores." />;
  }

  if (phase === 'loading') {
    return <LoadingState label="Computing quality metrics…" />;
  }

  if (phase === 'error') {
    return <EmptyState title="Unable to compute quality" hint="Fix syntax errors and run analysis again." />;
  }

  if (!quality) {
    return <EmptyState title="No quality payload" hint="Run analysis to fetch metrics." />;
  }

  const components = [
    {
      key: 'readability',
      label: 'Readability',
      value: quality.components.readability,
      description: 'Heuristic based on comment density and function length.',
      gradient: 'bg-gradient-to-br from-cyan-400/10 to-blue-500/10'
    },
    {
      key: 'maintainability',
      label: 'Maintainability',
      value: quality.components.maintainability,
      description: 'Heuristic based on complexity and nesting depth.',
      gradient: 'bg-gradient-to-br from-blue-500/10 to-purple-500/10'
    },
    {
      key: 'complexity',
      label: 'Complexity',
      value: quality.components.complexity,
      description: 'Scaled from cyclomatic complexity estimates.',
      gradient: 'bg-gradient-to-br from-purple-500/10 to-cyan-500/10'
    },
    {
      key: 'safety',
      label: 'Safety (heuristic)',
      value: quality.components.safety,
      description: "Heuristic safety score: baseline 95, minus 20 for each high-severity security finding, minus 10 for each medium-severity finding, and minus 5 for each low-severity finding. Minimum score: 0. This is not a security guarantee.",
      gradient: 'bg-gradient-to-br from-white/5 to-white/0'
    }
  ] as const;

  return (
    <div className="space-y-4">
      <PremiumCard className="bg-gradient-to-br from-cyan-400/10 to-purple-500/10">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-semibold">Overall quality score</div>
            <div className="mt-1 text-xs text-slate-300">
              Transparent heuristic scoring (0..100). Not a full security scanner.
            </div>
          </div>
          <div className="text-3xl font-bold text-slate-100">{quality.score}/100</div>
        </div>
      </PremiumCard>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        {components.map((c) => (
          <PremiumCard key={c.key} className={c.gradient}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">{c.label}</div>
                <div className="mt-2 text-xs text-slate-300">{c.description}</div>
              </div>
              <ScoreChip value={c.value} />
            </div>

            <div className="mt-4">
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/5">
                <div
                  className="h-2 rounded-full bg-gradient-to-r from-cyan-400 to-purple-500"
                  style={{ width: `${c.value}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                <span>0</span>
                <span>100</span>
              </div>
            </div>
          </PremiumCard>
        ))}
      </div>

      <PremiumCard>
        <div className="text-sm font-semibold">Top heuristic findings</div>
        <div className="mt-2 space-y-3">
          {quality.findings.length === 0 ? (
            <div className="text-sm text-slate-300">No heuristic findings for this run.</div>
          ) : (
            quality.findings.slice(0, 4).map((f) => (
              <div key={f.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold">{f.title}</div>
                    <div className="mt-1 text-xs text-slate-400">{f.id}</div>
                  </div>
                  <span
                    className={
                      f.severity === 'high'
                        ? 'rounded-xl border border-rose-400/30 bg-rose-400/10 px-2.5 py-1 text-[11px] font-semibold text-rose-100'
                        : f.severity === 'medium'
                          ? 'rounded-xl border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-[11px] font-semibold text-amber-100'
                          : 'rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-100'
                    }
                  >
                    {f.severity}
                  </span>
                </div>
                <div className="mt-2 text-xs text-slate-300">{f.description}</div>
                <div className="mt-2 text-xs text-slate-200">
                  <span className="font-semibold text-slate-100">Recommendation:</span> {f.recommendation}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-3">
          <div className="text-xs font-semibold text-slate-100">Limitations</div>
          <ul className="mt-2 space-y-1 text-xs text-slate-300">
            {quality.limitations.slice(0, 4).map((l, idx) => (
              <li key={`${idx}-${l}`}>• {l}</li>
            ))}
          </ul>
        </div>
      </PremiumCard>
    </div>
  );
}
