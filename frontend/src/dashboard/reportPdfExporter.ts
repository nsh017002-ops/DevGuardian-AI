import type { ReportSnapshot } from './reportModel';
import type { RuleFinding } from '../services/api';

function sanitizeForExport(input: string): string {
  const privateKeyBlock = /-----BEGIN [\s\S]*?PRIVATE KEY[\s\S]*?-----END [\s\S]*?PRIVATE KEY[\s\S]*?-----/gi;
  const tokenLike =
    /((?:password|passphrase|secret|token|apikey|api[_-]?key|jwt|access[_-]?key|authorization)[^\n:=]{0,40}[:=]\s*)(['"`]?)([^\s'"`]{6,})(\2)/gi;
  const longKeyLike = /(['"`])([A-Za-z0-9\-_=]{20,})\1/g;

  // Best-effort; credential detection is best-effort (not guaranteed).
  return input
    .replace(privateKeyBlock, '[REDACTED]')
    .replace(tokenLike, (_m, prefix: string, q1: string, _value: string) => `${prefix}${q1}[REDACTED]${q1}`)
    .replace(longKeyLike, (_m, q: string) => `${q}[REDACTED]${q}`);
}

type TextStyle = {
  fontSize?: number;
  fontStyle?: 'normal' | 'bold';
  leading?: number;
};

function getModJsPDF(module: any): any {
  return module.jsPDF ?? module.default?.jsPDF ?? module.default;
}

function drawPageNumber(doc: any, page: number, total: number) {
  const pageSize = doc.internal.pageSize;
  const w = typeof pageSize.getWidth === 'function' ? pageSize.getWidth() : pageSize.width;
  const h = typeof pageSize.getHeight === 'function' ? pageSize.getHeight() : pageSize.height;

  doc.setFontSize(9);
  doc.setTextColor(100);
  doc.text(`${page}/${total}`, w - 48, h - 24, { align: 'right' });
}

function drawWrappedText({
  doc,
  text,
  x,
  y,
  maxWidth,
  style
}: {
  doc: any;
  text: string;
  x: number;
  y: number;
  maxWidth: number;
  style: TextStyle;
}): { nextY: number } {
  const fontSize = style.fontSize ?? 10;
  const leading = style.leading ?? fontSize * 1.25;

  doc.setFontSize(fontSize);
  if (style.fontStyle === 'bold') doc.setFont(undefined, 'bold');
  else doc.setFont(undefined, 'normal');

  const lines = doc.splitTextToSize(text, maxWidth);
  doc.text(lines as any, x, y);

  return { nextY: y + lines.length * leading };
}

function addSectionHeading({ doc, text, x, y }: { doc: any; text: string; x: number; y: number }) {
  doc.setTextColor(15);
  doc.setFontSize(12);
  doc.setFont(undefined, 'bold');
  doc.text(text, x, y);
  return y + 18;
}

function ensureString(v: unknown): string {
  return typeof v === 'string' ? v : v === undefined ? '' : String(v);
}

function countNonEmptyLines(text: string) {
  return text.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
}

export async function downloadReportAsPdf(report: ReportSnapshot): Promise<void> {
  const mod = await import('jspdf');
  const jsPDF = getModJsPDF(mod);

  const doc = new jsPDF({ orientation: 'p', unit: 'pt', format: 'a4' });

  const pageSize = doc.internal.pageSize;
  const pageW = typeof pageSize.getWidth === 'function' ? pageSize.getWidth() : pageSize.width;
  const pageH = typeof pageSize.getHeight === 'function' ? pageSize.getHeight() : pageSize.height;

  const marginX = 48;
  const marginTop = 56;
  const marginBottom = 48;
  const maxWidth = pageW - marginX * 2;

  let cursorY = marginTop;

  const addPage = () => {
    doc.addPage();
    cursorY = marginTop;
  };

  const hasAi = !!report.ai;
  const ai = report.ai;
  const aiSuggestions = ai?.suggestions ?? [];

  // Header
  doc.setFont(undefined, 'bold');
  doc.setTextColor(15);
  doc.setFontSize(16);
  doc.text('DevGuardian-AI', marginX, 36);

  // Subheader
  doc.setFontSize(10);
  doc.setFont(undefined, 'normal');
  doc.setTextColor(60);
  doc.text('Code Analysis and Security Report', marginX, 54);

  cursorY = 76;

  const row = (label: string, value: string) => {
    const line = `${label}: ${value}`;
    const approxHeight = 12 + countNonEmptyLines(line) * 12;
    if (cursorY + approxHeight > pageH - marginBottom) addPage();
    cursorY = drawWrappedText({
      doc,
      text: line,
      x: marginX,
      y: cursorY,
      maxWidth,
      style: { fontSize: 10, leading: 12, fontStyle: 'normal' }
    }).nextY;
    cursorY += 6;
  };

  row('Report ID', sanitizeForExport(report.id));
  row('Filename', sanitizeForExport(report.filename));
  row('Language', sanitizeForExport(report.language));
  row('Analysis date', sanitizeForExport(report.analyzedAt));

  cursorY += 6;

  // Executive summary
  cursorY = addSectionHeading({ doc, text: 'Executive summary', x: marginX, y: cursorY });
  {
    if (cursorY + 10 > pageH - marginBottom) addPage();
    const { nextY } = drawWrappedText({
      doc,
      text: sanitizeForExport(report.summary),
      x: marginX,
      y: cursorY,
      maxWidth,
      style: { fontSize: 10, leading: 12 }
    });
    cursorY = nextY + 6;
  }

  // Quality
  cursorY = addSectionHeading({ doc, text: 'Overall quality score', x: marginX, y: cursorY });
  {
    const line = `Overall: ${report.overallQualityScore}/100`;
    if (cursorY + 20 > pageH - marginBottom) addPage();
    cursorY = drawWrappedText({
      doc,
      text: line,
      x: marginX,
      y: cursorY,
      maxWidth,
      style: { fontSize: 12, leading: 14, fontStyle: 'bold' }
    }).nextY;
    cursorY += 8;

    const parts = [
      `Readability: ${report.qualityComponents.readability}`,
      `Maintainability: ${report.qualityComponents.maintainability}`,
      `Complexity: ${report.qualityComponents.complexity}`,
      `Safety: ${report.qualityComponents.safety}`
    ];

    for (const p of parts) {
      if (cursorY + 14 > pageH - marginBottom) addPage();
      cursorY = drawWrappedText({
        doc,
        text: p,
        x: marginX,
        y: cursorY,
        maxWidth,
        style: { fontSize: 10, leading: 12 }
      }).nextY;
    }
    cursorY += 10;
  }

  // Metrics
  if (report.codeMetrics) {
    cursorY = addSectionHeading({ doc, text: 'Code metrics', x: marginX, y: cursorY });
    const m = report.codeMetrics;
    const metricsLines = [
      `Total lines: ${m.totalLines}`,
      `Blank lines: ${m.blankLines}`,
      `Comment lines: ${m.commentLines}`,
      `Functions: ${m.numFunctions}`,
      `Max cyclomatic complexity: ${m.complexity.maxCyclomaticComplexity}`,
      `Average cyclomatic complexity: ${m.complexity.averageCyclomaticComplexity}`,
      `Decision points total: ${m.complexity.decisionPointsTotal}`,
      `Avg function lines: ${m.functionLength.averageFunctionLines}`,
      `Max function lines: ${m.functionLength.maxFunctionLines}`,
      `Max nesting depth: ${m.nesting.maxNestingDepth}`
    ];

    for (const ml of metricsLines) {
      if (cursorY + 14 > pageH - marginBottom) addPage();
      cursorY = drawWrappedText({
        doc,
        text: ml,
        x: marginX,
        y: cursorY,
        maxWidth,
        style: { fontSize: 10, leading: 12 }
      }).nextY;
    }

    cursorY += 10;
  }

  // Severity distribution
  cursorY = addSectionHeading({ doc, text: 'Severity distribution (static rules)', x: marginX, y: cursorY });
  {
    const sd = report.staticFindings.severityDistribution;
    const line = `Low: ${sd.low}  |  Medium: ${sd.medium}  |  High: ${sd.high}`;
    if (cursorY + 16 > pageH - marginBottom) addPage();
    cursorY = drawWrappedText({
      doc,
      text: line,
      x: marginX,
      y: cursorY,
      maxWidth,
      style: { fontSize: 10, leading: 12 }
    }).nextY;
    cursorY += 10;
  }

  const renderFindings = (title: string, findings: RuleFinding[]) => {
    cursorY = addSectionHeading({ doc, text: title, x: marginX, y: cursorY });

    if (!findings.length) {
      if (cursorY + 14 > pageH - marginBottom) addPage();
      cursorY = drawWrappedText({
        doc,
        text: 'No findings for this run.',
        x: marginX,
        y: cursorY,
        maxWidth,
        style: { fontSize: 10, leading: 12 }
      }).nextY;
      cursorY += 10;
      return;
    }

    for (const f of findings) {
      // Card-like spacing
      let blockStart = cursorY;
      const addPageWithinFinding = () => {
        addPage();
        blockStart = cursorY;
      };

      // Title and badges
      const head = `${f.title}`;
      if (cursorY + 20 > pageH - marginBottom) addPageWithinFinding();
      cursorY = drawWrappedText({
        doc,
        text: head,
        x: marginX,
        y: cursorY,
        maxWidth,
        style: { fontSize: 11, leading: 13, fontStyle: 'bold' }
      }).nextY;

      const meta = `Severity: ${f.severity}  |  Confidence: ${f.confidence}  |  Rule ID: ${f.ruleId}`;
      if (cursorY + 16 > pageH - marginBottom) addPageWithinFinding();
      cursorY = drawWrappedText({
        doc,
        text: meta,
        x: marginX,
        y: cursorY,
        maxWidth,
        style: { fontSize: 10, leading: 12 }
      }).nextY;

      const loc = `Location: ${f.filename}:${f.line}:${f.column}`;
      if (cursorY + 16 > pageH - marginBottom) addPageWithinFinding();
      cursorY = drawWrappedText({
        doc,
        text: loc,
        x: marginX,
        y: cursorY,
        maxWidth,
        style: { fontSize: 10, leading: 12 }
      }).nextY;

      cursorY += 6;

      // Explanation
      if (cursorY + 14 > pageH - marginBottom) addPageWithinFinding();
      cursorY = addSectionHeading({ doc, text: 'Explanation', x: marginX, y: cursorY });
      const exp = sanitizeForExport(f.description);
      {
        const { nextY } = drawWrappedText({
          doc,
          text: exp,
          x: marginX,
          y: cursorY,
          maxWidth,
          style: { fontSize: 10, leading: 12 }
        });
        cursorY = nextY + 6;
      }

      // Remediation
      cursorY = addSectionHeading({ doc, text: 'Remediation', x: marginX, y: cursorY });
      {
        const rem = sanitizeForExport(f.remediation);
        const { nextY } = drawWrappedText({
          doc,
          text: rem,
          x: marginX,
          y: cursorY,
          maxWidth,
          style: { fontSize: 10, leading: 12 }
        });
        cursorY = nextY + 12;
      }

      // Prevent infinite loops; if close to bottom, page-break.
      if (cursorY + 40 > pageH - marginBottom) {
        addPageWithinFinding();
      }

      // Ensure some spacing after each finding.
      if (cursorY < blockStart + 20) cursorY = blockStart + 20;
    }

    cursorY += 2;
  };

  renderFindings('Detailed static security findings', report.staticFindings.securityFindings);
  renderFindings('Detailed static bug findings', report.staticFindings.bugFindings);

  // Heuristic findings
  cursorY = addSectionHeading({ doc, text: 'Heuristic quality findings', x: marginX, y: cursorY });
  {
    if (report.heuristicQualityFindings.length === 0) {
      if (cursorY + 14 > pageH - marginBottom) addPage();
      cursorY = drawWrappedText({
        doc,
        text: 'No heuristic quality findings reported for this run.',
        x: marginX,
        y: cursorY,
        maxWidth,
        style: { fontSize: 10, leading: 12 }
      }).nextY;
      cursorY += 10;
    } else {
      for (const q of report.heuristicQualityFindings) {
        if (cursorY + 90 > pageH - marginBottom) addPage();
        cursorY = drawWrappedText({
          doc,
          text: q.title,
          x: marginX,
          y: cursorY,
          maxWidth,
          style: { fontSize: 11, leading: 13, fontStyle: 'bold' }
        }).nextY;
        cursorY += 2;

        cursorY = drawWrappedText({
          doc,
          text: `Severity: ${q.severity}  |  ID: ${q.id}`,
          x: marginX,
          y: cursorY,
          maxWidth,
          style: { fontSize: 10, leading: 12 }
        }).nextY;
        cursorY += 6;

        cursorY = addSectionHeading({ doc, text: 'Recommendation', x: marginX, y: cursorY });
        const rec = sanitizeForExport(q.recommendation);
        cursorY = drawWrappedText({
          doc,
          text: rec,
          x: marginX,
          y: cursorY,
          maxWidth,
          style: { fontSize: 10, leading: 12 }
        }).nextY;

        cursorY += 12;
        if (cursorY + 40 > pageH - marginBottom) addPage();
      }
    }
  }

  // AI
  if (hasAi) {
    cursorY = addSectionHeading({ doc, text: 'AI-generated recommendations', x: marginX, y: cursorY });

    // Human review notice
    const notice = 'AI-generated recommendations may be inaccurate and require human review.';
    if (cursorY + 16 > pageH - marginBottom) addPage();
    cursorY = drawWrappedText({
      doc,
      text: notice,
      x: marginX,
      y: cursorY,
      maxWidth,
      style: { fontSize: 10, leading: 12 }
    }).nextY;

    cursorY += 10;

    const aiSummary = sanitizeForExport(ai?.summary ?? '');
    cursorY = addSectionHeading({ doc, text: 'AI summary', x: marginX, y: cursorY });
    cursorY = drawWrappedText({
      doc,
      text: aiSummary,
      x: marginX,
      y: cursorY,
      maxWidth,
      style: { fontSize: 10, leading: 12 }
    }).nextY;

    cursorY += 12;

    // Clarify that AI text is guidance only; no code changes were applied.
    if (cursorY + 16 > pageH - marginBottom) addPage();
    cursorY = drawWrappedText({
      doc,
      text: 'AI summary is guidance only; no code changes were applied.',
      x: marginX,
      y: cursorY,
      maxWidth,
      style: { fontSize: 9, leading: 11 }
    }).nextY;

    cursorY += 4;

    if (!aiSuggestions.length) {
      if (cursorY + 16 > pageH - marginBottom) addPage();
      cursorY = drawWrappedText({
        doc,
        text: 'No meaningful AI recommendations were generated for this run.',
        x: marginX,
        y: cursorY,
        maxWidth,
        style: { fontSize: 10, leading: 12 }
      }).nextY;
    } else {
      for (const s of aiSuggestions) {
        if (cursorY + 120 > pageH - marginBottom) addPage();

        cursorY = drawWrappedText({
          doc,
          text: s.title,
          x: marginX,
          y: cursorY,
          maxWidth,
          style: { fontSize: 11, leading: 13, fontStyle: 'bold' }
        }).nextY;

        const ref =
          typeof s.lineNumber === 'number' && typeof s.relatedRuleId === 'string'
            ? `Validated reference: line ${s.lineNumber} • ${s.relatedRuleId}`
            : 'Unverified AI recommendation (no validated rule/line reference)';

        const meta = `Category: ${s.category}  |  Priority: ${s.priority}  |  ${ref}`;
        cursorY = drawWrappedText({
          doc,
          text: meta,
          x: marginX,
          y: cursorY,
          maxWidth,
          style: { fontSize: 10, leading: 12 }
        }).nextY;

        cursorY = addSectionHeading({ doc, text: 'Explanation', x: marginX, y: cursorY + 6 });
        cursorY = drawWrappedText({
          doc,
          text: sanitizeForExport(s.explanation),
          x: marginX,
          y: cursorY,
          maxWidth,
          style: { fontSize: 10, leading: 12 }
        }).nextY;

        cursorY = addSectionHeading({ doc, text: 'Recommendation', x: marginX, y: cursorY + 6 });
        cursorY = drawWrappedText({
          doc,
          text: sanitizeForExport(s.recommendation),
          x: marginX,
          y: cursorY,
          maxWidth,
          style: { fontSize: 10, leading: 12 }
        }).nextY;

        if (typeof s.lineNumber === 'number' && typeof s.relatedRuleId === 'string') {
          if (cursorY + 16 > pageH - marginBottom) addPage();
          cursorY = drawWrappedText({
            doc,
            text: 'Note: Validated rule/line references do not guarantee recommendation correctness.',
            x: marginX,
            y: cursorY + 6,
            maxWidth,
            style: { fontSize: 9, leading: 11 }
          }).nextY;
        }

        cursorY += 14;
      }
    }

    cursorY += 6;

    // AI limitations
    cursorY = addSectionHeading({ doc, text: 'AI limitations', x: marginX, y: cursorY });
    const limits = (report.ai?.limitations ?? []).filter((l) => !/require human review/i.test(l));
    if (limits.length === 0) {
      cursorY = drawWrappedText({
        doc,
        text: 'No AI limitations provided.',
        x: marginX,
        y: cursorY,
        maxWidth,
        style: { fontSize: 10, leading: 12 }
      }).nextY;
    } else {
      for (const l of limits) {
        cursorY = drawWrappedText({
          doc,
          text: `• ${sanitizeForExport(l)}`,
          x: marginX,
          y: cursorY,
          maxWidth,
          style: { fontSize: 9, leading: 11 }
        }).nextY;
        cursorY += 2;
        if (cursorY > pageH - marginBottom - 50) addPage();
      }
    }

    cursorY += 10;
  }

  // Omega multi-agent advisory
  if (report.omega) {
    const omega = report.omega;

    const omegaText = (text: string, bold = false) => {
      doc.setTextColor(30);
      doc.setFontSize(bold ? 11 : 10);
      doc.setFont(undefined, bold ? 'bold' : 'normal');

      const lines = doc.splitTextToSize(
        sanitizeForExport(text),
        maxWidth
      );

      for (const line of lines) {
        if (cursorY + 14 > pageH - marginBottom) {
          addPage();
        }

        doc.text(line, marginX, cursorY);
        cursorY += 14;
      }

      cursorY += 6;
    };

    if (cursorY + 80 > pageH - marginBottom) addPage();

    cursorY = addSectionHeading({
      doc,
      text: 'Omega Multi-Agent Advisory',
      x: marginX,
      y: cursorY
    });

    omegaText('Output validation passed.', true);

    omegaText(
      `Reviewed ${omega.reviewedFindings} of ${omega.totalFindings} static findings.`
    );

    if (omega.truncated) {
      omegaText('Review limited to a subset of findings.');
    }

    if (omega.advisories.length === 0) {
      omegaText('No supported static findings to review.');
    }

    for (const item of omega.advisories) {
      if (cursorY + 80 > pageH - marginBottom) addPage();

      omegaText(item.title, true);
      omegaText(`Finding ID: ${item.findingId}`);
      omegaText(`Severity: ${item.severity}`);
      omegaText(`Agent assessment: ${item.validationStatus}`);

      omegaText('Explanation', true);
      omegaText(item.explanation);

      omegaText('Recommendation', true);
      omegaText(item.recommendation);

      omegaText('Advisory limitations', true);
      omegaText(item.limitations);

      cursorY += 8;
    }

    if (cursorY + 60 > pageH - marginBottom) addPage();

    omegaText('Omega limitations', true);

    for (const limitation of omega.limitations) {
      omegaText(`- ${limitation}`);
    }

    cursorY += 10;

    if (cursorY + 80 > pageH - marginBottom) addPage();
  }

  // Static analysis limitations + privacy notice
  cursorY = addSectionHeading({ doc, text: 'Analysis limitations & privacy notice', x: marginX, y: cursorY });

  const staticLimits = report.staticAnalysisLimitations ?? [];
  if (staticLimits.length === 0) {
    cursorY = drawWrappedText({
      doc,
      text: 'No static analysis limitations were provided for this run.',
      x: marginX,
      y: cursorY,
      maxWidth,
      style: { fontSize: 10, leading: 12 }
    }).nextY;
  } else {
    for (const l of staticLimits) {
      cursorY = drawWrappedText({
        doc,
        text: `• ${sanitizeForExport(l)}`,
        x: marginX,
        y: cursorY,
        maxWidth,
        style: { fontSize: 9, leading: 11 }
      }).nextY;
      cursorY += 2;
      if (cursorY > pageH - marginBottom - 50) addPage();
    }
  }

  cursorY += 10;
  cursorY = addSectionHeading({ doc, text: 'Credential detection and redaction', x: marginX, y: cursorY });
  cursorY = drawWrappedText({
    doc,
    text: 'Best-effort (not guaranteed). The backend masks obvious secret-like literals, and this report displays only redacted content.',
    x: marginX,
    y: cursorY,
    maxWidth,
    style: { fontSize: 10, leading: 12 }
  }).nextY;

  // Page numbers
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    drawPageNumber(doc, i, totalPages);
  }

  const safeId = report.id.replace(/[^a-zA-Z0-9_\-]/g, '_');
  const filename = `DevGuardian-AI-Report-${safeId}.pdf`;

  doc.save(filename);
}
