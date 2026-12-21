import { useEffect, useState } from 'react';
import { getHealth } from '../services/api';

type HealthState =
  | { status: 'loading' }
  | { status: 'ok'; value: string }
  | { status: 'error'; message: string };

export function HealthStatus() {
  const [state, setState] = useState<HealthState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;

    async function run() {
      try {
        const res = await getHealth();
        if (cancelled) return;
        setState({ status: 'ok', value: res.status });
      } catch (e) {
        if (cancelled) return;
        setState({ status: 'error', message: e instanceof Error ? e.message : 'Unknown error' });
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === 'loading') {
    return (
      <div className="text-sm text-slate-300">
        <span className="inline-flex h-2 w-2 animate-pulse rounded-full bg-cyan-400" />
        <span className="ml-2">Checking backend…</span>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="text-sm text-rose-300">
        Backend error: <span className="text-rose-200/90">{state.message}</span>
      </div>
    );
  }

  return (
    <div className="text-sm">
      <span className="rounded-lg border border-cyan-400/30 bg-cyan-400/10 px-2.5 py-1 font-medium text-cyan-100">
        Backend health: {state.value}
      </span>
    </div>
  );
}
