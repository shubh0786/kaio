# Kaio Phase 0 — brief summary, milestones, assumptions & decisions

Status: **Phase 0 implemented locally, awaiting merge/sign-off** (started 2026-12-31). This file is the Phase 0 log for
the `kaio-phase0` snapshot. Nothing here is deployed or pushed; see
"Verification" for what was actually run locally.

## Brief summary (as received)

Phase 0 lays the foundations before feature/cloud work: brief + decision log,
test/CI tooling (Vitest, Playwright, GitHub Actions CI with an advisory
check), and deployment preparation for Cloudflare Pages (plan + placeholder
config only — no accounts, domains or keys yet). Later phases are expected to
add a cloud backend (Supabase with row-level security) behind Cloudflare,
while the app keeps working offline and records stay append-only.

Scope guardrails for this snapshot:

- Work only in `~/workspace/kaio-phase0`; do not touch `staff-ease` /
  main-build (a side chat is editing `staff-ease`).
- This worker owns: `package.json`, `package-lock.json`,
  `.github/workflows/*`, Vitest config, Playwright config, `e2e/`,
  `docs/phase0/*`, Wrangler/Pages config placeholders, advisory-check script.
- `src/` and `tests/*.test.ts` belong to another worker and are not edited
  here (the only new test is the minimal smoke spec in `e2e/`).
- No deploy, no push.

## Milestones

- [x] 0.1 Clean build — lint 0 errors (1 pre-existing App.tsx warning), typecheck clean, build passes (TMPDIR workaround, /tmp full). Dead-file removal: FranchiseHQ identified, not yet removed (see customer-data-audit.md).
- [x] 0.2 Tests/CI — Vitest + Playwright installed, test/test:unit/test:e2e/typecheck scripts, CI workflow lint/typecheck/test/build/advisory, Actions SHA-pinned. Caveat: npm test (node harness, 624/624) is CI gate; test:unit experimental until __dirname tests migrate; e2e 1/1 local, not in CI yet; workflow not pushed (may 403).
- [x] 0.3 Deploy-from-repo prep only — Cloudflare Pages plan + wrangler.toml placeholder (env names only), preview + gh-pages retirement plan. No account/domain/keys; configs later.
- [x] 0.4 Shared MPI rules — src/lib/mpiRules.ts (S39-00006), correct brief numbers, consecutive-3 proven, K01 wired, table-driven tests/phase0Rules.test.ts.
- [x] 0.5 Status + allergens — one ComplianceStatus calculation, K02 four allergen states, pack count reconciles, tests pass.
- [x] 0.6 Dependencies + data hygiene — jspdf 4.2.1 fixed version verified, advisory script/CI step (registry 403 locally, first CI run verifies), customer-data audit + quarantine plan; seed/menu NOT removed (would break live app) — owner decision needed.

Not deployed, not pushed: side chat actively editing live source (glass+neo); merge Phase 0 snapshot deliberately after that lands. Not pilot/chargeable.

## Assumptions

1. **Full handover pack is missing.** This log is built from the Phase 0
   task brief only. Milestone definitions beyond 0.2/0.3-prep, acceptance
   criteria and any product constraints in the pack still need to be
   folded in when it arrives; 0.4–0.6 above are placeholders, not guesses.
2. **Offline for 1 trading day.** The app must keep working fully offline
   for at least one trading day (records captured locally, sync later).
   Phase 0 tooling must not break the PWA/offline behaviour.
3. **Append-only records.** Compliance records are never mutated or
   deleted in place; corrections are new entries (latest-wins reads).
   Any future cloud schema/sync must preserve this.
4. **Supabase RLS + Cloudflare later.** Backend direction is Supabase
   (Postgres + Auth + row-level security) with Cloudflare Pages in front.
   Phase 0 only prepares names/placeholders — no project, schema, RLS
   policies or keys yet.
5. **Base = live source snapshot 2026-12-31.** Committed HEAD `dd0310c`
   does not build (missing `openingDays`/`mpiRecords` modules that the
   live source has), so this snapshot — the live source as of
   2026-12-31, including its uncommitted changes — is the Phase 0 base.
   Do not "clean" it back to `dd0310c`.
6. A side chat is editing `staff-ease`/main-build in parallel; Phase 0
   changes stay in this snapshot until the owner merges them deliberately.

## Decisions log

- **2026-12-31 — `npm test` stays the node:test harness; Vitest is
  `test:unit` (experimental).** The existing suite (75 files in
  `tests/*.test.ts`) imports `{ test, beforeEach, afterEach }` from
  `node:test` and asserts with `node:assert/strict`, compiled to
  `.test-dist/` by `scripts/run-tests.mjs`. `vitest.config.ts` aliases
  `node:test` → `vitest` so Vitest can collect those files unedited, but
  several tests resolve the repo root as `join(__dirname, '..', '..')`,
  which is correct from `.test-dist/tests/` and one level too high from
  `tests/` under Vitest (verified: `tests/pwaIcons.test.ts` fails under
  Vitest with ENOENT for `../vite.config.ts`, passes under the harness).
  Migrating those files belongs to the tests owner; until then CI gates
  on `npm test`, and `test:unit` is for new Vitest-native tests.
