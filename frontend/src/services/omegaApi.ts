export type OmegaAdvisory = {
  findingId: string;
  title: string;
  explanation: string;
  severity: 'low' | 'medium' | 'high';
  recommendation: string;
  validationStatus: 'valid' | 'invalid' | 'needs_more_info';
  limitations: string;
};

export type OmegaStatusResponse = {
  status: string;
  omegaCliPath: 'configured' | 'missing';
  model: string;
  baseUrl: string;
};

export type OmegaAdvisoryResponse = {
  status: 'validated' | 'rejected' | 'unavailable';
  advisories?: OmegaAdvisory[];
  reason?: string;
  message?: string;
  totalFindings?: number;
  reviewedFindings?: number;
  truncated?: boolean;
};

export async function getOmegaStatus(
  signal?: AbortSignal
): Promise<OmegaStatusResponse> {
  const res = await fetch('/api/omega/status', { signal });

  if (!res.ok) {
    throw new Error('Omega status unavailable');
  }

  return res.json();
}

export async function getOmegaAdvisories(
  sourceCode: string,
  language: 'typescript' | 'javascript',
  signal?: AbortSignal
): Promise<OmegaAdvisoryResponse> {
  const res = await fetch('/api/omega/advisories', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ sourceCode, language }),
    signal
  });

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    throw new Error(`Omega request failed (HTTP ${res.status})`);
  }

  if (!data || !['validated', 'rejected', 'unavailable'].includes(data.status)) {
    throw new Error('Invalid Omega response');
  }

  if (data.status === 'validated' && !Array.isArray(data.advisories)) {
    throw new Error('Invalid advisory response');
  }

  return data as OmegaAdvisoryResponse;
}
