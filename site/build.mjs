// node site/build.mjs writes the finished page to dist-site/.
import { cp, mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';

const out = 'dist-site';
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({ entryPoints: ['site/main.ts'], bundle: true, splitting: true, format: 'esm', target: 'es2022', minify: true, outdir: out });
for (const file of ['index.html', 'style.css', 'assets']) await cp(`site/${file}`, `${out}/${file}`, { recursive: true });
