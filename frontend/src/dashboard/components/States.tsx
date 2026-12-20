import { PremiumCard } from './PremiumCard';

export function LoadingState({ label }: { label?: string }) {
  return (
    <PremiumCard>
      <div role="status" aria-live="polite" className="flex items-center gap-3">
        <div className="h-3 w-3 animate-pulse rounded-full bg-cyan-400" />
        <div className="text-sm text-slate-200">{label ?? 'Loading…'}</div>
      </div>
      <div className="mt-3 text-xs text-slate-400">
        Static analysis is running. Please wait for results.
      </div>
    </PremiumCard>
  );
}

export function EmptyState({
  title,
  hint
}: {
  title: string;
  hint: string;
}) {
  return (
    <PremiumCard>
      <div role="status" aria-live="polite">
        <div className="text-sm font-semibold">{title}</div>
        <div className="mt-2 text-sm text-slate-300">{hint}</div>
      </div>
    </PremiumCard>
  );
}

export function ErrorState({ message }: { message: string }) {
  return (
    <PremiumCard className="border-rose-400/30 bg-rose-400/10">
      <div role="alert" aria-live="assertive">
        <div className="text-sm font-semibold text-rose-200">Action needed</div>
        <div className="mt-2 text-sm text-rose-100/90">{message}</div>
      </div>
    </PremiumCard>
  );
}
