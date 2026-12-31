# Phase 0 customer-data audit (milestone 0.6)

Date: 2026-12-31. Scope searched: `src/`, `tests/`, `public/` in the
`kaio-phase0` snapshot. Terms: Majestic, Whangaparaoa / Whangaparāoa,
Shivam, Connor, Melissa, and supplier names (Bidfood, Anchor, DKSH,
Molly Woppy, Pandora/Pandoro, Fonterra, Coca Cola, Coffee and Tea
Lovers, Service Foods, Sweet Moments, Van H / Van Hattem, Vivace,
Gilmours), plus seed/menu files and real-order fixtures. This audit
only inventories; **nothing was deleted**. Personal identifiers found
(a work email, real order references) are described, not reproduced.

## Verdict

Real Majestic Whangaparāoa data is baked into the shipped app, not
just tests: a venue seed (team, suppliers, certificate expiries), a
62-item priced menu, and the guided-check template itself. Deleting
the seed/menu files alone would break the build (live importers
below); deleting them together with their UI would keep an already
set-up device running (its data lives in localStorage) but remove
the fresh-device / reset recovery path Majestic currently relies on.
Quarantine, don't delete (plan at the end).

## 1. Real customer data in `src/` (live-reachable)

| File | What it contains | Live importer / reachability | Would removal break the live app? |
|---|---|---|---|
| `src/lib/majesticSeed.ts` | Venue name; 3 named team members with roles (manager incl. a work email; two employees); 12 named suppliers with extracted certificate expiry dates; fridge/freezer names; Chomp task counts (102/103); `majestic-*` record ids and the `kaio-majestic-seed-v1` flag. Header says extracted from the venue's Chomp HQ 30 Dec 2026. PINs are not seeded. | `SettingsHome.tsx` ("Import / Re-check Majestic seed" button + copy) | File alone: **yes, build breaks**. With UI + tests removed: existing device unaffected (localStorage), but fresh/reset device loses one-tap venue/team/supplier/certificate setup and the expiry alerts it feeds. |
| `src/lib/majesticMenu.ts` | 62 menu items with NZD prices from the cafe's published menu, inferred ingredients, machine-drafted allergen/nutrition (all unapproved until owner review), `majestic-*` item ids. | `MenuSetup.tsx` ("Load Majestic menu" button, confirm + status copy) | File alone: **yes, build breaks**. With UI + tests removed: an already-loaded menu persists in localStorage; fresh device loses the load option. Lower sensitivity (published menu) but still customer-specific, and allergen drafts are safety-relevant. |
| `src/lib/chompTemplate.ts` | `MAJESTIC_UNITS` (8 named fridges/freezers, `majestic-*` ids, walk order, temp ranges) and `MAJESTIC_GROUPS` (7 checklist groups, 47 tick items + temp items) derived from the venue's Chomp configuration. | `GuidedFlow.tsx`, `StaffHome.tsx`, `src/lib/guidedQueue.ts`, `src/lib/demoMode.ts` (`majesticUnits()` seeds the demo venue) | **Yes — core live path.** Guided checks and the demo seed consume it directly. This needs a rename/generalisation refactor, not removal; unit ids are referenced by stored temp records, so ids must be kept as opaque legacy ids or migrated with an explicit old→new mapping. |
| `src/components/SettingsHome.tsx` | Seed section (above) plus a fallback venue label "Majestic Whangaparāoa" shown when no venue is set, and an "e.g. Majestic Cafe" placeholder. | Settings screen | Copy-only changes don't break logic, but the fallback label would show the wrong venue to any other customer — must go before a generic build/demo. |
| `src/components/MenuSetup.tsx` | "Load Majestic menu" UI and copy (above). | Menu setup screen | Tied to `majesticMenu.ts`; see above. |
| `src/components/SetupWizard.tsx` | "e.g. Majestic Cafe" business-name placeholder. | Setup wizard | No. Text-only. |
| `src/components/DesignCompare.tsx` | "MAJESTIC — WHANGAPARAOA" eyebrow. | Beta-only: lazy-loaded in `Root.tsx` behind `__KAIO_BETA__` | No. Text-only, beta surface. |
| `src/components/FranchiseHQ.tsx` | Hard-coded Majestic sites (Whangaparāoa plus Orewa/Albany/Takapuna/Silverdale) with invented-looking scores, verifier first names and alerts. | **No importer found** in `src/` or `tests/` (only its own definition) — dead code, not bundled | No. Safest first removal/replacement candidate; still confirm no dynamic import is added later. |
| `src/lib/demoMode.ts`, `src/lib/guidedQueue.ts` | Comments naming the Majestic template; demo venue seeds `majesticUnits()` (venue unit names/ids) alongside synthetic demo staff. | Demo mode / guided queue | Changing demo unit ids affects demo data and tests; rename with the template refactor. |
| `src/components/BetaLanding.tsx` + `src/assets/beta-shots/*.jpg` (15 screenshots) | Bidfood named as a feature example; screenshots of the app. | Beta landing via `Root.tsx` | Text is fine to keep as a named integration (below). **Screenshots were not text-searchable in this audit** — they need a visual/OCR check for venue/staff names before any external use. |

