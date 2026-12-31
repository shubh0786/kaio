import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/motion.css'
import './components/landing.css'
// Flat paper/lime design (Shubh, 28 Dec 2026: MAIN, not beta-gated).
// Static import after index/landing so the new tokens win from first
// paint; rules are scoped to html[data-design="new"], which initDesign()
// sets by default in every build (?design=old opts out for testing).
import './components/design.css'
import './styles/ocean.css'
import Root from './Root'
import { ErrorBoundary } from './components/ErrorBoundary'
import { registerSW } from 'virtual:pwa-register'
import { installBetaStorageShim } from './lib/storageNamespace'
import { initDesign } from './lib/design'
import { SW_RELOAD_EVENT, SW_UPDATE_EVENT } from './components/SwUpdatePrompt'

// Beta storage isolation: install the beta-only Storage shim before
// anything renders (storage.ts also installs it on import; this keeps
// the guarantee if entry imports are ever rearranged). No-op live.
installBetaStorageShim();
initDesign(); // before first paint: flat lime is main default

// Service worker registration (injectRegister is off in vite.config.ts).
// Live: prompt-to-reload — a waiting update fires kaio-sw-update and
// SwUpdatePrompt lets the user reload between checks; the shell never
// swaps mid-shift. Beta: autoUpdate, reloading only on website routes
// so a stale precached shell cannot hide a fresh deploy (Shubh could not
// see the new beta landing, 2026-12-27) without yanking staff mid-check.
const updateSW = registerSW({
  onNeedRefresh() {
    window.dispatchEvent(new CustomEvent(SW_UPDATE_EVENT));
    void updateSW(true);
  },
  onNeedReload() {
    if (__KAIO_BETA__ && window.location.hash.replace(/^#\/?/, '').startsWith('app')) return;
    window.location.reload();
  },
});
window.addEventListener(SW_RELOAD_EVENT, () => {
  void updateSW(true);
});
if ('serviceWorker' in navigator) {
  // When a new shell takes control (skipWaiting + clientsClaim), reload
  // once so the page never keeps running the previous design's JS.
  let reloadingForNewShell = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloadingForNewShell) return;
    reloadingForNewShell = true;
    window.location.reload();
  });
  const checkForUpdate = () => {
    void navigator.serviceWorker.getRegistration().then((reg) => reg?.update()).catch(() => undefined);
  };
  checkForUpdate();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate();
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </StrictMode>,
)
