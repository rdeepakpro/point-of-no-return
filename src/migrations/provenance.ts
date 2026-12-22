import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { sourceFile } from './discover.js';
import type { Metadata } from '../sandbox/protocol.js';

// Skips, failed imports and blocked histories never construct a migration. Keep
// declarations visible without executing initializers in the trusted parent.
function literal(expression: ts.Expression | undefined): unknown {
  if (!expression) return null;
  if (ts.isStringLiteralLike(expression)) return expression.text;
  if (ts.isNumericLiteral(expression)) return Number(expression.text);
  if (expression.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (expression.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (expression.kind === ts.SyntaxKind.NullKeyword) return null;
  return { expression: expression.getText() };
}

async function declaration(file: string) {
  const text = await readFile(await sourceFile(file), 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const classes = source.statements.filter(ts.isClassDeclaration).filter(node =>
    node.members.some(m => ts.isMethodDeclaration(m) && m.name.getText() === 'up'));
  return classes.length === 1 ? classes[0] : undefined;
}

export async function className(file: string) {
  return (await declaration(file))?.name?.text;
}

export async function declarations(file: string): Promise<Partial<Metadata> | null> {
  try {
    const migration = await declaration(file);
    if (!migration) return null;
    const meta: Partial<Metadata> = {};
    for (const member of migration.members) {
      if (!ts.isPropertyDeclaration(member)) continue;
      const key = member.name.getText();
      if (key === 'breaking' || key === 'release') meta[key] = literal(member.initializer);
    }
    return meta;
  } catch {
    return null;
  }
}
