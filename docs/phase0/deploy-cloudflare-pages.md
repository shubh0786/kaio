# Cloudflare Pages deployment — Phase 0 (0.3) prep plan

Status: **prep only**. No Cloudflare account, Pages project, domain or keys
have been created, and nothing has been deployed. `wrangler.toml` in the
repo root is a placeholder with env var *names* only.

## Current state (what we would be replacing)

- The app deploys to **GitHub Pages** under the `/kaio/` base path
  (`vite.config.ts`: `BASE_PATH` env, default `/kaio/`; beta builds use
  `/kaio/beta/` and/or `VITE_KAIO_BETA=1`).
- It is a PWA: `vite-plugin-pwa` generates a versioned service worker,
  plus a self-unregistering kill-switch at `dist/sw.js` for browsers stuck
  on the old shell. Service-worker scope is tied to the base path —
  changing the path changes the scope and strands existing installs
  unless handled deliberately (see "Base path decision").
- Production deploys are manual today; CI (`.github/workflows/ci.yml`)
  never deploys.

## Decisions needed before any setup (owner)

1. **Domain**: final name/registrar (`.co.nz` direction; `kaio.co.nz`
   reported taken — pick and purchase later, NZD pricing first).
2. **Base path**: serve from domain root (`BASE_PATH=/`) or keep `/kaio/`?
   Root is cleaner for a custom domain but changes PWA scope/manifest
   `start_url`; existing GitHub Pages installs keep working on the old
   origin regardless (different origin = fresh localStorage — records do
   not migrate automatically; backup/restore is the bridge, and Majestic
   must be told before any switch).
3. **Beta**: keep a beta environment? Options: Pages *Preview*
   deployments per branch/PR, plus a named `beta` branch deployment
   with `VITE_KAIO_BETA=1`. The `/kaio/beta/` subfolder model does not
   map 1:1 to Pages — decide before retiring it.
4. **Plans/costs**: Cloudflare free vs paid, Supabase free vs Pro —
   NZD figures and what each unlocks, owner-approved before subscribing.

## Preview deploy plan (once the owner creates the account/project)

1. Owner creates Cloudflare account + Pages project (Git integration or
   direct upload — prefer Git integration so previews are automatic;
   note the workflow-push 403 caveat does not apply to Pages' own
   GitHub app).
2. Build settings: build command `npm run build`, output directory
   `dist`, Node version pinned (22, matching CI) via `NODE_VERSION`
   env var or `.nvmrc` if added later.
3. Set env vars **per environment** (Production vs Preview) in the
   dashboard — names only in `wrangler.toml`, values never in git:
   - `BASE_PATH` — per the base-path decision above.
   - `VITE_KAIO_BETA` — `1` for beta/preview, unset for production.
   - Later, when Supabase exists: `VITE_SUPABASE_URL`,
     `VITE_SUPABASE_ANON_KEY` (public, RLS-gated). Preview should point
     at a non-production Supabase project/branch, never prod data.
   - CI-only secrets if deploys move into Actions later:
     `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` (least-privilege,
     Pages-only). `SUPABASE_SERVICE_ROLE_KEY` never goes in Pages client
     env or any `VITE_*` var.
4. SPA fallback: this is a single-page app with client-side state (no
   URL routing today). If routes are added, add a `_redirects` file
   (`/* /index.html 200`) — careful: it must not swallow `/sw.js`,
   the manifest, or asset 404s that the service worker relies on.
5. Headers/caching: `index.html` and the service worker must be
   `Cache-Control: no-cache` (or very short) so updates land; hashed
   assets can be immutable. Add via a `_headers` file when configuring —
   verify against the kill-switch behaviour in `vite.config.ts` first.
6. Preview verification checklist (per preview URL): app loads, PIN
   login works, install prompt/manifest OK, offline reload works after
   first visit, a temperature entry saves and survives reload,
   backup export/import round-trips, no console errors.
7. Only after previews pass: attach the custom domain (DNS in
   Cloudflare), re-run the checklist on the real origin, and tell
   Majestic before anyone switches devices over (localStorage does not
   follow origins).

## GitHub Pages retirement plan (after Cloudflare production is proven)

1. Run both in parallel for an agreed soak period; GitHub Pages stays
   the known-good fallback. No data lives server-side today, so there
   is no data migration — only device localStorage + PWA installs.
2. Point any shared links/bookmarks/docs at the new domain; keep the
   beta story explicit (preview URL vs `/kaio/beta/`).
3. Freeze GitHub Pages deploys (stop pushing built output / disable the
   Pages workflow), but leave the site up during the soak so stuck
   service workers can still fetch the kill-switch and old installs
   keep opening.
4. After the soak and owner sign-off: disable GitHub Pages in repo
   settings, remove deploy scripts that only served gh-pages, and note
   the date + final gh-pages commit in `docs/phase0/README.md`.
5. Rollback at any point before step 4 = keep using the GitHub Pages
   URL; nothing in Phase 0 changes it.

## Explicitly not done in Phase 0

- No Cloudflare/Supabase/AI accounts, projects, domains, DNS or keys.
- No deploy of any kind, no push (workflow push may 403 without the
  `workflow` token scope).
- No changes to `src/`, `tests/*.test.ts`, or the live GitHub Pages site.
