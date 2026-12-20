export type HealthResponse = {
  status: string;
};

export type SyntaxErrorDetail = {
  message: string;
  line: number;
  column: number;
};

export type FunctionMetrics = {
  name: string;
  loc: number;
  cyclomaticComplexity: number;
  nestingDepth: number;
  decisionPoints: number;
};

export type AnalysisMetrics = {
  totalLines: number;
  blankLines: number;
  commentLines: number;
  numFunctions: number;
  numVariables: number;
  complexity: {
    maxCyclomaticComplexity: number;
    averageCyclomaticComplexity: number;
    decisionPointsTotal: number;
  };
  functionLength: {
    averageFunctionLines: number;
    maxFunctionLines: number;
  };
  nesting: {
    maxNestingDepth: number;
  };
  functions: FunctionMetrics[];
};

export type QualityFinding = {
  id: string;
  title: string;
  severity: 'low' | 'medium' | 'high';
  description: string;
  recommendation: string;
};

export type QualityScore = {
  score: number;
  components: {
    readability: number;
    maintainability: number;
    complexity: number;
    safety: number;
  };
  limitations: string[];
  findings: QualityFinding[];
};

export type RuleFinding = {
  ruleId: string;
  title: string;
  category: 'bug' | 'security';
  severity: 'low' | 'medium' | 'high';
  confidence: 'low' | 'medium' | 'high';
  description: string;

  filename: string;
  line: number; // 1-based
  column: number; // 1-based

  remediation: string;
};

export type AnalyzeResponse = {
  status: 'ok';
  language: 'typescript' | 'javascript';
  syntaxErrors: SyntaxErrorDetail[];
  metrics?: AnalysisMetrics;
  quality?: QualityScore;
  ruleFindings?: RuleFinding[];
};

export type AnalyzeRequestBody = {
  sourceCode: string;
  filename: string;
  language: 'typescript' | 'javascript';
};

export type AiSuggestionCategory =
  | 'readability'
  | 'maintainability'
  | 'performance'
  | 'correctness'
  | 'security';

export type AiSuggestionPriority = 'high' | 'medium' | 'low';

export type AiSuggestion = {
  id: string;
  title: string;
  category: AiSuggestionCategory;
  priority: AiSuggestionPriority;
  explanation: string;
  recommendation: string;
  relatedRuleId?: string;
  lineNumber?: number;
};

export type AiSuggestionsOutput = {
  summary: string;
  suggestions: AiSuggestion[];
  limitations: string[];
};

export type AiStatusResponse = {
  status: string;
  ollamaAvailability: boolean;
  configuredModel: string;
  modelAvailable: boolean;
  connectionStatus: string;
  error?: string;
};

export type AiSuggestionsRequestBody = {
  sourceCode: string;
  filename: string;
  language: 'typescript' | 'javascript';
};

export type AiSuggestionsResponse200 = {
  status: 'ok';
  language: 'typescript' | 'javascript';
  filename: string;
  metrics?: AnalysisMetrics;
  quality?: QualityScore;
  ruleFindings?: RuleFinding[];
  ai: AiSuggestionsOutput;
};

export type AiSuggestionsErrorBody = {
  error?: string;
  code?: string;
  syntaxErrors?: SyntaxErrorDetail[];
  connectionStatus?: string;
  configuredModel?: string;
};

export class AiSuggestionsHttpError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function getHealth(): Promise<HealthResponse> {
  const res = await fetch('/api/health');
  if (!res.ok) {
    throw new Error(`Health check failed with HTTP ${res.status}`);
  }
  return res.json() as Promise<HealthResponse>;
}

export async function getAiStatus(): Promise<AiStatusResponse> {
  const res = await fetch('/api/ai/status');
  const data = (await res.json().catch(() => null)) as any;

  if (!res.ok) {
    throw new Error(data?.error ? String(data.error) : `AI status failed with HTTP ${res.status}`);
  }

  return data as AiStatusResponse;
}

export async function getAiSuggestions(body: AiSuggestionsRequestBody): Promise<AiSuggestionsResponse200> {
  const res = await fetch('/api/ai/suggestions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  const data = (await res.json().catch(() => null)) as AiSuggestionsErrorBody | AiSuggestionsResponse200 | null;

  if (!res.ok) {
    const errBody = (data ?? {}) as AiSuggestionsErrorBody;
    const code = errBody.code ? String(errBody.code) : undefined;
    const msg = errBody.error ? String(errBody.error) : `AI generation failed with HTTP ${res.status}`;
    throw new AiSuggestionsHttpError(res.status, msg, code, errBody);
  }

  return data as AiSuggestionsResponse200;
}

export async function analyzeCode(payload: AnalyzeRequestBody): Promise<AnalyzeResponse> {
  const res = await fetch('/api/analyze', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const data = (await res.json().catch(() => null)) as any;

  if (!res.ok) {
    // Syntax errors return 422 with syntaxErrors array (payload still valid).
    if (res.status === 422 && data?.syntaxErrors) {
      return data as AnalyzeResponse;
    }

    throw new Error(data?.error ? String(data.error) : `Analyze failed with HTTP ${res.status}`);
  }

  return data as AnalyzeResponse;
}
