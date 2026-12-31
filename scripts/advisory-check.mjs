/**
 * Advisory check (Phase 0, 0.2): fail on high/critical vulnerabilities in
 * production dependencies only (`npm audit --omit=dev --audit-level=high`).
 * Dev-only advisories are reported by a plain `npm audit` but do not gate CI.
 * Exit code is npm audit's, so CI fails exactly when the threshold is hit.
 */
import { spawnSync } from 'node:child_process';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const run = spawnSync(
  npm,
  ['audit', '--omit=dev', '--audit-level=high'],
  { stdio: 'inherit' },
);

if (run.error) {
  console.error(`advisory-check: could not run npm audit: ${run.error.message}`);
  process.exit(1);
}
process.exit(run.status ?? 1);
