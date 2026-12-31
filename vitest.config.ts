import { defineConfig } from 'vitest/config';

// Phase 0 (0.2): Vitest is installed alongside the existing node:test harness.
//
// The existing suite in tests/*.test.ts imports { test, beforeEach, afterEach }
// from 'node:test' and asserts with 'node:assert/strict'. The alias below maps
// 'node:test' to Vitest's compatible exports so those files can be collected
// by Vitest without editing them. Known incompatibility: a few tests resolve
// the repo root as join(__dirname, '..', '..'), which is correct for the
// compiled output in .test-dist/tests/ (node harness) but points one level
// too high when Vitest runs the TypeScript sources in tests/ directly.
// Until those files are migrated, `npm test` (node harness) stays the
// authoritative suite and `npm run test:unit` (Vitest) is experimental.
// See docs/phase0/README.md.
export default defineConfig({
  resolve: {
    alias: [{ find: /^node:test$/, replacement: 'vitest' }],
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'e2e/**', '.test-dist/**'],
  },
});
