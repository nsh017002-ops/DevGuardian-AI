import { test } from 'node:test';
import assert from 'node:assert/strict';

import { generateAiSuggestions, AiSuggestionsError } from './aiSuggestionService';
import { analyzeCodeEngine } from '../analyzers/analyzeEngine';

function makeRequest(sourceCode: string) {
  return {
    sourceCode,
    filename: 'sample.js',
    language: 'javascript' as const
  };
}

test('generateAiSuggestions succeeds and preserves grounded relatedRuleId + valid lineNumber', async () => {
  const source = "eval('x');"; // 1 line

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Avoid eval',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'Use safer parsing/dispatch',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 1
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(res.analysis.status, 'ok');
  assert.ok(res.analysis.quality);
  assert.equal(res.ai.suggestions.length, 1);
  assert.equal(res.ai.suggestions[0].relatedRuleId, 'SEC-UNSAFE-DYNAMIC-CODE');
  assert.equal(res.ai.suggestions[0].lineNumber, 1);
});

test('generateAiSuggestions rejects invalid JSON syntax from the model', async () => {
  const source = "eval('x');";

  const ollamaService = {
    generateText: async () => {
      return { text: 'not json', truncated: false };
    }
  } as any;

  await assert.rejects(
    () =>
      generateAiSuggestions({
        request: makeRequest(source),
        ollamaService
      }),
    (err: any) => {
      assert.ok(err instanceof AiSuggestionsError);
      assert.equal(err.code, 'malformed_ai_output');
      return true;
    }
  );
});

test('generateAiSuggestions allows empty suggestions when no meaningful improvements are needed', async () => {
  const source = "eval('x');";

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: []
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(res.ai.suggestions.length, 0);
  assert.ok(
    res.ai.limitations.some((l) => /require human review/i.test(l))
  );
});

test('generateAiSuggestions consolidates duplicate suggestions', async () => {
  const source = "eval('x');";

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Avoid eval',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'Use safer parsing/dispatch',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 1
            },
            {
              id: 's2',
              title: 'Avoid eval',
              category: 'security',
              priority: 'medium',
              explanation: 'duplicate content',
              recommendation: 'Use safer parsing/dispatch',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 1
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(res.ai.suggestions.length, 1);
  assert.equal(res.ai.suggestions[0].relatedRuleId, 'SEC-UNSAFE-DYNAMIC-CODE');
  assert.equal(res.ai.suggestions[0].lineNumber, 1);
});

test('generateAiSuggestions always includes a human-review limitation even if limitations is empty', async () => {
  const source = "eval('x');";

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: [],
          suggestions: [
            {
              id: 's1',
              title: 'Avoid eval',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'Use safer parsing/dispatch',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 1
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.ok(res.ai.limitations.some((l) => /require human review/i.test(l)));
});

// Next: line-number validation

test('generateAiSuggestions omits invalid lineNumber that exceeds actual source line count', async () => {
  const source = "eval('x');"; // 1 line

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Avoid eval',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'Use safer parsing/dispatch',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 99
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(res.ai.suggestions.length, 1);
  assert.equal(res.ai.suggestions[0].relatedRuleId, 'SEC-UNSAFE-DYNAMIC-CODE');
  assert.equal(res.ai.suggestions[0].lineNumber, undefined);
});

test('generateAiSuggestions omits lineNumber that does not match static finding lines for the grounded ruleId', async () => {
  const source = "eval('x');\nconsole.log('y');"; // finding at line 1, total lines 2

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Avoid eval',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'Use safer parsing/dispatch',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 2
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(res.ai.suggestions.length, 1);
  assert.equal(res.ai.suggestions[0].relatedRuleId, 'SEC-UNSAFE-DYNAMIC-CODE');
  assert.equal(res.ai.suggestions[0].lineNumber, undefined);
});

test('generateAiSuggestions omits relatedRuleId (and lineNumber) when ruleId is not grounded in static findings', async () => {
  const source = "eval('x');"; // 1 line

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Avoid eval',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'Use safer parsing/dispatch',
              relatedRuleId: 'NO-SUCH-RULE',
              lineNumber: 1
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(res.ai.suggestions.length, 1);
  assert.equal(res.ai.suggestions[0].relatedRuleId, undefined);
  assert.equal(res.ai.suggestions[0].lineNumber, undefined);
});

test('generateAiSuggestions throws truncated_ai_output when Ollama reports truncation', async () => {
  const source = "eval('x');";

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Avoid eval',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'Use safer parsing/dispatch'
            }
          ]
        }),
        truncated: true
      };
    }
  } as any;

  await assert.rejects(
    () =>
      generateAiSuggestions({
        request: makeRequest(source),
        ollamaService
      }),
    (err: any) => {
      assert.ok(err instanceof AiSuggestionsError);
      assert.equal(err.code, 'truncated_ai_output');
      return true;
    }
  );
});

