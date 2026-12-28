import { useEffect, useState } from 'react';

/**
 * Prompt-to-reload service-worker update banner (Phase 0 bundle surgery).
 *
 * Live builds use vite-plugin-pwa `registerType: 'prompt'` with
 * `skipWaiting: false`, so a new shell never swaps in mid-shift: main.tsx
 * registers the SW and fires `kaio-sw-update` when a new version is
 * waiting; this banner lets the user reload when it suits them (the
 * reload itself is triggered by main.tsx via `kaio-sw-reload` ->
 * updateSW(true) -> SKIP_WAITING -> controlling -> reload). Dismissing
 * leaves the waiting worker to activate on next full close/reopen.
 * Beta builds keep autoUpdate and never fire the event.
 */
export const SW_UPDATE_EVENT = 'kaio-sw-update';
export const SW_RELOAD_EVENT = 'kaio-sw-reload';

export function SwUpdatePrompt() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onUpdate = () => setVisible(true);
    window.addEventListener(SW_UPDATE_EVENT, onUpdate);
    return () => window.removeEventListener(SW_UPDATE_EVENT, onUpdate);
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        left: 12,
        right: 12,
        bottom: 'calc(env(safe-area-inset-bottom, 0px) + 88px)',
        zIndex: 10001,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '12px 16px',
        borderRadius: 16,
        background: '#0a5e5e',
        color: '#ffffff',
        boxShadow: '0 10px 30px rgba(0,0,0,.35)',
        fontSize: 14,
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>
        A new version of Kaio is ready. Reload when you are not mid-check —
        your records stay on this device either way.
      </span>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new CustomEvent(SW_RELOAD_EVENT))}
        style={{
          minHeight: 44,
          padding: '0 16px',
          borderRadius: 999,
          border: 0,
          background: '#ffffff',
          color: '#0a5e5e',
          fontWeight: 800,
          cursor: 'pointer',
        }}
      >
        Reload
      </button>
      <button
        type="button"
        aria-label="Dismiss update prompt"
        onClick={() => setVisible(false)}
        style={{
          minHeight: 44,
          padding: '0 10px',
          borderRadius: 999,
          border: '1px solid rgba(255,255,255,.6)',
          background: 'transparent',
          color: '#ffffff',
          fontWeight: 700,
          cursor: 'pointer',
        }}
      >
        Later
      </button>
    </div>
  );
}

export default SwUpdatePrompt;
