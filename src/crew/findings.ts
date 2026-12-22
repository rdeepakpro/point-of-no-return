import { Linter } from 'eslint';
import { configs, rules } from 'eslint-plugin-sonarjs';
import ts from 'typescript-eslint';
import type { Change } from './ports.js';

const recommended = configs.recommended;
const syntaxRules: Linter.RulesRecord = {};
for (const [name, rule] of Object.entries(rules)) {
  const docs = rule.meta?.docs;
  if (!docs || !('requiresTypeChecking' in docs) || docs.requiresTypeChecking !== false) continue;
  const id = 'sonarjs/' + name;
  const setting = recommended.rules?.[id];
  if (setting) syntaxRules[id] = setting;
}
const config: Linter.Config = { ...recommended, files: ['**/*.ts'], rules: syntaxRules,
  languageOptions: { parser: ts.parser }, linterOptions: { noInlineConfig: true } };

function lint(source: string) {
  const messages = new Linter().verify(source, config, { filename: 'migration.ts', allowInlineConfig: false });
  return messages.map(m => ({ line: m.line, text: `${m.ruleId ?? 'parser'}: ${m.message}` }));
}

export function findings(change: Change) {
  // Match occurrences, not line numbers: unchanged code can move when down grows.
  const old = new Map<string, number>();
  for (const { text } of lint(change.before)) old.set(text, (old.get(text) ?? 0) + 1);
  const added: string[] = [];
  for (const { text, line } of lint(change.after)) {
    const count = old.get(text) ?? 0;
    if (count) old.set(text, count - 1);
    else added.push(`line ${line}: ${text}`);
  }
  return added;
}
