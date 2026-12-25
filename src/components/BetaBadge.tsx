/**
 * BetaBadge — visible "BETA" pill shown only in beta builds.
 *
 * A build counts as beta when vite.config.ts set VITE_KAIO_BETA=1 (which it
 * does automatically for BASE_PATH=/kaio/beta/), or, as a fallback, when the
 * app is served from a /beta/ base path. In the live build this renders
 * nothing and has zero visual effect.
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
function isBetaBuild(): boolean {
  return import.meta.env.VITE_KAIO_BETA === '1' || import.meta.env.BASE_URL.includes('/beta/');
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
