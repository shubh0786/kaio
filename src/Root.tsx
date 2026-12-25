import { lazy, Suspense, useEffect, useState } from 'react';
import { getRoute, navigateTo, type KaioRoute } from './lib/route';
import { ensureSchemaVersion, loadStr } from './lib/storage';
import { STORAGE_KEYS } from './lib/storageKeys';

const LandingPage = lazy(() => import('./components/LandingPage'));
const App = lazy(() => import('./App'));
const CustomerAskView = lazy(() => import('./components/AskKaio').then((m) => ({ default: m.CustomerAskView })));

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

  useEffect(() => {
    // Apply persisted theme before the app shell mounts so the landing is theme-correct.
    document.documentElement.classList.toggle('dark', loadStr(STORAGE_KEYS.theme) !== 'light');
    ensureSchemaVersion();
  }, []);

  useEffect(() => {
    const onPop = () => { setRoute(getRoute().route); setCustomerAsk(window.location.hash.replace(/^#\/?/, '').startsWith('ask-customer')); };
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
    <Suspense fallback={<RouteLoader />}>
      {customerAsk ? <CustomerAskView /> : route === 'app' ? <App /> : <LandingPage onEnterApp={enterApp} />}
    </Suspense>
  );
}
