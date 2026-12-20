import { useEffect, useState } from 'react';

import type { AnalysisPhase } from '../types';
import type { AnalyzeResponse } from '../../services/api';
import { PremiumCard } from '../components/PremiumCard';

export function DashboardOverview({
  phase,
  analysis
}: {
  phase: AnalysisPhase;
  analysis: AnalyzeResponse | null;
}) {
  const [recharts, setRecharts] = useState<any | null>(null);

  const shouldLoadCharts = phase === 'ready';

  useEffect(() => {
    if (!shouldLoadCharts) return;
    if (recharts) return;

    import('recharts')
      .then((m) => setRecharts(m))
      .catch(() => {
        // If recharts fails to load, fall back to no chart rather than breaking dashboard.
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldLoadCharts]);

  const statusLabel =
    phase === 'idle'
      ? 'Waiting for code input'
      : phase === 'loading'
        ? 'Running static analysis…'
        : phase === 'ready'
          ? 'Analysis ready'
          : 'Action required';

  const statusTone =
    phase === 'ready'
      ? 'text-cyan-100'
      : phase === 'loading'
        ? 'text-blue-100'
        : phase === 'error'
          ? 'text-rose-200'
          : 'text-slate-200';

  const qualityScore = analysis?.quality?.score;
  const metrics = analysis?.metrics;

  const ruleFindings = analysis?.ruleFindings ?? [];
  const totalFindings = ruleFindings.length;
  const confirmedFindings = ruleFindings.filter((f) => f.confidence === 'high').length;
  const heuristicFindings = totalFindings - confirmedFindings;

  const bySeverity = ruleFindings.reduce(
    (acc, f) => {
      acc[f.severity] += 1;
      return acc;
    },
    { low: 0, medium: 0, high: 0 } as Record<'low' | 'medium' | 'high', number>
  );

  const severityChartData = [
    { name: 'high', count: bySeverity.high, color: '#f87171' },
    { name: 'medium', count: bySeverity.medium, color: '#fbbf24' },
    { name: 'low', count: bySeverity.low, color: '#22d3ee' }
  ];

  const totalLines = metrics?.totalLines ?? 0;
  const numFunctions = metrics?.numFunctions ?? 0;
  const numVariables = metrics?.numVariables ?? 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <PremiumCard className="bg-gradient-to-br from-cyan-400/10 to-blue-500/10">
        <div className="text-xs text-slate-300">Current status</div>
        <div className={`mt-2 text-lg font-semibold ${statusTone}`}>{statusLabel}</div>
        <div className="mt-3 text-xs text-slate-400">
          No code execution—only static parsing & metrics.
          {phase === 'ready' ? ` • Findings: ${totalFindings} (high confidence ${confirmedFindings})` : ''}
        </div>
      </PremiumCard>

      <PremiumCard className="bg-gradient-to-br from-blue-500/10 to-purple-500/10">
        <div className="text-xs text-slate-300">Quality score</div>
        <div className="mt-2 text-lg font-semibold text-slate-100">
          {phase === 'ready' && qualityScore !== undefined ? `${qualityScore}/100` : '—'}
        </div>
        <div className="mt-3 text-xs text-slate-400">Heuristic scoring with documented limitations.</div>
      </PremiumCard>

      <PremiumCard className="bg-gradient-to-br from-purple-500/10 to-cyan-500/10">
        <div className="text-xs text-slate-300">Parsed code stats</div>
        <div className="mt-2 text-lg font-semibold text-slate-100">{phase === 'ready' ? `${totalLines} lines` : '—'}</div>
        <div className="mt-3 text-xs text-slate-400">
          {phase === 'ready' ? `Functions ${numFunctions} • Vars ${numVariables}` : 'Run analysis to populate metrics.'}
        </div>
      </PremiumCard>

      <PremiumCard className="bg-gradient-to-br from-white/5 to-white/0">
        <div className="text-xs text-slate-300">What’s next</div>
        <div className="mt-2 text-lg font-semibold text-slate-100">Analyze code</div>
        <div className="mt-3 text-xs text-slate-400">Upload a file or paste code to generate real metrics and recommendations.</div>
      </PremiumCard>
      </div>

      {phase === 'ready' ? (
        <PremiumCard className="bg-gradient-to-br from-white/5 to-white/0">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <div className="text-sm font-semibold">Severity distribution (rule findings)</div>
              <div className="mt-1 text-xs text-slate-400">
                High confidence: {confirmedFindings} • Potential/heuristic: {heuristicFindings}
              </div>
            </div>
            <div className="text-xs text-slate-400">Total: {totalFindings}</div>
          </div>

          {totalFindings === 0 ? (
            <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-slate-300">
              No findings matched the configured static rules. This does not guarantee security.
            </div>
          ) : (
            <div className="mt-4 h-64">
              {recharts ? (
                <recharts.ResponsiveContainer width="100%" height="100%">
                  <recharts.BarChart
                    data={severityChartData}
                    margin={{ top: 10, right: 20, bottom: 10, left: 0 }}
                  >
                    <recharts.CartesianGrid
                      strokeDasharray="4 4"
                      stroke="rgba(255,255,255,0.12)"
                    />
                    <recharts.XAxis dataKey="name" stroke="rgba(203,213,225,0.8)" />
                    <recharts.YAxis stroke="rgba(203,213,225,0.8)" allowDecimals={false} />
                    <recharts.Tooltip
                      contentStyle={{
                        backgroundColor: 'rgba(2,6,23,0.85)',
                        border: '1px solid rgba(255,255,255,0.15)',
                        color: '#e2e8f0'
                      }}
                      formatter={(v: any) => [`${v}`, 'Count']}
                      labelFormatter={(label: any) => `Severity: ${label}`}
                    />
                    <recharts.Bar dataKey="count" isAnimationActive={false}>
                      {severityChartData.map((d) => (
                        <recharts.Cell key={d.name} fill={d.color} />
                      ))}
                    </recharts.Bar>
                  </recharts.BarChart>
                </recharts.ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center rounded-xl border border-white/10 bg-white/5 text-xs text-slate-400">
                  Loading chart…
                </div>
              )}
            </div>
          )}
        </PremiumCard>
      ) : null}
    </div>
  );
}
