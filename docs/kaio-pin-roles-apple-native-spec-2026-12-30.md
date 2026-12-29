# Kaio spec — PIN roles, Apple-native, Majestic seed (30 Dec 2026)

Direction locked by Shubh 29–30 Dec: native iPhone style whole app (solid
grouped background #f2f2f7 / black dark, white/#1c1c1e inset grouped lists,
coloured icon tiles, chevrons, large titles, search, bottom tab bar phone /
sidebar tablet-desktop, Apple system colours, little glass on chrome only).
No glassmorphism/aurora/gradient backgrounds. Temperature: one manual entry
only (gauge rejected; alarm-wheel sheet shipped v17–19).

## PIN-first roles
- App starts at PIN pad when any PIN exists. PIN identifies person + role.
- Staff PIN → staff experience only: Due Now one-thing screen, guided
  checks/temps/delivery, event cards, own name, Lock. NO manager tab,
  reference, analytics, history, venue/team/billing settings, "ask manager".
- Manager PIN → manager experience: rings dashboard, missed checks,
  alerts, records/verifier, team/PINs, task setup, venue/settings.
- Permission rule: only a manager can complete due/missed (overdue)
  checks. Staff see overdue items Locked, cannot tick; on-time checks
  unaffected. Select-all excludes locked items.
- Session: sessionStorage only, auto-lock on inactivity (PIN session
  setting, default 30 min), 4-hour absolute cap, Lock returns to PIN pad.
- PINs: PBKDF2-HMAC-SHA256 600k, weak-PIN denylist, login-pad throttling
  (5 fails → 30s, doubling to 5 min). Shared-device deterrent/attribution,
  not server auth — stated in Settings.
- Audit: PIN login/lock, seed import appended to hash-chained audit trail.

## Majestic seed
Source: venue's own Chomp HQ + Kitchen App, read-only extraction 30 Dec
(workspace/kaio-seed-majestic). Import in Settings → Majestic seed data:
venue name, team (Shivam Singh Manager; Connor Robottom, Melissa staff),
12 suppliers, 5 fridges + 3 freezers. Additive/idempotent, never
overwrites records. PINs not seeded — manager assigns in Settings.
Checks: Chomp 103 active, 102 accounted in category views (1 unaccounted,
not invented); guided groups already cover opening/closing/cleaning/temps.

## Contents split (Chomp Kitchen App vs HQ model, Kaio improvement)
Staff = due task cards + events (diary/pest/maintenance/calibration/
complaint/sickness/recall) + delivery + read-only documents + offline.
Manager = dashboard analytics, activity, alerts/missed, team, task
manager, verifier, venue setup, integrations/billing. Kaio: one app,
PIN decides; every entry signed by name.
