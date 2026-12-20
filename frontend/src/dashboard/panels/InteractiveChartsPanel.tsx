import { useMemo, useState } from 'react';
import type { AnalysisPhase } from '../types';
import type { AnalyzeResponse } from '../../services/api';
import { EmptyState, LoadingState } from '../components/States';
import { PremiumCard } from '../components/PremiumCard';

// Recharts compatibility note:
// This project uses recharts@2.12.7. If you later upgrade/rework chart types,
// consider upgrading to a newer Recharts 2.x/3.x for improved bug fixes and TypeScript typings.
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  BarChart,
  Bar
} from 'recharts';

type Range = 'all' | 'top';

export function InteractiveChartsPanel({
  phase,
  analysis
}: {
  phase: AnalysisPhase;
  analysis: AnalyzeResponse | null;
}) {
  const [range, setRange] = useState<Range>('all');

  const functions = analysis?.metrics?.functions ?? [];

  const slicedFunctions = useMemo(() => {
    if (range === 'top') return functions.slice(0, 5);
    return functions;
  }, [range, functions]);

  const cyclomaticData = useMemo(() => {
    return slicedFunctions.map((f, idx) => ({
      idx: idx + 1,
      name: f.name,
      cyclomatic: f.cyclomaticComplexity
    }));
  }, [slicedFunctions]);

  const lengthData = useMemo(() => {
    return slicedFunctions.map((f, idx) => ({
      idx: idx + 1,
      name: f.name,
      loc: f.loc
    }));
  }, [slicedFunctions]);

  if (phase === 'idle') {
    return <EmptyState title="Charts are ready" hint="Run analysis to populate real per-function charts." />;
  }

  if (phase === 'loading') {
    return <LoadingState label="Rendering charts (real metrics)…" />;
  }

  if (phase === 'error') {
    return <EmptyState title="Charts not available" hint="Fix syntax errors and run analysis again." />;
  }

  if (!functions || functions.length === 0) {
    return <EmptyState title="No functions found" hint="The parsed code contains no function-like constructs to chart." />;
  }

  return (
    <div className="space-y-4">
      <PremiumCard>
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="text-sm font-semibold">Cyclomatic complexity per function</div>
            <div className="mt-1 text-xs text-slate-400">Interactive chart based on AST traversal (heuristic).</div>
          </div>
          <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 p-1">
            <button
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${range === 'all' ? 'bg-white/10 text-slate-100' : 'text-slate-300 hover:bg-white/5'}`}
              onClick={() => setRange('all')}
            >
              All
            </button>
            <button
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${range === 'top' ? 'bg-white/10 text-slate-100' : 'text-slate-300 hover:bg-white/5'}`}
              onClick={() => setRange('top')}
            >
              Top 5
            </button>
          </div>
        </div>

        <div className="mt-4 h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={cyclomaticData} margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
              <CartesianGrid strokeDasharray="4 4" stroke="rgba(255,255,255,0.12)" />
              <XAxis dataKey="idx" stroke="rgba(203,213,225,0.8)" />
              <YAxis stroke="rgba(203,213,225,0.8)" />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'rgba(2,6,23,0.85)',
                  border: '1px solid rgba(255,255,255,0.15)',
                  color: '#e2e8f0'
                }}
                formatter={(v: any) => [`${v}`, 'Cyclomatic']}
                labelFormatter={(label: any) => `Function #${label}`}
              />
              <Legend />
              <Line
                type="monotone"
                dataKey="cyclomatic"
                name="Cyclomatic"
                stroke="#22d3ee"
                strokeWidth={2}
                dot={{ r: 3 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </PremiumCard>

      <PremiumCard>
        <div className="flex items-center justify-between gap-3">
          <div className="text-sm font-semibold">Function length (LOC)</div>
          <div className="text-xs text-slate-400">No fabricated findings. Derived from node spans.</div>
        </div>

        <div className="mt-4 h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={lengthData} margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
              <CartesianGrid strokeDasharray="4 4" stroke="rgba(255,255,255,0.12)" />
              <XAxis dataKey="idx" stroke="rgba(203,213,225,0.8)" />
              <YAxis stroke="rgba(203,213,225,0.8)" />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'rgba(2,6,23,0.85)',
                  border: '1px solid rgba(255,255,255,0.15)',
                  color: '#e2e8f0'
                }}
              />
              <Legend />
              <Bar dataKey="loc" fill="#60a5fa" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </PremiumCard>
    </div>
  );
}
