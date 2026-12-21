import { useMemo, useRef, useState } from 'react';
import type { AnalysisPhase } from '../types';
import { ErrorState, EmptyState } from '../components/States';
import { PremiumCard } from '../components/PremiumCard';
import { SectionSubtle } from '../components/SectionSubtle';

type Props = {
  phase: AnalysisPhase;
  phaseError: string | null;
  selectedLanguage: string;
  setSelectedLanguage: (lang: string) => void;
  filename: string;
  setFilename: (name: string) => void;
  sourceCode: string;
  onSourceCodeChange: (value: string) => void;
  canAnalyze: boolean;
  onAnalyzeCode: () => void;
};

const languages = [
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' }
];

function guessLanguageFromFileName(fileName: string) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx')) return 'javascript';

  // Default to TypeScript mode for unknown/unsupported extensions.
  return 'typescript';
}

export function CodeInputPanel({
  phase,
  phaseError,
  selectedLanguage,
  setSelectedLanguage,
  filename,
  setFilename,
  sourceCode,
  onSourceCodeChange,
  canAnalyze,
  onAnalyzeCode
}: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [fileInfo, setFileInfo] = useState<{ name: string; size: number } | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);

  const codeStats = useMemo(() => {
    const chars = sourceCode.length;
    const lines = sourceCode.length === 0 ? 0 : sourceCode.split(/\r?\n/).length;
    return { chars, lines };
  }, [sourceCode]);

  async function handleFile(file: File) {
    setInputError(null);

    try {
      const text = await file.text();
      onSourceCodeChange(text);
      setFileInfo({ name: file.name, size: file.size });
      setFilename(file.name);
      setSelectedLanguage(guessLanguageFromFileName(file.name));
    } catch {
      setInputError('Could not read the file as text. Please choose a plain text source file.');
    }
  }

  function onPickFile() {
    fileInputRef.current?.click();
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <PremiumCard className="lg:col-span-1">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">Source input</div>
            <div className="mt-1 text-xs text-slate-400">Upload or paste code. No code execution.</div>
          </div>
          <div className="rounded-xl bg-white/5 px-2 py-1 text-[11px] text-slate-300">Static analysis</div>
        </div>

        <div className="mt-4">
          <label htmlFor="code-language" className="text-xs text-slate-300">Code language</label>
          <select
           id="code-language"
            className="mt-2 w-full appearance-none rounded-xl border border-white/10 bg-slate-900/50 px-3 py-2 text-sm text-slate-100 transition hover:bg-slate-900/60 focus:border-cyan-400/40 focus:ring-1 focus:ring-cyan-400/30"
            value={selectedLanguage}
            onChange={(e) => setSelectedLanguage(e.target.value)}
          >
            {languages.map((l) => (
              <option
                key={l.value}
                value={l.value}
                style={{ backgroundColor: '#0b1220', color: '#e2e8f0' }}
              >
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-5">
          <div
            className={`rounded-2xl border-2 border-dashed p-4 transition ${
              dragActive ? 'border-cyan-400/50 bg-cyan-400/5' : 'border-white/10 bg-white/5'
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFile(file);
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">Drag & drop file</div>
                <div className="mt-1 text-xs text-slate-400">Or click to select</div>
              </div>
              <button
                className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-200 transition hover:bg-white/10"
                onClick={onPickFile}
              >
                Choose
              </button>
            </div>

            {fileInfo ? (
              <div className="mt-4 rounded-xl bg-black/20 px-3 py-2">
                <div className="text-xs text-slate-400">Selected</div>
                <div className="mt-1 truncate text-sm font-medium">{fileInfo.name}</div>
                <div className="mt-1 text-xs text-slate-400">{Math.max(1, Math.round(fileInfo.size / 1024))} KB</div>
              </div>
            ) : (
              <div className="mt-4 text-xs text-slate-400">
                {filename ? `Using filename: ${filename}` : 'No file selected.'}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
              }}
            />
          </div>
        </div>

        {inputError ? (
          <div className="mt-4">
            <ErrorState message={inputError} />
          </div>
        ) : null}

        {phaseError ? (
          <div className="mt-4">
            <ErrorState message={phaseError} />
          </div>
        ) : null}

        <div className="mt-5">
          <SectionSubtle>
            Analysis is static only (no code execution). Results shown include rule findings + metrics for the supported languages.
          </SectionSubtle>
        </div>

        <div className="mt-5 flex flex-col gap-3">
          <button
            className={`rounded-2xl px-4 py-3 text-sm font-semibold transition ${
              canAnalyze
                ? 'bg-gradient-to-r from-cyan-400 to-purple-500 text-slate-950 hover:opacity-95'
                : 'cursor-not-allowed bg-white/10 text-slate-300'
            }`}
            onClick={onAnalyzeCode}
            disabled={!canAnalyze}
          >
            {phase === 'loading' ? 'Analyzing…' : 'Analyze Code'}
          </button>

          <button
            className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-semibold text-slate-200 transition hover:bg-white/10"
            onClick={() => {
              setFileInfo(null);
              onSourceCodeChange('');
              setInputError(null);
              setFilename(selectedLanguage === 'javascript' ? 'pasted-input.js' : 'pasted-input.ts');
            }}
          >
            Clear input
          </button>
        </div>
      </PremiumCard>

      <div className="lg:col-span-2">
        <PremiumCard>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold">Paste code</div>
              <div className="mt-1 text-xs text-slate-400">Never executed. Used for static parsing/metrics.</div>
            </div>
            <div className="text-xs text-slate-400">
              {codeStats.lines} lines • {codeStats.chars} chars
            </div>
          </div>

          {sourceCode.trim().length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title="No code yet"
                hint="Paste source code on the right, or upload a file on the left. Then click “Analyze Code”."
              />
            </div>
          ) : null}

          <textarea
            value={sourceCode}
            onChange={(e) => {
              onSourceCodeChange(e.target.value);
              if (inputError) setInputError(null);
            }}
            placeholder={`// Paste your code here…

// Click Analyze Code to run static analysis (no execution).`}
            className="mt-4 h-72 w-full resize-none rounded-2xl border border-white/10 bg-black/20 px-4 py-3 font-mono text-sm text-slate-100 outline-none transition focus:border-cyan-400/40 focus:ring-1 focus:ring-cyan-400/30"
          />

          <div className="mt-3 text-xs text-slate-400">
            Tip: Upload supports drag-and-drop. We read the file as text only—nothing is executed.
          </div>
        </PremiumCard>
      </div>
    </div>
  );
}