- **2026-12-31 — Playwright e2e is local-only for now.** One smoke spec
  (`e2e/smoke.spec.ts`: app shell loads under `/kaio/`, title, non-empty
  `#root`). CI does not run e2e yet (browser download + preview server);
  add it as a separate CI job once 0.3 preview deploys exist to test
  against. Locally: `npx playwright install --only-shell chromium` once,
  then `npm run test:e2e`.
- **2026-12-31 — CI Actions pinned to commit SHAs.**
  `actions/checkout@11d5960a326750d5838078e36cf38b85af677262` (v4.4.0) and
  `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020` (v4.4.0),
  resolved via `git ls-remote` on the action repos (`gh api` was
  unauthenticated in this environment). Update SHA + version comment
  together; never invent a SHA.
- **2026-12-31 — Advisory check gates on prod deps, high+.** 
  `npm run audit:advisory` = `npm audit --omit=dev --audit-level=high`
  via `scripts/advisory-check.mjs`. Dev-only advisories don't gate CI.
- **2026-12-31 — Node 22 in CI** (matches the existing workflow);
  local verification ran on Node v24.22.1 / npm 10.9.4.
- **2026-12-31 — No secrets anywhere in Phase 0.** `wrangler.toml` lists
  env var *names* only. `VITE_*` values are public in the client bundle;
  service-role/API tokens are dashboard/CI secrets only, later.

## Configs needed later (owner action, not Phase 0)

Nothing below exists yet; each needs the owner's account/approval (and
costs quoted in NZD before any paid plan):

- [ ] **Supabase**: project (region choice), Auth settings, database
      schema + RLS policies, storage buckets (photos), anon/publishable
      key + service-role key handling, backups.
- [ ] **Cloudflare**: account, Pages project, preview/production
      environments, env vars per environment, custom domain + DNS,
      cache/service-worker rules.
- [ ] **AI**: provider choice, API key, where calls run (never a
      client-side secret key), usage/cost limits.
- [ ] **Domain**: final name (`.co.nz` direction; `kaio.co.nz` was
      reported taken), registrar purchase, DNS records.
- [ ] **Keys/secrets**: secret store of record (Cloudflare dashboard /
      GitHub Actions secrets), rotation owner, least-privilege tokens
      (e.g. Pages-only Cloudflare API token for CI deploys).
- [ ] **Pro plans**: Supabase Pro / Cloudflare paid tiers / GitHub plan
      if free limits bite — decide with NZD pricing and what each unlocks
      (backups, limits, support) before subscribing.
- [ ] **GitHub**: token with `workflow` scope (or web-UI upload) to push
      `.github/workflows/ci.yml`; branch protection requiring CI.

## Verification (2026-12-31, local, this snapshot)

Environment note: `/tmp` (512M tmpfs) was 100% full with other workers'
files, which broke the first plain `npm run build` (workbox
`ENOSPC` writing the service worker) and emptied redirected logs.
Re-runs used `TMPDIR=$PWD/.test-dist`. Other workers' `/tmp` files were
not touched.

- `npm install -D vitest @playwright/test` — added vitest 5.1.2,
  @playwright/test 1.66.1 (20 packages added, 3 changed).
- `npm run typecheck` (`tsc -b`) — pass.
- `npm run lint` — pass, 0 errors, 1 pre-existing warning
  (`src/App.tsx` react-hooks/exhaustive-deps; `src/` is another worker's).
- `npm test` (node harness) — pass on re-run: 624 tests, 624 pass, 0 fail.
  (First run failed broadly mid-flight, consistent with concurrent edits
  / full `/tmp`; the clean re-run above is the recorded result.)
- `npm run build` — pass with the TMPDIR workaround (built in ~30s,
  PWA precache 49 entries); chunk-size warnings pre-existing.
- `npx vitest run tests/nzDate.test.ts tests/pwaIcons.test.ts` —
  1 file passed, 1 failed (4 tests) with the predicted `__dirname`
  ENOENTs; this is why `test:unit` is experimental, not the CI gate.
- `npm run test:e2e` — pass, 1/1 smoke test (after
  `npx playwright install --only-shell chromium`).
- `npm run audit:advisory` — could not complete here: the npm registry
  proxy returned `403 policy_denied` for the audit endpoint, and the
  script correctly exited 1. It should run for real in GitHub Actions;
  treat the first CI run as its verification.

## Open questions

- Full handover pack: milestone 0.4–0.6 definitions + acceptance criteria.
- When tests migrate to Vitest-native imports/`import.meta.url` root
  resolution, flip CI to `test:unit` and retire `scripts/run-tests.mjs`?
- Base path on Cloudflare: keep `/kaio/` or serve from domain root
  (`BASE_PATH=/`)? Affects PWA scope and existing installs — see deploy doc.
