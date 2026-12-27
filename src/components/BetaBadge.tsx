/**
 * BetaBadge — visible "BETA" pill shown only in beta builds.
 *
 * A build counts as beta when vite.config.ts set VITE_KAIO_BETA=1 (which it
 * does automatically for BASE_PATH=/kaio/beta/), or, as a fallback, when the
 * app is served from a /beta/ base path. In the live build this renders
 * nothing and has zero visual effect. App.tsx uses isBetaBuild() for the
 * M10 shared-data warning banner + destructive-action guard.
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
 * M10 interim: beta is served from the same origin as live, so it shares
 * this device's live localStorage — records, staff/manager PINs and audit.
 * Until keys are namespaced (or beta gets its own origin), beta must warn
 * plainly and destructive actions stay disabled (see App beta guard).
 */
export const BETA_SHARED_DATA_TITLE = 'Beta — shares this device’s live Kaio data';
export const BETA_SHARED_DATA_WARNING =
  'This beta uses the same records, PINs and audit history as the live Kaio app on this device — it is not a separate test copy. Anything you change here changes your live data. Full reset, restore, clear-today and demo are disabled in beta; use the live app for those.';

/**
 * Button labels for the destructive actions disabled in beta (M10).
 * Matched against normalised button text by the App-level guard, since
 * DemoModeCard/GlobalExport are outside this batch's ownership. Exiting
 * demo to restore real data is deliberately NOT blocked — that is the
 * recovery path if a snapshot already exists.
 */
export const BETA_BLOCKED_ACTION_LABELS = [
  'try demo venue',
  'clear today',
  'full reset',
  'delete everything',
  'restore from backup',
  'restore from file',
  'restore and overwrite',
] as const;

export function isBetaBlockedActionLabel(label: string): boolean {
  const normalised = label.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!normalised || normalised.startsWith('exit demo')) return false;
  return BETA_BLOCKED_ACTION_LABELS.some((blocked) => normalised.includes(blocked));
}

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
