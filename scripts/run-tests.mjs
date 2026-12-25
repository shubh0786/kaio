/**
 * Test runner: compile tests/ (+ the src/lib modules they import) with the
 * project's own TypeScript, then run them with Node's built-in test runner.
 * No extra test-framework dependency — node:test + node:assert only.
 */
import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, '.test-dist');

rmSync(outDir, { recursive: true, force: true });

const tsc = spawnSync(
  process.execPath,
  [join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.test.json'],
  { cwd: root, stdio: 'inherit' },
);
if (tsc.status !== 0) process.exit(tsc.status ?? 1);

// The app package is "type": "module"; compiled tests are CommonJS.
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'package.json'), '{"type":"commonjs"}\n');

const run = spawnSync(process.execPath, ['--test', join(outDir, 'tests', '*.test.js')], {
  cwd: root,
  stdio: 'inherit',
});
process.exit(run.status ?? 1);
