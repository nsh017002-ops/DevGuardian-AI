import type { SupportedLanguage } from '../analyzers/analyzeEngine';
import type { Advisory } from '../omegaAdvisoryShared/advisoryOutputValidator';

export type OmegaSeverity = 'low' | 'medium' | 'high';

export type OmegaSanitizedFinding = {
  findingId: string;
  language: SupportedLanguage;
  severity: OmegaSeverity;
  title: string;
  explanation: string;
};

export type OmegaAdvisoriesRequestBody = {
  sourceCode: string;
  language: SupportedLanguage;
};

export type OmegaAdvisoriesApiResult =
  | {
      status: 'validated';
      advisories: Advisory[];
    }
  | {
      status: 'rejected';
      reason: string;
      errors: Array<{ code: string; message: string; path?: string }>;
    }
  | {
      status: 'unavailable';
      reason: string;
      errors: Array<{ code: string; message: string; path?: string }>;
    };