test('generateAiSuggestions surfaces Ollama service failures', async () => {
  const source = "eval('x');";

  const ollamaService = {
    generateText: async () => {
      throw new Error('Ollama generate failed');
    }
  } as any;

  await assert.rejects(
    () =>
      generateAiSuggestions({
        request: makeRequest(source),
        ollamaService
      }),
    (err: any) => {
      assert.ok(err instanceof Error);
      assert.equal(err.message, 'Ollama generate failed');
      return true;
    }
  );
});

test('generateAiSuggestions throws malformed_ai_output on missing required suggestion fields', async () => {
  const source = "eval('x');";

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Avoid eval',
              category: 'security',
              priority: 'high',
              // missing explanation + recommendation
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 1
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  await assert.rejects(
    () =>
      generateAiSuggestions({
        request: makeRequest(source),
        ollamaService
      }),
    (err: any) => {
      assert.ok(err instanceof AiSuggestionsError);
      assert.equal(err.code, 'malformed_ai_output');
      return true;
    }
  );
});

test('generateAiSuggestions redacts credential literals from the prompt source excerpt (preserves line breaks)', async () => {
  const secret = 'DUMMYCREDENTIAL1234567890ABCDEF';
  const source = `const password = "${secret}";\nconsole.log(password);\n`;

  let capturedPrompt = '';

  const ollamaService = {
    generateText: async (prompt: string) => {
      capturedPrompt = prompt;
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Avoid logging secrets',
              category: 'security',
              priority: 'high',
              explanation: 'Do not log secrets',
              recommendation: 'Remove sensitive logging'
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.ok(capturedPrompt.length > 0);
  assert.ok(!capturedPrompt.includes(secret));
  assert.ok(capturedPrompt.includes('[REDACTED]'));

  // Ensure the redacted excerpt still preserves line breaks.
  const start = capturedPrompt.indexOf('Source excerpt:\n');
  assert.ok(start >= 0);
  const excerptStart = start + 'Source excerpt:\n'.length;
  const excerptEnd = capturedPrompt.indexOf('\n---', excerptStart);
  assert.ok(excerptEnd >= 0);
  const excerpt = capturedPrompt.slice(excerptStart, excerptEnd);

  const countLines = (s: string) => s.replace(/\r/g, '').split('\n').length;
  assert.equal(countLines(excerpt), countLines(source));
});

test('generateAiSuggestions sanitizes all AI-generated text fields in the API response', async () => {
  const secret = 'DUMMYCREDENTIAL1234567890ABCDEF';
  const source = `const password = "${secret}";\n`;

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: `Use ${secret} safely`,
          limitations: [`Avoid ${secret}`],
          suggestions: [
            {
              id: 's1',
              title: `Title ${secret}`,
              category: 'security',
              priority: 'high',
              explanation: `Explanation ${secret}`,
              recommendation: `Recommendation ${secret}`,
              relatedRuleId: 'SEC-HARDCODED-CREDENTIALS',
              lineNumber: 1
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.ok(!res.ai.summary.includes(secret));
  assert.ok(res.ai.summary.includes('[REDACTED]'));

  // All limitations must be sanitized (no raw secret values).
  for (const l of res.ai.limitations) {
    assert.ok(!l.includes(secret));
  }

  // At least one limitation (the one derived from the AI output) must contain the redaction placeholder.
  assert.ok(res.ai.limitations.some((l) => l.includes('[REDACTED]')));

  assert.equal(res.ai.suggestions.length, 1);
  const s = res.ai.suggestions[0];
  assert.ok(!s.title.includes(secret));
  assert.ok(!s.explanation.includes(secret));
  assert.ok(!s.recommendation.includes(secret));
  assert.ok(s.title.includes('[REDACTED]'));
  assert.ok(s.explanation.includes('[REDACTED]'));
  assert.ok(s.recommendation.includes('[REDACTED]'));
});

// Phase 7B: recommendation relevance / false reference validation

test('generateAiSuggestions clears validated references when recommendation remediation does not match the grounded static finding', async () => {
  const source = `function calculateTotal(items) {\n  const unusedConst = 42;\n  let result = 0;\n  if (items == 0) {\n    result = 1;\n  }\n  return result;\n}\n`;

  const analysis = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.js',
    language: 'javascript'
  });

  const unused = analysis.ruleFindings?.find((f) => f.ruleId === 'BUG-UNUSED-VARIABLE');
  const equality = analysis.ruleFindings?.find((f) => f.ruleId === 'BUG-SUSPICIOUS-EQUALITY-COMPARISON');

  if (!unused || !equality) {
    throw new Error('Expected static findings missing for test fixture');
  }

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Remove unused variable',
              category: 'correctness',
              priority: 'high',
              explanation: 'The variable is unused',
              recommendation: 'Remove the unused declaration (unusedConst) to improve correctness.',
              relatedRuleId: 'BUG-UNUSED-VARIABLE',
              lineNumber: unused.line
            },
            {
              id: 's2',
              title: 'Use strict equality',
              category: 'correctness',
              priority: 'high',
              explanation: 'Loose equality can coerce types unexpectedly',
              recommendation: 'Replace == with strict equality (===) and use strict comparisons.',
              relatedRuleId: 'BUG-SUSPICIOUS-EQUALITY-COMPARISON',
              lineNumber: equality.line
            },
            {
              id: 's3',
              title: 'Convert to arrow function',
              category: 'performance',
              priority: 'high',
              explanation: 'Optional: style/convenience',
              recommendation: 'Convert calculateTotal to an arrow function (items => ...).'
            },
            {
              id: 's4',
              title: 'Replace const with let',
              category: 'maintainability',
              priority: 'medium',
              explanation: 'This is unnecessary',
              recommendation: 'Replace const with let for unusedConst.',
              relatedRuleId: 'BUG-UNUSED-VARIABLE',
              lineNumber: unused.line
            },
            {
              id: 's5',
              title: 'Replace switch with if',
              category: 'maintainability',
              priority: 'medium',
              explanation: 'Switch is less clear',
              recommendation: 'Replace the switch statement with if/else logic.',
              relatedRuleId: 'BUG-SUSPICIOUS-EQUALITY-COMPARISON',
              lineNumber: equality.line
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  const byId = Object.fromEntries(res.ai.suggestions.map((s) => [s.id, s]));

  assert.equal(byId['s1'].relatedRuleId, 'BUG-UNUSED-VARIABLE');
  assert.equal(byId['s1'].lineNumber, unused.line);

  assert.equal(byId['s2'].relatedRuleId, 'BUG-SUSPICIOUS-EQUALITY-COMPARISON');
  assert.equal(byId['s2'].lineNumber, equality.line);

  // Unsupported/degraded recommendations should be removed from final output.
  assert.equal(byId['s3'], undefined);
  assert.equal(byId['s4'], undefined);
  assert.equal(byId['s5'], undefined);

  assert.equal(res.ai.suggestions.length, 2);
  assert.equal(res.ai.suggestions.some((s) => s.id === 's1'), true);
  assert.equal(res.ai.suggestions.some((s) => s.id === 's2'), true);
});

test('Phase 7B: retries once and requests JSON format from Ollama when the model returns malformed JSON', async () => {
  const source = "eval('x');";

  let callCount = 0;
  let capturedFormat: any;

  const ollamaService = {
    generateText: async (_prompt: string, opts: any) => {
      callCount += 1;
      capturedFormat = opts?.format;
      if (callCount === 1) {
        return { text: 'not json', truncated: false };
      }
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Avoid eval',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'Use safer parsing/dispatch',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 1
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(callCount, 2);
  assert.equal(capturedFormat, 'json');
  assert.equal(res.ai.suggestions.length, 1);
  assert.equal(res.ai.suggestions[0].relatedRuleId, 'SEC-UNSAFE-DYNAMIC-CODE');
  assert.equal(res.ai.suggestions[0].lineNumber, 1);
});

test('Phase 7B: removes recommendations that claim switch-to-if conversion when the source has no switch statement', async () => {
  const source = "eval('x');";

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Avoid eval',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'Replace the switch statement with if/else logic.',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 1
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(res.ai.suggestions.length, 0);
});

test('Phase 7B: removes recommendations that claim modifications were already applied', async () => {
  const source = "eval('x');";

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Avoid eval',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'This code has already fixed the eval usage.',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 1
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(res.ai.suggestions.length, 0);
});

test('Phase 7B: removes arrow-function conversion performance recommendations (no evidence)', async () => {
  const source = "eval('x');";

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Convert to arrow function',
              category: 'performance',
              priority: 'high',
              explanation: 'Style improvement',
              recommendation: 'Convert to an arrow function (items => ...).',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 1
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(res.ai.suggestions.length, 0);
});

test('Phase 7B: partial grounding keeps a consistent unused-variable rule association but drops lineNumber', async () => {
  const source = "const unusedConst = 42;\nconsole.log('x');";

  const analysis = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.js',
    language: 'javascript'
  });

  const unused = analysis.ruleFindings?.find((f) => f.ruleId === 'BUG-UNUSED-VARIABLE');
  if (!unused) throw new Error('Expected unused-variable finding missing');

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Remove unused',
              category: 'correctness',
              priority: 'high',
              explanation: 'Unused constant',
              recommendation: 'Remove the unused declaration (unusedConst).',
              relatedRuleId: 'BUG-UNUSED-VARIABLE',
              // Intentionally wrong lineNumber to force partial grounding.
              lineNumber: 2
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(res.ai.suggestions.length, 1);
  assert.equal(res.ai.suggestions[0].relatedRuleId, 'BUG-UNUSED-VARIABLE');
  assert.equal(res.ai.suggestions[0].lineNumber, undefined);
});

test('Phase 7B: rejects const-to-let recommendations for unused-variable findings even when partially grounded', async () => {
  const source = "const unusedConst = 42;\nconsole.log('x');";

  const analysis = analyzeCodeEngine({
    sourceCode: source,
    filename: 'sample.js',
    language: 'javascript'
  });

  const unused = analysis.ruleFindings?.find((f) => f.ruleId === 'BUG-UNUSED-VARIABLE');
  if (!unused) throw new Error('Expected unused-variable finding missing');

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Replace const with let',
              category: 'maintainability',
              priority: 'medium',
              explanation: 'This is unnecessary',
              recommendation: 'Replace const with let for unusedConst.',
              relatedRuleId: 'BUG-UNUSED-VARIABLE',
              // Intentionally wrong lineNumber to force partial grounding.
              lineNumber: 2
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(res.ai.suggestions.length, 0);
});

test('Phase 7B: removes redundant equality recommendations when the condition already exists', async () => {
  const source = `function f(quantity) {\n  if (quantity == 0) {\n    return 'zero';\n  }\n  return 'other';\n}`;

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 's1',
              title: 'Handle quantity == 0',
              category: 'correctness',
              priority: 'high',
              explanation: 'Loose equality can be risky',
              recommendation: 'Add/adjust a guard: if (quantity == 0) { /* ... */ }',
              relatedRuleId: 'BUG-SUSPICIOUS-EQUALITY-COMPARISON',
              lineNumber: 2
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(res.ai.suggestions.length, 0);
});

test('Phase 7B: prefers a small number of meaningful recommendations over filling the model quota', async () => {
  const source = "eval('x');";

  const ollamaService = {
    generateText: async () => {
      return {
        text: JSON.stringify({
          summary: 'ok',
          limitations: ['local only'],
          suggestions: [
            {
              id: 'a',
              title: 'Avoid eval A',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'Use safer parsing/dispatch A',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 1
            },
            {
              id: 'b',
              title: 'Avoid eval B',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'Use safer parsing/dispatch B',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 1
            },
            {
              id: 'c',
              title: 'Avoid eval C',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'Use safer parsing/dispatch C',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 1
            },
            {
              id: 'd',
              title: 'Avoid eval D',
              category: 'security',
              priority: 'high',
              explanation: 'eval is unsafe',
              recommendation: 'Use safer parsing/dispatch D',
              relatedRuleId: 'SEC-UNSAFE-DYNAMIC-CODE',
              lineNumber: 1
            }
          ]
        }),
        truncated: false
      };
    }
  } as any;

  const res = await generateAiSuggestions({
    request: makeRequest(source),
    ollamaService
  });

  assert.equal(res.ai.suggestions.length, 3);
});
