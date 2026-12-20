import type { AnalysisPhase } from '../types';
import type { AnalyzeResponse } from '../../services/api';
import { PremiumCard } from '../components/PremiumCard';
import { RuleFindingsList } from '../components/RuleFindingsList';

export function BugDetectionPanel({
  phase,
  analysis
}: {
  phase: AnalysisPhase;
  analysis: AnalyzeResponse | null;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div className="lg:col-span-1">
        <RuleFindingsList phase={phase} analysis={analysis} defaultCategory="bug" />
      </div>

      <PremiumCard>
        <div className="text-sm font-semibold">How to read these bug findings</div>
        <div className="mt-2 text-sm text-slate-300">
          Findings are produced by static AST rules (no execution). Items labeled as
          <span className="font-semibold text-amber-100"> potential risk</span> are heuristic/possible issues.
          High-confidence items are more reliable but still not a full formal proof.
        </div>

        <div className="mt-3 rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-slate-400">
          Recommended remediation is provided by the backend rule definitions.
        </div>
      </PremiumCard>
    </div>
  );
}
