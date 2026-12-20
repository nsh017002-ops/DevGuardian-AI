import { PremiumCard } from '../components/PremiumCard';
import { HealthStatus } from '../../components/HealthStatus';

export function BackendStatusPanel() {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <PremiumCard className="bg-gradient-to-br from-cyan-400/10 to-purple-500/10">
        <div className="text-sm font-semibold">Live backend health</div>
        <div className="mt-2 text-xs text-slate-300">
          This status is fetched from the existing endpoint <span className="font-mono">/api/health</span>.
        </div>

        <div className="mt-4">
          <HealthStatus />
        </div>

        <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-slate-400">
          This dashboard uses the same endpoint for connectivity. Analysis results are produced by static parsing/heuristics.
        </div>
      </PremiumCard>

      <PremiumCard>
        <div className="text-sm font-semibold">Connection expectations</div>
        <div className="mt-2 text-sm text-slate-300">
          When the analysis engine lands, your upload/paste requests will use the same live backend connection.
        </div>

        <ul className="mt-4 space-y-2 text-sm text-slate-200">
          <li className="flex items-start gap-2">
            <span className="mt-1 h-2 w-2 rounded-full bg-cyan-400" />
            UI never executes uploaded source code.
          </li>
          <li className="flex items-start gap-2">
            <span className="mt-1 h-2 w-2 rounded-full bg-blue-400" />
            Real quality findings are produced from static parsing/heuristics. Security and bug panels show static rule findings, and AI suggestions are generated locally via Ollama (best-effort; human review required).
          </li>
          <li className="flex items-start gap-2">
            <span className="mt-1 h-2 w-2 rounded-full bg-purple-400" />
            Charts reflect real per-function metrics computed from the AST.
          </li>
        </ul>
      </PremiumCard>
    </div>
  );
}
