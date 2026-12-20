import ts from 'typescript';

import type { RuleFinding } from '../findings';
import { detectBugRules } from './bugRules';
import { detectSecurityRules } from './securityRules';

export type DetectorParams = {
  sourceCode: string;
  filename: string;
  sourceFile: ts.SourceFile;
  typeChecker: ts.TypeChecker;
  program: ts.Program;
};

export function detectAllRules(params: DetectorParams): RuleFinding[] {
  const bug = detectBugRules(params);
  const security = detectSecurityRules(params);

  return [...bug, ...security];
}
