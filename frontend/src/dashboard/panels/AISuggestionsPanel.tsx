import { useEffect, useMemo, useRef, useState } from 'react';

import type { AnalysisPhase } from '../types';
import type { AnalyzeResponse, AiStatusResponse, AiSuggestion, AiSuggestionsOutput } from '../../services/api';
import { AiSuggestionsHttpError, getAiStatus, getAiSuggestions, type AiSuggestionsRequestBody } from '../../services/api';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { PremiumCard } from '../components/PremiumCard';

function priorityTone(priority: AiSuggestion['priority']) {
  switch (priority) {
    case 'high':
      return {
        chip: 'border-rose-400/30 bg-rose-400/10 text-rose-100',
        dot: 'bg-rose-300'
      };
    case 'medium':
      return {
        chip: 'border-amber-400/30 bg-amber-400/10 text-amber-100',
        dot: 'bg-amber-300'
      };
    default:
      return {
        chip: 'border-cyan-400/30 bg-cyan-400/10 text-cyan-100',
        dot: 'bg-cyan-300'
      };
  }
}

function categoryTone(category: AiSuggestion['category']) {
  switch (category) {
    case 'security':
      return 'border-rose-400/30 bg-rose-400/10 text-rose-100';
    case 'correctness':
      return 'border-amber-400/30 bg-amber-400/10 text-amber-100';
    case 'performance':
      return 'border-cyan-400/30 bg-cyan-400/10 text-cyan-100';
    case 'maintainability':
      return 'border-blue-400/30 bg-blue-400/10 text-blue-100';
    default:
      return 'border-purple-400/30 bg-purple-400/10 text-purple-100';
  }
}

