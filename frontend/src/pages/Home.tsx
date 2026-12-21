import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { HealthStatus } from '../components/HealthStatus';
import { analyzeCode } from '../services/api';
import type { AnalyzeResponse } from '../services/api';
import type { AnalysisPhase, HistoryItem } from '../dashboard/types';
import { AISuggestionsPanel } from '../dashboard/panels/AISuggestionsPanel';
import { OmegaAdvisoryPanel } from '../dashboard/panels/OmegaAdvisoryPanel';
import type { AiSuggestionsOutput } from '../services/api';
import { BackendStatusPanel } from '../dashboard/panels/BackendStatusPanel';
import { BugDetectionPanel } from '../dashboard/panels/BugDetectionPanel';
import { CodeInputPanel } from '../dashboard/panels/CodeInputPanel';
import { DashboardOverview } from '../dashboard/panels/DashboardOverview';
import { HistoryPanel } from '../dashboard/panels/HistoryPanel';

const InteractiveChartsPanel = lazy(() => import('../dashboard/panels/InteractiveChartsPanel').then((m) => ({
  default: m.InteractiveChartsPanel
})));
import { QualityScorePanel } from '../dashboard/panels/QualityScorePanel';
import { SettingsPanel } from '../dashboard/panels/SettingsPanel';
import { Section } from '../dashboard/components/Section';
import { SectionSubtle } from '../dashboard/components/SectionSubtle';
import { SecurityVulnerabilityPanel } from '../dashboard/panels/SecurityVulnerabilityPanel';

