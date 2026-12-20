import ts from 'typescript';

import type { RuleFinding } from '../findings';

export function getLineAndColumn(sourceFile: ts.SourceFile, node: ts.Node) {
  const start = node.getStart(sourceFile, false);
  const pos = sourceFile.getLineAndCharacterOfPosition(start);
  return { line: pos.line + 1, column: pos.character + 1 };
}

export function getNodeText(sourceFile: ts.SourceFile, node: ts.Node) {
  return node.getText(sourceFile).trim();
}

export function isDefinitelyTerminatingStatement(stmt: ts.Statement): boolean {
  return (
    ts.isReturnStatement(stmt) ||
    ts.isThrowStatement(stmt) ||
    ts.isBreakStatement(stmt) ||
    ts.isContinueStatement(stmt)
  );
}

export function isIdentifierNamed(node: ts.Node, name: string) {
  return ts.isIdentifier(node) && node.text === name;
}

export function maybeStringLiteralText(expr: ts.Expression): string | null {
  if (ts.isStringLiteralLike(expr)) return expr.text;
  if (ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
  return null;
}

export function maybeNoSubstitutionTemplateText(expr: ts.Expression): string | null {
  return ts.isNoSubstitutionTemplateLiteral(expr) ? expr.text : null;
}

export function isIdentifierReference(node: ts.Identifier, sourceFile: ts.SourceFile) {
  // Identifiers in property-access `obj.x` are property names, not variable refs.
  // Identifiers in object-literal shorthand are refs to the variable.
  const parent = node.parent;
  if (!parent) return true;

  if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
    return false;
  }
  if (ts.isPropertyAssignment(parent) && parent.name === node) {
    return false;
  }
  if (ts.isMethodDeclaration(parent) && parent.name === node) {
    return false;
  }
  if (ts.isClassDeclaration(parent) && parent.name === node) {
    return false;
  }

  // In general, treat identifier nodes as references.
  return true;
}

export function toFindingLocation(sourceFile: ts.SourceFile, node: ts.Node) {
  return getLineAndColumn(sourceFile, node);
}

export function ensureNonEmptyTrim(s: string) {
  const t = s.trim();
  return t.length > 0 ? t : null;
}

export function createFileScopeMap<T>() {
  return new Map<string, T>();
}

export type FindingWithLocation = Omit<RuleFinding, 'filename' | 'line' | 'column'> & {
  filename: string;
  line: number;
  column: number;
};
