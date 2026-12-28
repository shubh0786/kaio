import { useEffect, useState } from 'react';
import { KAIO_ORIGINAL_LOGO, KAIO_ORIGINAL_LOGO_DARK } from '../lib/kaioLogoOriginal';

/**
 * Logo choice:
 * - New flat-lime design (the default in every build since Shubh's
 *   28 Dec 2026 "MAIN ONLY" override): the lime logo
 *   (KAIO_WEBSITE_LOGO / _DARK, black script on light, white on dark).
 * - Old design (?design=old testing opt-out): Shubh's original sun logo
 *   (transparent; dark variant lightens the blue script).
 *
 * The lime logo module is ~358 KB of base64, so it is loaded with a
 * dynamic import(): it stays in its own kaioWebsiteLogo-*.js chunk
 * (runtime-cached by the service worker) and never enters the app
 * chunk. Until that chunk arrives the original logo shows, so the
 * header is never blank; after first load it is cached module-wide.
 */
type LimeLogos = { light: string; dark: string };
let limeLogos: LimeLogos | null = null;
let limeLogosPromise: Promise<LimeLogos> | null = null;

function loadLimeLogos(): Promise<LimeLogos> {
  if (!limeLogosPromise) {
    limeLogosPromise = import('../lib/kaioWebsiteLogo').then((m) => {
      limeLogos = { light: m.KAIO_WEBSITE_LOGO, dark: m.KAIO_WEBSITE_LOGO_DARK };
      return limeLogos;
    });
  }
  return limeLogosPromise;
}

function useLimeLogos(): LimeLogos | null {
  const [logos, setLogos] = useState<LimeLogos | null>(() =>
    document.documentElement.dataset.design === 'new' ? limeLogos : null,
  );
  useEffect(() => {
    let alive = true;
    const sync = () => {
      if (document.documentElement.dataset.design === 'new') {
        if (limeLogos) setLogos(limeLogos);
        else void loadLimeLogos().then((l) => { if (alive) setLogos(l); }).catch(() => undefined);
      } else {
        setLogos(null);
      }
    };
    sync();
    window.addEventListener('kaio-design', sync);
    return () => { alive = false; window.removeEventListener('kaio-design', sync); };
  }, []);
  return logos;
}

export function KaioLogo({
  dark = false,
  showTagline = false,
  className = '',
}: {
  dark?: boolean;
  showTagline?: boolean;
  className?: string;
}) {
  const lime = useLimeLogos();
  const src = lime
    ? (dark ? lime.dark : lime.light)
    : (dark ? KAIO_ORIGINAL_LOGO_DARK : KAIO_ORIGINAL_LOGO);
  return (
    <span className="inline-flex flex-col items-start">
      <img
        src={src}
        alt="Kaio"
        className={`kaio-logo-img ${className} object-contain`}
      />
      {showTagline && (
        <span
          className="text-xs font-bold text-[#0a5e5e] dark:text-[#5eead4]"
          style={lime ? { color: 'var(--fl-lime-deep, #3f6212)' } : undefined}
        >
          Food Safety. Made Simple.
        </span>
      )}
    </span>
  );
}

export function KaioMark({ className = '', size = 40, dark = false }: { className?: string; size?: number; dark?: boolean }) {
  const lime = useLimeLogos();
  const src = lime
    ? (dark ? lime.dark : lime.light)
    : (dark ? KAIO_ORIGINAL_LOGO_DARK : KAIO_ORIGINAL_LOGO);
  return (
    <img
      className={`${className} object-contain`}
      src={src}
      alt="Kaio"
      width={size}
      height={size}
    />
  );
}
