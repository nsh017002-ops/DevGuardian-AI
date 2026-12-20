import type { ReportSnapshot } from './reportModel';

export type AnalysisPhase = 'idle' | 'loading' | 'ready' | 'error';

export type Severity = 'critical' | 'high' | 'medium' | 'low';

// (History data model moved to reportModel.ts)

export type QualityMetric = {
  label: string;
  value: number; // 0..100
  description: string;
  gradientClass: string;
};


// History items are snapshots of a single static analysis run,
// optionally enriched with AI suggestions later.
export type HistoryItem = ReportSnapshot;