## 2. Supplier names: integration vs customer data

- **Bidfood is a product integration, not private customer data:**
  `src/lib/bidfoodImport.ts`, the import UI in
  `SuppliersDeliveries.tsx`, marketing copy in `BetaLanding.tsx`,
  and placeholders in `DailyRecords.tsx` / `AllergenRegister.tsx`
  ("e.g. Bidfood, Gilmours" / "e.g. Bidfood, Pandoro, Van Hattem").
  Keep the named integration; placeholders could be genericised.
- The venue's **actual supplier list and certificate expiry dates**
  appear only in `majesticSeed.ts` (Anchor, Bidfood Auckland, Coca
  Cola, Coffee and Tea Lovers, DKSH, Molly Woppy, Pandora, Reso,
  Service Foods, Sweet Moments, Van H, Vivace) and in
  `tests/mpiRecords.test.ts` assertions. Note the seed spells one
  supplier "Pandora" while the allergen placeholder says "Pandoro"
  — flagged, not fixed here (outside this milestone's ownership).
- Fonterra appears only as a synthetic stock fixture in
  `tests/managerOps.test.ts`. No other supplier hits in `src/`.

## 3. Real data in `tests/` (no live-app impact, tests break until updated)

Highest priority — real operational data, replace with synthetic
fixtures first (same shapes/counts so assertions keep meaning):

- `tests/groupedDelivery.test.ts` — a real Bidfood OrderLines CSV
  export (labelled real, 29 Dec 2026): real order references, dates,
  product codes/lines (32 items), recorder first name. Also reuses a
  real order reference as a fixture id.
- `tests/bidfoodImport.test.ts` — "real MyBidfood" rows with
  real-looking order references, dates and product lines.
- `tests/deliveryRecords.test.ts` — order reference matching the
  above, recorder first name.
- `tests/rolesSeed.test.ts`, `tests/mpiRecords.test.ts` — import the
  real seed; assert team/supplier/certificate data; mpiRecords also
  uses real staff first names as signature/sickness fixtures.
- `tests/majesticMenu.test.ts` — asserts real menu items and prices.
- `tests/chompTemplate.test.ts` — asserts Majestic units/groups and
  the demo seed built from them.
- `tests/auditTrail.test.ts` — real staff first name as a search
  fixture.

Name-only fixtures (venue/staff names as arbitrary strings; replace
mechanically with synthetic names, updating exact-string assertions
in the same change): `tests/backupRestore.test.ts`,
`tests/backupSecurity.test.ts`, `tests/demoMode.test.ts`,
`tests/mediumsBetaQr.test.ts`, `tests/mediumsEvidence.test.ts`,
`tests/mediumsIdentity.test.ts`, `tests/menuFixture.ts` (comment),
`tests/menuSecurity.test.ts`, `tests/payloadSign.test.ts`,
`tests/storage.test.ts`, `tests/tempHistoryRestoreStorage.test.ts`
(also a `majestic-fridge-1` unit id), `tests/verifierShare.test.ts`
and `tests/verifierShareSecurity.test.ts` (full venue name).

The owner's first name (Shubh) appears in 30 files: src comments
attributing design decisions, and as the default recorder fixture
across tests. Not customer-staff data, but synthetic recorder names
should be used going forward.

## 4. `public/` and false positives

- `public/` text files (HTML/TXT/XML/JSON): **no hits** for any
  search term. Public images/SVG logos are not text-searchable;
  substring hits inside base64 image data (e.g. in
  `public/kaio-logo.svg`, `src/lib/kaioLogo.ts`) are false positives.
- "Anchor" hits outside the seed are hash/DOM anchors; "Reso" hits
  are substrings (resource/resolution). "Chomp" references are the
  competitor product the template mirrors — not customer data
  (competitor naming in UI/copy is a separate question, out of
  scope here).

## 5. jspdf advisory check (GHSA-wfv2-pwc8-crg5, GHSA-7x6v-j9x4-qf24)

**Not affected — the installed version is the fixed version.**

- `package.json`: `"jspdf": "^4.2.1"`.
- `package-lock.json`: `node_modules/jspdf` resolved to exactly
  **4.2.1** (registry tarball + integrity hash recorded).
- Installed `node_modules/jspdf/package.json`: version **4.2.1**.
- Both advisories list affected as `< 4.2.1` (i.e. 4.2.0 and
  earlier, matching the brief) and fixed in **4.2.1**:
  GHSA-wfv2-pwc8-crg5 (HTML injection in new-window paths) and
  GHSA-7x6v-j9x4-qf24 (PDF object injection via FreeText color).
  Source: https://whattopatch.com/package/npm/jspdf (advisory table
  checked 2026-12-31).