export function Home() {
  const [phase, setPhase] = useState<AnalysisPhase>('idle');
  const [phaseError, setPhaseError] = useState<string | null>(null);

  const [selectedLanguage, setSelectedLanguage] = useState<string>('typescript');
  const [filename, setFilename] = useState<string>('pasted-input.ts');

  const defaultFilename = useMemo(() => {
    const ext = selectedLanguage === 'javascript' ? 'js' : 'ts';
    return `pasted-input.${ext}`;
  }, [selectedLanguage]);
  const [sourceCode, setSourceCode] = useState<string>('');

  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);

  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [currentReportId, setCurrentReportId] = useState<string | null>(null);

  const canAnalyze = useMemo(() => sourceCode.trim().length > 0 && phase !== 'loading', [phase, sourceCode]);

  // Keep the default pasted filename extension in sync with the selected language.
  // If the user uploaded/selected a real file, we won't overwrite their name.
  useEffect(() => {
    if (filename === 'pasted-input.ts' || filename === 'pasted-input.js') {
      setFilename(defaultFilename);
    }
  }, [defaultFilename, filename]);

  const analysisRequestRef = useRef(0);

  function invalidateAnalysis() {
    analysisRequestRef.current += 1;
    setPhase('idle');
    setPhaseError(null);
    setAnalysis(null);
    setCurrentReportId(null);
  }

  function handleSourceCodeChange(value: string) {
    invalidateAnalysis();
    setSourceCode(value);
  }

  function handleLanguageChange(value: string) {
    invalidateAnalysis();
    setSelectedLanguage(value);
  }

  function handleFilenameChange(value: string) {
    invalidateAnalysis();
    setFilename(value);
  }


  const chartsSectionRef = useRef<HTMLDivElement | null>(null);
  const [chartsInView, setChartsInView] = useState(false);

  useEffect(() => {
    if (!chartsSectionRef.current) return;
    if (chartsInView) return;

    const el = chartsSectionRef.current;
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            setChartsInView(true);
            obs.disconnect();
            break;
          }
        }
      },
      { root: null, threshold: 0.12 }
    );

    obs.observe(el);
    return () => obs.disconnect();
  }, [chartsInView]);

  async function onAnalyzeCode() {
    const requestId = ++analysisRequestRef.current;
    if (!sourceCode.trim()) {
      setPhase('error');
      setPhaseError('Please add source code (upload a file or paste code) to start analysis.');
      return;
    }

    setPhaseError(null);
    setPhase('loading');
    // Clear stale results immediately when a new analysis starts.
    setAnalysis(null);
    setCurrentReportId(null);

    try {
      const res = await analyzeCode({
        sourceCode,
        filename,
        language: selectedLanguage === 'javascript' ? 'javascript' : 'typescript'
      });

      if (requestId !== analysisRequestRef.current) return;

      setAnalysis(res);

      if (res.syntaxErrors.length > 0) {
        setPhase('error');
        setPhaseError(
          `Syntax error: ${res.syntaxErrors[0].message} (line ${res.syntaxErrors[0].line}, col ${res.syntaxErrors[0].column})`
        );
        return;
      }

      setPhase('ready');

      const qualityScore = res.quality?.score ?? 0;
      const qualityComponents =
        res.quality?.components ?? ({
          readability: 0,
          maintainability: 0,
          complexity: 0,
          safety: 0
        } as const);

      const heuristicQualityFindings = res.quality?.findings ?? [];
      const staticAnalysisLimitations = res.quality?.limitations ?? [];

      const ruleFindings = res.ruleFindings ?? [];
      const bugFindings = ruleFindings.filter((f) => f.category === 'bug');
      const securityFindings = ruleFindings.filter((f) => f.category === 'security');

      const severityDistribution = {
        low: ruleFindings.filter((f) => f.severity === 'low').length,
        medium: ruleFindings.filter((f) => f.severity === 'medium').length,
        high: ruleFindings.filter((f) => f.severity === 'high').length
      };

      const topHeuristicFindings = heuristicQualityFindings.slice(0, 4).map((f) => ({
        id: f.id,
        title: f.title,
        severity: f.severity,
        recommendation: f.recommendation
      }));

      const newItem: HistoryItem = {
        id: `run-${Date.now()}`,
        analyzedAt: new Date().toISOString(),
        language: res.language,
        filename,
        overallQualityScore: qualityScore,
        qualityComponents,
        heuristicQualityFindings,
        staticAnalysisLimitations,
        codeMetrics: res.metrics,
        staticFindings: {
          bugFindings,
          securityFindings,
          severityDistribution
        },
        summary:
          heuristicQualityFindings.length
            ? `Quality score ${qualityScore}/100 • ${heuristicQualityFindings[0].title}`
            : `Quality score ${qualityScore}/100 • No findings`,
        topHeuristicFindings
      };

      setHistory((prev) => [newItem, ...prev].slice(0, 10));
      setCurrentReportId(newItem.id);
    } catch (e) {
      if (requestId !== analysisRequestRef.current) return;
      const msg = e instanceof Error ? e.message : 'Unknown error';
      setPhase('error');
      setPhaseError(msg);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1400px]">
      <div className="mb-6">
        <div className="rounded-2xl glass p-6 sm:p-8">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div>
              <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                Cybersecurity Dashboard
              </h1>
              <p className="mt-2 max-w-2xl text-slate-300">
                Premium UI for secure code review and analysis. Backend health is live; detection and
                scoring panels use live static analysis results. Bug and security panels render real
                ruleFindings from the backend (static AST-only; no execution). AI suggestions are generated
                locally via Ollama (best-effort; human review required).
              </p>
              <SectionSubtle className="mt-3">
                Static code metrics are real; bug and security panels render rule findings from the backend (static AST-only). AI suggestions are generated locally via Ollama and must be reviewed.
              </SectionSubtle>
            </div>

            <div className="flex gap-3">
              <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                <div className="text-xs text-slate-400">Backend connectivity</div>
                <div className="mt-2">
                  <HealthStatus />
                </div>
              </div>
              <div className="hidden rounded-xl border border-white/10 bg-gradient-to-br from-cyan-400/10 to-purple-500/10 px-4 py-3 md:block">
                <div className="text-xs text-slate-400">Analysis state</div>
                <div className="mt-2 text-sm font-semibold">
                  {phase === 'idle' && 'Awaiting input'}
                  {phase === 'loading' && 'Running static analysis…'}
                  {phase === 'ready' && 'Analysis ready'}
                  {phase === 'error' && 'Action required'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 1. Dashboard overview */}
      <Section id="overview" title="Dashboard overview" subtitle="A premium snapshot of your security posture." rightSlot={null}>
        <DashboardOverview phase={phase} analysis={analysis} />
      </Section>

      {/* 2. Source code upload and code paste interface */}
      <Section id="upload" title="Source code upload & paste" subtitle="Upload files or paste code. This runs real static analysis (no code execution)." rightSlot={null}>
        <CodeInputPanel
          phase={phase}
          phaseError={phaseError}
          selectedLanguage={selectedLanguage}
          setSelectedLanguage={handleLanguageChange}
          filename={filename}
          setFilename={handleFilenameChange}
          sourceCode={sourceCode}
          onSourceCodeChange={handleSourceCodeChange}
          canAnalyze={canAnalyze}
          onAnalyzeCode={onAnalyzeCode}
        />
      </Section>

      {/* 3. Code quality score cards */}
      <Section id="quality" title="Code quality score" subtitle="Readable, maintainable, and complexity-safe code—based on real static metrics." rightSlot={null}>
        <QualityScorePanel phase={phase} analysis={analysis} />
      </Section>

      {/* 4. Security vulnerability panel */}
      <Section id="vulnerabilities" title="Security vulnerabilities" subtitle="Static defensive security analysis using real backend ruleFindings." rightSlot={null}>
        <SecurityVulnerabilityPanel phase={phase} analysis={analysis} />
      </Section>

      {/* 5. Bug detection panel */}
      <Section id="bugs" title="Bug detection" subtitle="Static AST-based bug detection using real backend ruleFindings." rightSlot={null}>
        <BugDetectionPanel phase={phase} analysis={analysis} />
      </Section>

      {/* 6. Interactive charts */}
      <Section
        id="charts"
        title="Interactive charts"
        subtitle="Explore real static metrics per function (no fabricated results)."
        rightSlot={null}
      >
        <div ref={chartsSectionRef}>
          {!chartsInView ? (
            <div className="rounded-xl border border-white/10 bg-white/5 p-4 text-xs text-slate-400">
              Scroll to load charts.
            </div>
          ) : (
            <Suspense fallback={<div className="text-xs text-slate-400">Loading charts…</div>}>
              <InteractiveChartsPanel phase={phase} analysis={analysis} />
            </Suspense>
          )}
        </div>
      </Section>

      {/* 7. AI-powered improvement suggestions */}
      <Section
        id="ai"
        title="AI-powered code review"
        subtitle="Generated locally by Ollama. AI output is best-effort and must be reviewed."
        rightSlot={null}
      >
        <AISuggestionsPanel
          phase={phase}
          analysis={analysis}
          sourceCode={sourceCode}
          filename={filename}
          language={selectedLanguage === 'javascript' ? 'javascript' : 'typescript'}
          reportId={currentReportId}
          onAiGenerated={(reportId: string, ai: AiSuggestionsOutput) => {
            const redact = (input: string) => {
              // Redact common credential-like values that might appear in AI text.
              // This is intentionally conservative and keyword-driven.
              const privateKeyBlock = /-----BEGIN [\s\S]*?PRIVATE KEY[\s\S]*?-----END [\s\S]*?PRIVATE KEY[\s\S]*?-----/gi;
              const tokenLike =
                /((?:password|passphrase|secret|token|apikey|api[_-]?key|jwt|access[_-]?key|authorization)[^\n:=]{0,40}[:=]\s*)(['"`]?)([^\s'"`]{6,})(\2)/gi;
              const longKeyLike = /(['"`])([A-Za-z0-9\-_=]{20,})\1/g;

              return input
                .replace(privateKeyBlock, '[REDACTED]')
                .replace(tokenLike, (_m, prefix: string, q1: string, value: string) => `${prefix}${q1}[REDACTED]${q1}`)
                .replace(longKeyLike, (_m, q: string) => `${q}[REDACTED]${q}`);
            };

            const sanitizedAi: AiSuggestionsOutput = {
              summary: redact(ai.summary),
              limitations: (ai.limitations ?? []).map((l) => redact(l)),
              suggestions: (ai.suggestions ?? []).map((s) => ({
                ...s,
                title: redact(s.title),
                explanation: redact(s.explanation),
                recommendation: redact(s.recommendation)
              }))
            };

            setHistory((prev) =>
              prev.map((r) => {
                if (r.id !== reportId) return r;
                return {
                  ...r,
                  ai: {
                    summary: sanitizedAi.summary,
                    suggestions: sanitizedAi.suggestions,
                    limitations: sanitizedAi.limitations
                  }
                };
              })
            );
          }}
        />
      </Section>

      <Section
  id="omega"
  title="Omega multi-agent advisory"
  subtitle="Local AI review of filtered static findings."
  rightSlot={null}
>
  <OmegaAdvisoryPanel
    sourceCode={sourceCode}
    language={selectedLanguage === 'javascript' ? 'javascript' : 'typescript'}
    ready={phase === 'ready' && analysis !== null && analysis.language === selectedLanguage}
    reportId={currentReportId}
    onOmegaGenerated={(reportId, response) => {
      if (response.status !== 'validated') return;

      const redact = (input: string) =>
        input
          .replace(/-----BEGIN [\s\S]*?PRIVATE KEY[\s\S]*?-----END [\s\S]*?PRIVATE KEY[\s\S]*?-----/gi, '[REDACTED]')
          .replace(/((?:password|secret|token|apikey|api[_-]?key|authorization)\s*[:=]\s*)[^\s,;]+/gi, '$1[REDACTED]')
          .replace(/(['"`])([A-Za-z0-9\-_=]{20,})\1/g, '$1[REDACTED]$1');

      const advisories = (response.advisories ?? []).map((item) => ({
        findingId: item.findingId,
        title: redact(item.title),
        explanation: redact(item.explanation),
        severity: item.severity,
        recommendation: redact(item.recommendation),
        validationStatus: item.validationStatus,
        limitations: redact(item.limitations)
      }));

      setHistory((prev) =>
        prev.map((report) =>
          report.id === reportId
            ? {
                ...report,
                omega: {
                  advisories,
                  totalFindings: response.totalFindings ?? advisories.length,
                  reviewedFindings: response.reviewedFindings ?? advisories.length,
                  truncated: response.truncated ?? false,
                  limitations: [
                    'AI-generated recommendations require human review.',
                    'Output validation does not guarantee technical correctness.',
                    'Omega reviews filtered static findings, not raw source code.'
                  ]
                }
              }
            : report
        )
      );
    }}
  />
</Section>

{/* 8. Analysis history and reports */}
      <Section id="history" title="Analysis history & reports" subtitle="Your real static analysis runs and their report summaries." rightSlot={null}>
        <HistoryPanel phase={phase} history={history} analysis={analysis} />
      </Section>

      {/* 9. Settings */}
      <Section id="settings" title="Settings" subtitle="Dashboard preferences (UI-only)." rightSlot={null}>
        <SettingsPanel />
      </Section>

      {/* 10. Real backend connection status */}
      <Section id="backend" title="Real backend connection status" subtitle="This uses the live /api/health endpoint and is not simulated." rightSlot={null}>
        <BackendStatusPanel />
      </Section>
    </div>
  );
}
