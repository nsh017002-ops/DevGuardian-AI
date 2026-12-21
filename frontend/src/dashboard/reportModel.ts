import type { OmegaAdvisory } from '../services/omegaApi';
import type {
  AnalysisMetrics,
  AiSuggestion,
  AiSuggestionsOutput,
  QualityFinding,
  QualityScore,
  RuleFinding
} from '../services/api';

export type SupportedLanguage = 'typescript' | 'javascript';

export type SeverityDistribution = {
  low: number;
  medium: number;
  high: number;
};

export type StaticFindingsSnapshot = {
  bugFindings: RuleFinding[];
  securityFindings: RuleFinding[];
  severityDistribution: SeverityDistribution;
};

export type AiReportSnapshot = {
  summary: string;
  suggestions: AiSuggestion[];
  limitations: string[];
};

// A typed, reusable snapshot of a single analysis run.
// This is designed to be exported later (JSON/PDF) without including raw source code.
export type OmegaReportSnapshot = {
  advisories: OmegaAdvisory[];
  totalFindings: number;
  reviewedFindings: number;
  truncated: boolean;
  limitations: string[];
};

export type ReportSnapshot = {
  // Unique report ID
  id: string;

  // Filename and programming language
  filename: string;
  language: SupportedLanguage;

  // Analysis timestamp
  analyzedAt: string;

  // Overall quality and component scores
  overallQualityScore: number;
  qualityComponents: QualityScore['components'];
  heuristicQualityFindings: QualityFinding[];
  staticAnalysisLimitations: string[];

  // Code metrics
  codeMetrics?: AnalysisMetrics;

  // Static bug + security findings
  staticFindings: StaticFindingsSnapshot;

  // Optional AI suggestions (must be associated with the specific analysis run)
  ai?: AiReportSnapshot;

  omega?: OmegaReportSnapshot;

  // Human-facing summary used by the dashboard history list
  summary: string;

  // UI convenience: top heuristic findings (does not change export semantics)
  topHeuristicFindings: Array<{
    id: string;
    title: string;
    severity: QualityFinding['severity'];
    recommendation: string;
  }>;
};

export function toAiReportSnapshot(ai: AiSuggestionsOutput): AiReportSnapshot {
  return {
    summary: ai.summary,
    suggestions: ai.suggestions,
    limitations: ai.limitations
  };
}