- Caveat: `^4.2.1` permits future 4.x on a fresh resolve; the lock
  file is what pins 4.2.1 today. No version change made here
  (package.json is another worker's file this milestone).

## 6. Quarantine recommendation

1. **Freeze now:** no new real names, orders, menus or supplier data
   in code or tests. Synthetic fixtures only (e.g. "Example Cafe",
   "Alex Example", "Supplier A", order `ORD-TEST-1`). Add a CI grep
   gate for the terms above with a shrinking allowlist of the files
   in this audit (CI is another worker's file).
2. **Tests first (zero live risk):** replace the real Bidfood CSV /
   order fixtures with synthetic equivalents preserving grouping
   counts and formats, then the name-only fixtures.
3. **Extract the venue pack:** move `majesticSeed.ts` +
   `majesticMenu.ts` and their Settings/MenuSetup entry points into
   a customer-specific seed bundle (private module or an importable
   seed file, like a backup restore) excluded from the generic
   build; generic build gets "Import venue seed file" instead.
   Keep storage keys and `majestic-*` record ids stable so existing
   devices and backups keep working. Do not delete the seed/menu
   until that path exists and a fresh-device restore is verified.
4. **Generalise the template:** rename `MAJESTIC_GROUPS/UNITS` to a
   default cafe template with generic labels; keep existing unit
   ids as opaque legacy ids (or ship an explicit id migration) so
   stored temp/guided records still resolve. Update demo seed and
   `chompTemplate` tests in the same change.
5. **Before any external demo/generic build:** remove or replace
   `FranchiseHQ.tsx` mock data, the DesignCompare eyebrow, the
   Settings fallback venue label and Majestic placeholders; visually
   check `src/assets/beta-shots/*.jpg` for venue/staff names.
6. **History note:** quarantine from HEAD does not erase git history
   or already-deployed bundles. If the repo is ever shared beyond
   the owner, that needs a separate history/secret review.
