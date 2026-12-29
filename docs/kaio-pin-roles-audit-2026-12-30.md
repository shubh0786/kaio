# Kaio audit — PIN roles / Apple-native / seed (30 Dec 2026)

## Before
- Staff mode was a manager-toggled view; exiting asked manager PIN, and
  staff screens referenced the manager ("Manager? Exit staff mode",
  "Ask a manager to download a backup").
- PIN sign-off existed (PBKDF2, session, throttle, orphan revoke) but did
  not identify role or gate the app start.
- Overdue checklist items were tickable by anyone in guided flow.
- Majestic data lived only in extraction JSON, not importable.
- Apple-native layer existed in design.css (grouped bg, glass chrome)
  but PIN entry had no native pad.

## Built
- lib/roles.ts: role resolution (isManager/position), PIN-only login
  across staff PINs + standalone manager PIN, login throttling,
  sessionStorage role session, inactivity auto-lock + 4h cap,
  canCompleteCheck permission rule. Unit-tested.
- PinLogin: native iPhone pad (grouped bg light/dark, SF-style type,
  76px round keys, dots, shake on error, keyboard support, reduced
  motion respected). No role picker, no manager reference.
- App gate: PIN pad first when PINs exist; staff → staff-home with Lock
  only; manager → Today with role chip + Lock. Login/lock audit-trailed.
- Guided checklist: overdue items Locked for staff (aria-disabled,
  excluded from Select all, sheet Yes disabled); manager unaffected.
- Majestic seed import (Settings, manager side): additive/idempotent,
  audit-trailed, counts honest (102/103).
- PinSettings relabelled PIN login & roles with per-person role shown.

## Remaining risks / gaps (honest)
- Local-only: clearing site data removes PINs/records; no cloud/accounts
  yet (Phase 1). PIN is attribution, not server security.
- Missed-check completion reason + late flag in verifier pack: overdue
  lock shipped; manager reason capture on backfill still to build.
- Staff documents read-only view and event cards exist via staff home;
  full Chomp-parity contents audit still open.
- 1 of 103 Majestic tasks unaccounted in extraction; verify at import.
- Screenshots seeded demo data; Shubh device confirmation pending.
