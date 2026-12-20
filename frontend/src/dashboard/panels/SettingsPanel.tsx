import { useState } from 'react';
import { PremiumCard } from '../components/PremiumCard';

export function SettingsPanel() {
  const [autoSuggest, setAutoSuggest] = useState(true);
  const [compactMode, setCompactMode] = useState(false);
  const [showDemoLabels, setShowDemoLabels] = useState(true);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <PremiumCard className="lg:col-span-1">
        <div className="text-sm font-semibold">Dashboard preferences</div>
        <div className="mt-1 text-xs text-slate-400">UI-only toggles for dashboard preferences.</div>

        <div className="mt-4 space-y-3">
          <ToggleRow
            label="Auto-show AI suggestions"
            description="Auto-show AI suggestions after analysis runs (UI-only; click Generate in the AI panel for real output)."
            checked={autoSuggest}
            onChange={setAutoSuggest}
          />
          <ToggleRow
            label="Compact layout"
            description="Reduce spacing for a denser view."
            checked={compactMode}
            onChange={setCompactMode}
          />
          <ToggleRow
            label="Show preview labels"
            description="Show UI preview labels in panels (for demo/UX visibility only)."
            checked={showDemoLabels}
            onChange={setShowDemoLabels}
          />
        </div>
      </PremiumCard>

      <PremiumCard className="lg:col-span-2">
        <div className="text-sm font-semibold">What these settings will control</div>
        <div className="mt-2 text-sm text-slate-300">
          These toggles affect the UI presentation only. Analysis/generation behavior is driven by the live backend.
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <PreferencePreview title="Analysis outputs" value={showDemoLabels ? 'Preview labels ON' : 'Preview labels OFF'} />
          <PreferencePreview title="Suggestion flow" value={autoSuggest ? 'Auto-display enabled' : 'Manual only'} />
          <PreferencePreview title="Layout density" value={compactMode ? 'Compact mode' : 'Comfort mode'} />
          <PreferencePreview title="Safety" value="Never executes uploaded code" />
        </div>

        <div className="mt-4 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-400">
          Credential detection & redaction are best-effort (not guaranteed). The backend masks obvious secret-like literals, but human review is still required.
        </div>
      </PremiumCard>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-2xl border border-white/10 bg-white/5 p-3 transition hover:bg-white/10">
      <div>
        <div className="text-sm font-semibold">{label}</div>
        <div className="mt-1 text-xs text-slate-400">{description}</div>
      </div>
      <input
        type="checkbox"
        className="mt-1 h-5 w-5 accent-cyan-400"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

function PreferencePreview({ title, value }: { title: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <div className="text-xs text-slate-400">{title}</div>
      <div className="mt-2 text-sm font-semibold text-slate-100">{value}</div>
    </div>
  );
}
