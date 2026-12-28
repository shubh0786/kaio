import { lazy, Suspense, useEffect, useState } from 'react';
import { getRoute, navigateTo, type KaioRoute } from './lib/route';
import { ensureSchemaVersion, loadStr } from './lib/storage';
import { STORAGE_KEYS } from './lib/storageKeys';
import { Toasts } from './components/Toasts';
import { BetaBadge } from './components/BetaBadge';
import { SwUpdatePrompt } from './components/SwUpdatePrompt';
import { BetaTransitionStyles } from './components/BetaTransitions';
import { initDesign } from './lib/design';
import { toast } from './lib/toast';
import { setDefaultUndoNotifier, toastNotifier } from './lib/undoDelete';

// Undoable deletes raise their Undo affordance through the shared toast
// viewport. Registered once at module level; re-registering the same
// notifier (e.g. HMR) is harmless.
setDefaultUndoNotifier(toastNotifier(toast.info));

const LandingPage = lazy(() => import('./components/LandingPage'));
const BetaLanding = __KAIO_BETA__ ? lazy(() => import('./components/BetaLanding')) : null;
const App = lazy(() => import('./App'));
const CustomerAskView = lazy(() => import('./components/AskKaio').then((m) => ({ default: m.CustomerAskView })));
const VerifierView = lazy(() => import('./components/VerifierShare').then((m) => ({ default: m.VerifierView })));
// Beta-only design trial: gated on the build-time __KAIO_BETA__ literal so
// the toggle/compare chunks (and their strings) never reach live bundles.
const DesignCompare = __KAIO_BETA__ ? lazy(() => import('./components/DesignCompare')) : null;
const DesignToggle = __KAIO_BETA__
  ? lazy(() => import('./components/DesignToggle').then((m) => ({ default: m.DesignToggle })))
  : null;

function RouteLoader() {
  // Beta: branded skeleton matching the landing hero, so the lazy chunk
  // load reads as Kaio arriving — not a plain washed-out splash.
  if (__KAIO_BETA__) {
    // Theme-aware (stored theme, default light like BetaLanding) and shaped
    // like the real ink nav + hero, so loading never flashes a washed-out
    // light splash in dark mode or jumps when the chunk lands.
    const dark = loadStr(STORAGE_KEYS.theme) === 'dark';
    const bg = dark ? '#0c0f0a' : '#f7f7f2';
    const block = dark ? '#1c2416' : '#e7eed9';
    const block2 = dark ? '#243018' : '#d9f99d';
    return (
      <div className="min-h-screen" style={{ background: bg }} role="status" aria-label="Loading Kaio">
        <div style={{ background: '#101410', borderBottom: '3px solid #a3e635', height: 63, display: 'flex', alignItems: 'center', padding: '0 20px', fontWeight: 900, fontSize: 24, letterSpacing: '-.03em', color: '#f2f5ec' }}>Kaio<span style={{ color: '#a3e635' }}>.</span></div>
        <div style={{ padding: '9vh 5vw 0', maxWidth: 1180, margin: '0 auto' }}>
          <div style={{ height: 30, width: 190, borderRadius: 999, background: dark ? '#1c2a12' : '#101410' }} />
          <div style={{ height: 64, maxWidth: 560, marginTop: 26, borderRadius: 16, background: block }} />
          <div style={{ height: 64, width: '62%', maxWidth: 380, marginTop: 14, borderRadius: 16, background: block2 }} />
          <div style={{ height: 20, width: '84%', maxWidth: 520, marginTop: 28, borderRadius: 8, background: block }} />
          <div style={{ height: 54, width: 220, marginTop: 34, borderRadius: 12, background: '#a3e635' }} />
        </div>
      </div>
    );
  }
  return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg)' }}>
      <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p>
    </div>
  );
}

export default function Root() {
  const [route, setRoute] = useState<KaioRoute>(() => getRoute().route);
  const [customerAsk, setCustomerAsk] = useState(() => window.location.hash.replace(/^#\/?/, '').startsWith('ask-customer'));
  const [verifierView, setVerifierView] = useState(() => window.location.hash.replace(/^#\/?/, '').startsWith('verifier-view'));
  const [compareView, setCompareView] = useState(() => __KAIO_BETA__ && window.location.hash.replace(/^#\/?/, '').startsWith('compare'));

  useEffect(() => {
    // Apply persisted theme before the app shell mounts so the landing is theme-correct.
    document.documentElement.classList.toggle('dark', loadStr(STORAGE_KEYS.theme) === 'dark');
    initDesign(); // beta-only; always 'old' in live builds
    ensureSchemaVersion();
  }, []);

  useEffect(() => {
    const onPop = () => { setRoute(getRoute().route); setCustomerAsk(window.location.hash.replace(/^#\/?/, '').startsWith('ask-customer')); setVerifierView(window.location.hash.replace(/^#\/?/, '').startsWith('verifier-view')); setCompareView(__KAIO_BETA__ && window.location.hash.replace(/^#\/?/, '').startsWith('compare')); };
    window.addEventListener('hashchange', onPop);
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('hashchange', onPop);
      window.removeEventListener('popstate', onPop);
    };
  }, []);

  const enterApp = () => {
    // Landing CTA = explicit Today entry: App must not zero-nav hijack
    // into the guided queue (setup wizard still gates new users).
    try { sessionStorage.setItem('kaio-enter-today', '1'); } catch { /* private mode */ }
    navigateTo('app', 'today');
    setRoute('app');
  };

  const showWebsite = () => {
    // Explicit landing hash so the new beta website is reachable even when
    // the installed PWA / a restored session opens at #/app/today.
    window.location.hash = '#/landing';
    setRoute('landing');
    window.scrollTo(0, 0);
  };

  return (
    <>
      <Suspense fallback={<RouteLoader />}>
        {__KAIO_BETA__ && compareView && DesignCompare ? <DesignCompare /> : verifierView ? <VerifierView /> : customerAsk ? <CustomerAskView /> : route === 'app' ? <App /> : __KAIO_BETA__ && BetaLanding ? <BetaLanding onEnterApp={enterApp} /> : <LandingPage onEnterApp={enterApp} />}
      </Suspense>
      {/* Siblings of the route Suspense so they show over every route and
          full-screen overlay. BetaBadge renders nothing in live builds. */}
      {__KAIO_BETA__ && <BetaTransitionStyles />}
      <Toasts />
      <SwUpdatePrompt />
      {/* Hidden on landing: fixed badge overlapped scrolling content; landing already carries a Beta preview eyebrow. */}
      {route === 'app' && <BetaBadge />}
      {__KAIO_BETA__ && DesignToggle && route === 'app' && !compareView && !verifierView && !customerAsk && (
        <Suspense fallback={null}><DesignToggle /></Suspense>
      )}
      {__KAIO_BETA__ && route === 'app' && !compareView && !verifierView && !customerAsk && (
        <button
          type="button"
          onClick={showWebsite}
          className="no-print"
          style={{
            position: 'fixed', right: 12,
            bottom: 'calc(122px + env(safe-area-inset-bottom, 0px))',
            zIndex: 10002, background: '#a3e635', color: '#111', border: 0,
            borderRadius: 999, padding: '12px 18px', fontWeight: 800,
            fontSize: 14, minHeight: 44, cursor: 'pointer',
            boxShadow: '0 10px 30px rgba(0,0,0,.4)',
          }}
        >
          ✨ New website
        </button>
      )}
    </>
  );
}
