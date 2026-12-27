import { lazy, Suspense, useEffect, useState } from 'react';
import { getRoute, navigateTo, type KaioRoute } from './lib/route';
import { ensureSchemaVersion, loadStr } from './lib/storage';
import { STORAGE_KEYS } from './lib/storageKeys';
import { Toasts } from './components/Toasts';
import { BetaBadge } from './components/BetaBadge';
import { BetaTransitionStyles } from './components/BetaTransitions';
import { initDesign } from './lib/design';
import { toast } from './lib/toast';
import { setDefaultUndoNotifier, toastNotifier } from './lib/undoDelete';

// Undoable deletes raise their Undo affordance through the shared toast
// viewport. Registered once at module level; re-registering the same
// notifier (e.g. HMR) is harmless.
setDefaultUndoNotifier(toastNotifier(toast.info));

const LandingPage = lazy(() => import('./components/LandingPage'));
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
    document.documentElement.classList.toggle('dark', loadStr(STORAGE_KEYS.theme) !== 'light');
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
    navigateTo('app', 'today');
    setRoute('app');
  };

  return (
    <>
      <Suspense fallback={<RouteLoader />}>
        {__KAIO_BETA__ && compareView && DesignCompare ? <DesignCompare /> : verifierView ? <VerifierView /> : customerAsk ? <CustomerAskView /> : route === 'app' ? <App /> : <LandingPage onEnterApp={enterApp} />}
      </Suspense>
      {/* Siblings of the route Suspense so they show over every route and
          full-screen overlay. BetaBadge renders nothing in live builds. */}
      {__KAIO_BETA__ && <BetaTransitionStyles />}
      <Toasts />
      <BetaBadge />
      {__KAIO_BETA__ && DesignToggle && (
        <Suspense fallback={null}><DesignToggle /></Suspense>
      )}
    </>
  );
}
