/**
 * BetaBadge — visible "BETA" pill shown only in beta builds.
 *
 * A build counts as beta when vite.config.ts set VITE_KAIO_BETA=1 (which it
 * does automatically for BASE_PATH=/kaio/beta/), or, as a fallback, when the
 * app is served from a /beta/ base path. In the live build this renders
 * nothing and has zero visual effect. App.tsx uses isBetaBuild() for the
 * beta isolated-data banner.
 *
 * Mount once near the app root, e.g. in src/Root.tsx:
 *
 *   import { BetaBadge } from './components/BetaBadge';
 *   ...
 *   return (
 *     <>
 *       <BetaBadge />
 *       <Suspense fallback={<RouteLoader />}>...</Suspense>
 *     </>
 *   );
 */
/* eslint-disable react-refresh/only-export-components -- beta gate helpers live with badge */
export function isBetaBuild(): boolean {
  return import.meta.env.VITE_KAIO_BETA === '1' || import.meta.env.BASE_URL.includes('/beta/');
}

/**
 * Beta storage is isolated from live (Phase 0): every beta key lives
 * under a `beta:` physical prefix on the shared origin (see
 * lib/storageNamespace.ts), so beta records, PINs, audit history,
 * signing key and theme are a separate test copy. Reset, restore,
 * clear-today and demo therefore run normally in beta — they can only
 * touch beta data. The banner stays so nobody mistakes beta records
 * for the café's real ones.
 */
export const BETA_ISOLATED_DATA_TITLE = 'Beta — separate test data, not your live records';
export const BETA_ISOLATED_DATA_WARNING =
  'This beta keeps its own records, PINs and audit history on this device, separate from the live Kaio app — anything you change here does not change your live data, and live records do not appear here.';

export function BetaBadge() {
  if (!isBetaBuild()) return null;
  return (
    <div
      role="note"
      aria-label="Beta build — not the live Kaio app"
      title="Beta build — not the live Kaio app"
      style={{
        position: 'fixed',
        left: 12,
        // Sit above the bottom navigation / safe area on phones.
        bottom: 'calc(env(safe-area-inset-bottom, 0px) + 88px)',
        zIndex: 9999,
        pointerEvents: 'none',
        background: '#f59e0b',
        color: '#1c1917',
        fontSize: 11,
        fontWeight: 800,
        letterSpacing: '0.12em',
        lineHeight: 1,
        padding: '5px 9px',
        borderRadius: 999,
        boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
      }}
    >
      BETA
    </div>
  );
}

export default BetaBadge;