export function AISuggestionsPanel({
  phase,
  analysis,
  sourceCode,
  filename,
  language,
  reportId,
  onAiGenerated
}: {
  phase: AnalysisPhase;
  analysis: AnalyzeResponse | null;
  sourceCode: string;
  filename: string;
  language: 'typescript' | 'javascript';
  reportId: string | null;
  onAiGenerated: (reportId: string, ai: AiSuggestionsOutput) => void;
}) {
  const [aiStatus, setAiStatus] = useState<AiStatusResponse | null>(null);
  const [aiStatusError, setAiStatusError] = useState<string | null>(null);
  const [isStatusLoading, setIsStatusLoading] = useState<boolean>(false);

  const [aiOutput, setAiOutput] = useState<AiSuggestionsOutput | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSyntaxErrors, setAiSyntaxErrors] = useState<Array<{ message: string; line: number; column: number }> | null>(null);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);

  const generationNonceRef = useRef(0);
  const latestSourceCodeRef = useRef(sourceCode);
  const latestLanguageRef = useRef(language);
  const latestFilenameRef = useRef(filename);
  const latestReportIdRef = useRef<string | null>(reportId);

  useEffect(() => {
    latestSourceCodeRef.current = sourceCode;
  }, [sourceCode]);

  useEffect(() => {
    latestLanguageRef.current = language;
  }, [language]);

  useEffect(() => {
    latestFilenameRef.current = filename;
  }, [filename]);

  useEffect(() => {
    latestReportIdRef.current = reportId;
  }, [reportId]);

  const canStaticAnalysisBeUsed = useMemo(() => {
    if (!analysis) return false;
    if (phase !== 'ready') return false;
    if (analysis.syntaxErrors.length > 0) return false;
    return true;
  }, [analysis, phase]);

  // Clear stale AI suggestions whenever the source code, filename, or language changes.
  useEffect(() => {
    generationNonceRef.current += 1;
    setAiOutput(null);
    setAiError(null);
    setAiSyntaxErrors(null);
    setIsGenerating(false);
  }, [sourceCode, filename, language, reportId]);

  useEffect(() => {
    let cancelled = false;
    setIsStatusLoading(true);
    setAiStatusError(null);

    getAiStatus()
      .then((s) => {
        if (cancelled) return;
        setAiStatus(s);
      })
      .catch((e) => {
        if (cancelled) return;
        setAiStatusError(e instanceof Error ? e.message : 'Failed to load Ollama status');
      })
      .finally(() => {
        if (cancelled) return;
        setIsStatusLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const ollamaOk = !!(aiStatus && aiStatus.ollamaAvailability && aiStatus.modelAvailable);

  async function onGenerate() {
    if (isGenerating) return;
    if (!canStaticAnalysisBeUsed) return;
    if (!ollamaOk) {
      setAiError(aiStatus?.error ? String(aiStatus.error) : 'Ollama is unavailable. Try again later.');
      return;
    }

    const nonce = (generationNonceRef.current += 1);
    const expectedSource = latestSourceCodeRef.current;
    const expectedLanguage = latestLanguageRef.current;
    const expectedFilename = latestFilenameRef.current;
    const expectedReportId = latestReportIdRef.current;

    setAiError(null);
    setAiSyntaxErrors(null);
    setAiOutput(null);
    setIsGenerating(true);

    try {
      const req: AiSuggestionsRequestBody = {
        sourceCode: expectedSource,
        filename: expectedFilename,
        language: expectedLanguage
      };

      const res = await getAiSuggestions(req);

      // Ignore stale responses if the user has edited code/language or started another generation.
      if (
        nonce !== generationNonceRef.current ||
        latestSourceCodeRef.current !== expectedSource ||
        latestLanguageRef.current !== expectedLanguage ||
        latestFilenameRef.current !== expectedFilename
      ) {
        // Stale for the current panel UI; still attach to the correct report snapshot.
        if (expectedReportId) {
          onAiGenerated(expectedReportId, res.ai);
        }
        return;
      }

      if (expectedReportId) {
        onAiGenerated(expectedReportId, res.ai);
      }

      setAiOutput(res.ai);
    } catch (e) {
      if (
        nonce !== generationNonceRef.current ||
        latestSourceCodeRef.current !== expectedSource ||
        latestLanguageRef.current !== expectedLanguage ||
        latestFilenameRef.current !== expectedFilename
      ) {
        return;
      }

      const err = e as any;
      if (err instanceof AiSuggestionsHttpError) {
        const details = err.details as any;

        if (err.status === 422 && Array.isArray(details?.syntaxErrors)) {
          setAiSyntaxErrors(details.syntaxErrors);
          setAiError('AI generation rejected the input due to syntax issues.');
        } else {
          setAiError(details?.error ? String(details.error) : err.message);
        }
      } else {
        setAiError(err instanceof Error ? err.message : 'Failed to generate AI suggestions');
      }
    } finally {
      if (nonce === generationNonceRef.current) {
        setIsGenerating(false);
      }
    }
  }

  if (phase === 'idle') {
    return (
      <div className="space-y-4">
        <EmptyState
          title="AI suggestions are disabled"
          hint="Run static analysis to unlock AI suggestions."
        />
      </div>
    );
  }

  if (phase === 'loading') {
    return <LoadingState label="Running static analysis…" />;
  }

  if (phase === 'error') {
    return (
      <EmptyState
        title="AI suggestions unavailable"
        hint="Fix syntax errors and run analysis again."
      />
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 items-stretch">
      <div className="lg:col-span-1">
        <PremiumCard className="bg-gradient-to-br from-cyan-400/10 to-purple-500/10">
          <div className="flex flex-col gap-3">
            <div>
              <div className="text-sm font-semibold">AI suggestions (local Ollama)</div>
              <div className="mt-1 text-xs text-slate-200">
                AI-generated recommendations. Validated rule/line references may be omitted.
              </div>
            </div>

            <div className="mt-2 rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-slate-200">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold">Ollama availability</div>
                  <div className="mt-1 text-slate-300">
                    {isStatusLoading
                      ? 'Checking…'
                      : aiStatusError
                        ? aiStatusError
                        : aiStatus
                          ? aiStatus.ollamaAvailability
                            ? `Available • ${aiStatus.configuredModel}`
                            : `Unavailable • ${aiStatus.configuredModel}`
                          : 'Unknown'}
                  </div>
                </div>
                <span
                  className={
                    ollamaOk
                      ? 'rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-100'
                      : 'rounded-xl border border-rose-400/30 bg-rose-400/10 px-2.5 py-1 text-[11px] font-semibold text-rose-100'
                  }
                >
                  {ollamaOk ? 'Ready' : 'Not ready'}
                </span>
              </div>

              <div className="mt-2 text-[11px] text-slate-400">
                Generation is restricted to local loopback requests.
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <button
                type="button"
                className={
                  'w-full rounded-xl border px-3 py-2 text-xs font-semibold transition ' +
                  (ollamaOk && canStaticAnalysisBeUsed && !isGenerating
                    ? 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                    : 'cursor-not-allowed border-white/10 bg-white/5 text-slate-500')
                }
                onClick={onGenerate}
                disabled={!ollamaOk || !canStaticAnalysisBeUsed || isGenerating}
              >
                {isGenerating ? 'Generating…' : 'Generate AI Suggestions'}
              </button>
            </div>

            {isGenerating ? (
              <div className="mt-1 rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-slate-400">
                <div className="flex items-center gap-3">
                  <div className="h-3 w-3 animate-pulse rounded-full bg-cyan-400" />
                  <div>Generating AI suggestions…</div>
                </div>
              </div>
            ) : null}

            {aiError ? (
              <ErrorState message={aiError} />
            ) : null}

            {aiSyntaxErrors && aiSyntaxErrors.length > 0 ? (
              <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-slate-300">
                <div className="text-sm font-semibold text-slate-200">Input syntax issues</div>
                <ul className="mt-2 space-y-1">
                  {aiSyntaxErrors.slice(0, 3).map((se, idx) => (
                    <li key={`${idx}-${se.line}-${se.column}`}>
                      • {se.message} (line {se.line}, col {se.column})
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </PremiumCard>
      </div>

      <div className="lg:col-span-1">
        {!aiOutput ? (
          <PremiumCard>
            <div className="text-sm font-semibold">AI output</div>
            <div className="mt-2 text-sm text-slate-300">
              Generate AI suggestions to see a summary, suggestion cards, and limitations.
            </div>

            <div className="mt-4 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-xs text-amber-100">
              <div className="font-semibold">Human review required</div>
              <div className="mt-1 text-slate-300">
                Even when a suggestion includes a validated rule/line reference, AI can still be inaccurate.
              </div>
            </div>
          </PremiumCard>
        ) : (
          <div className="space-y-4">
            <PremiumCard className="bg-gradient-to-br from-white/5 to-white/0">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold">AI summary</div>
                  <div className="mt-2 whitespace-pre-wrap break-words text-xs text-slate-300">{aiOutput.summary}</div>
                </div>
                <span className="rounded-xl border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-semibold text-slate-200">
                  AI (Ollama)
                </span>
              </div>
            </PremiumCard>

            <PremiumCard>
              <div className="text-sm font-semibold">Suggestions</div>
              <div className="mt-1 text-xs text-slate-400">AI recommendations (not static findings).</div>

              {aiOutput.suggestions.length === 0 ? (
                <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-slate-300">
                  No meaningful improvements were generated for this input.
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {aiOutput.suggestions.map((s) => {
                    const pr = priorityTone(s.priority);
                    const catCls = categoryTone(s.category);
                    const hasValidatedRuleAndLine = typeof s.lineNumber === 'number' && typeof s.relatedRuleId === 'string';
                    const hasRuleRef = typeof s.relatedRuleId === 'string';

                    return (
                      <div key={s.id} className="rounded-2xl border border-white/10 bg-white/5 p-4">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-100">{s.title}</div>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <span className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold ${catCls}`}>
                                {s.category}
                              </span>
                              <span className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold ${pr.chip}`}>
                                {s.priority}
                              </span>
                            </div>

                            <div className="mt-3 text-xs font-semibold text-slate-200">Explanation</div>
                            <div className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-300">{s.explanation}</div>

                            <div className="mt-3 text-xs font-semibold text-slate-200">Recommendation</div>
                            <div className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-300">{s.recommendation}</div>

                            {hasRuleRef || hasValidatedRuleAndLine ? (
                              <div className="mt-3 rounded-xl border border-white/10 bg-black/10 p-3 text-[11px] text-slate-300">
                                <span className="font-semibold text-slate-200">
                                  {hasValidatedRuleAndLine ? 'Validated reference:' : hasRuleRef ? 'Grounded rule (line unverified):' : 'Unverified AI recommendation:'}
                                </span>{' '}
                                {typeof s.lineNumber === 'number' ? `line ${s.lineNumber}` : ''}
                                {s.relatedRuleId
                                  ? typeof s.lineNumber === 'number'
                                    ? ` • ${s.relatedRuleId}`
                                    : `${s.relatedRuleId}`
                                  : ''}

                                {hasValidatedRuleAndLine ? (
                                  <div className="mt-2 text-[11px] text-slate-400">
                                    Validated rule/line references do not guarantee recommendation correctness.
                                  </div>
                                ) : null}
                              </div>
                            ) : (
                              <div className="mt-3 rounded-xl border border-white/10 bg-black/10 p-3 text-[11px] text-slate-300">
                                <span className="font-semibold text-slate-200">Unverified AI recommendation:</span> no grounded rule reference provided.
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </PremiumCard>

            <PremiumCard className="border border-white/10 bg-white/5">
              <div className="text-sm font-semibold">Limitations</div>
              <div className="mt-1 text-xs text-slate-400">AI output is best-effort and must be reviewed.</div>

              <div className="mt-3 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3">
                <div className="text-xs font-semibold text-amber-100">Human review notice</div>
                <div className="mt-1 text-xs text-slate-300">
                  AI-generated recommendations may be inaccurate and require human review.
                </div>
              </div>

              <ul className="mt-3 space-y-1 text-xs text-slate-300">
                {(aiOutput.limitations ?? [])
                  .filter((l) => !/require human review/i.test(l))
                  .map((l, idx) => (
                    <li key={`${idx}-${l}`}>• {l}</li>
                  ))}
              </ul>
            </PremiumCard>
          </div>
        )}
      </div>
    </div>
  );
}
