import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { build, type Plugin } from 'esbuild';
import { sourceFile } from './discover.js';

// Resolve only against the caller's explicit list, never via a target's package
// metadata, tsconfig, plugins or application entry point.
type Transform = (source: string, path: string) => string;
function sources(entry: string, approved: Set<string>, shims: ReadonlyMap<string, string>, transform?: Transform): Plugin {
  return {
    name: 'approved-sources',
    setup(builder) {
      builder.onResolve({ filter: /.*/ }, ({ kind, path, importer }) => {
        if (kind === 'entry-point') return { path: entry, namespace: 'source' };
        const shim = shims.get(path);
        if (shim) return { path: shim, namespace: 'source' };
        if (/^\.\.?\//.test(path)) {
          const base = resolve(dirname(importer), path);
          const candidates = [base, `${base}.ts`, base.replace(/\.js$/, '.ts'), resolve(base, 'index.ts')];
          const file = candidates.find(candidate => approved.has(candidate));
          if (file) return { path: file, namespace: 'source' };
        }
        return { errors: [{ text: `Unsupported import: ${path}` }] };
      });
      builder.onLoad({ filter: /.*/, namespace: 'source' }, async ({ path }) => {
        const source = await readFile(path, 'utf8');
        return { contents: path === entry && transform ? transform(source, path) : source, loader: 'ts' };
      });
    },
  };
}

export async function bundleMigration(file: string, dependencies: readonly string[] = [],
  imports: ReadonlyMap<string, string> = new Map(), transform?: Transform): Promise<string> {
  const entry = await sourceFile(file);
  const approved = new Set(await Promise.all(dependencies.map(sourceFile)));
  const shims = new Map<string, string>();
  const paths = new Map<string, string>();
  for (const [name, path] of imports) {
    const canonical = paths.get(path) ?? await sourceFile(path);
    paths.set(path, canonical);
    shims.set(name, canonical);
  }
  const result = await build({
    entryPoints: ['migration'], plugins: [sources(entry, approved, shims, transform)],
    bundle: true, platform: 'neutral', format: 'esm', target: 'node22',
    tsconfigRaw: {}, write: false, logLevel: 'silent',
  });
  const bundle = result.outputFiles[0];
  if (!bundle) throw new Error('Missing migration bundle');
  return bundle.text;
}
