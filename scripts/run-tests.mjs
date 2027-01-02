import { build } from 'esbuild';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const testsDir = resolve(root, 'tests');
const entryPoints = readdirSync(testsDir)
  .filter((name) => name.endsWith('.test.ts'))
  .sort()
  .map((name) => join(testsDir, name));

if (entryPoints.length === 0) {
  console.error('No test files found in tests/');
  process.exit(1);
}

const outDir = mkdtempSync(join(tmpdir(), 'fifo-tests-'));
try {
  await build({
    entryPoints,
    outdir: outDir,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    outExtension: { '.js': '.mjs' },
    external: ['node:*'],
    sourcemap: 'inline',
  });

  const builtFiles = readdirSync(outDir)
    .filter((name) => name.endsWith('.mjs'))
    .sort()
    .map((name) => join(outDir, name));

  const res = spawnSync(process.execPath, ['--test', ...builtFiles], {
    stdio: 'inherit',
    cwd: root,
  });
  process.exit(res.status ?? 1);
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
