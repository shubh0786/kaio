# Kaio Phase 1 — backend for one store (config later)

Status: code prepared 2026-12-31 on top of v34 glass build.
No Supabase/Cloudflare account, project, domain or key exists yet.
With no config the app behaves exactly as today (offline, local).

## Prepared

- [x] Schema + RLS migration: `supabase/migrations/0001_phase1_core.sql`
      (organisation, store, person, membership, device, record,
      corrective_action, attachment, audit_event, access_grant,
      brand_theme; append-only record, no update/delete policy,
      sickness restricted, verifier grant with expiry)
- [x] Offline outbox: `src/lib/cloud/outbox.ts`
      (IndexedDB store, device UUID, idempotent enqueue/flush,
      failures stay queued with attempt count)
- [x] Sync client: `src/lib/cloud/syncClient.ts`
      (disabled without env config; PostgREST push with
      ignore-duplicates; pull by synced_at cursor)
- [x] Tests: `tests/phase1Outbox.test.ts`

## Still needs owner config/decisions before pilot

- [ ] D2 Supabase Sydney + Cloudflare Pages confirmed; create project
- [ ] D3 offline duration (assumed one full trading day)
- [ ] D4 Supabase Pro before first live store (quote NZD first)
- [ ] D6 verifier/MPI confirms amendment-with-reason acceptable
- [ ] Apply migration, pgTAP RLS tests (cross-store, staff limits,
      revoked device, verifier expiry)
- [ ] Wire sign-in/device enrolment/PIN sync + unsynced-count UI
- [ ] Import existing Kaio JSON backup (validated, all-or-nothing)
- [ ] Pilot: one synthetic store, two devices, one week, export check

Env names only (values later, never commit secrets):
`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (public, RLS-gated).
Service-role key stays server-side only.
