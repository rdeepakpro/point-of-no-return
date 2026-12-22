import ts from 'typescript';
import type { Change } from './ports.js';

function importsRunner(source: ts.SourceFile) {
  return source.statements.filter(ts.isImportDeclaration).some(statement => {
    const bindings = statement.importClause?.namedBindings;
    return bindings && ts.isNamedImports(bindings) && bindings.elements.some(spec =>
      spec.name.text === 'QueryRunner' && (!spec.propertyName || spec.propertyName.text === 'QueryRunner'));
  });
}
function body(text: string) {
  const source = ts.createSourceFile('migration.ts', text, ts.ScriptTarget.Latest, true);
  const methods = source.statements.filter(ts.isClassDeclaration).flatMap(c => c.members.filter(ts.isMethodDeclaration))
    .filter(m => m.name.getText(source) === 'down');
  const method = methods[0];
  if (methods.length !== 1 || !method?.body) throw new Error('Expected one down method');
  const { body: block, parameters } = method;
  const prefix = text.slice(0, block.getStart(source));
  const withRunner = !parameters.length && importsRunner(source)
    ? prefix.slice(0, parameters.pos) + 'queryRunner: QueryRunner' + prefix.slice(parameters.pos) : undefined;
  return { block, prefix, withRunner, suffix: text.slice(block.end), code: block.getText(source) };
}
function unsafe(node: ts.Node): string | undefined {
  if (ts.isIdentifier(node) && node.text === 'arguments') return 'Forbidden arguments';
  if (ts.isCatchClause(node) && !node.block.statements.length) return 'Empty catch';
  if (node.kind === ts.SyntaxKind.ImportKeyword || ts.isImportDeclaration(node) || ts.isImportTypeNode(node) ||
    (ts.isCallExpression(node) && node.expression.getText() === 'require')) return 'New import';
  if (node.kind === ts.SyntaxKind.AnyKeyword) return 'Unsafe type';
  return ts.forEachChild(node, unsafe);
}
export function check(file: string, change: Change): string {
  if (change.files.length !== 1 || change.files[0] !== file) return 'Expected only the migration file';
  if (change.before === change.after) return 'No change';
  const diagnostics = ts.transpileModule(change.after, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ESNext } });
  if (diagnostics.diagnostics?.length) return 'Invalid TypeScript';
  try {
    const a = body(change.before), b = body(change.after);
    if ((a.prefix !== b.prefix && a.withRunner !== b.prefix) || a.suffix !== b.suffix) return 'Changed outside down';
    if (/@ts-(?:ignore|nocheck|expect-error)|nosonar|(?:es|ts)lint-disable|sonar-ignore/i.test(b.code)) return 'Suppression';
    return unsafe(b.block) ?? '';
  } catch (error) { return error instanceof Error ? error.message : 'Invalid method'; }
}
