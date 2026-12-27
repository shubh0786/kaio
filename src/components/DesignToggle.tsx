import { useEffect, useState } from 'react';
import { applyDesign, getDesign, type KaioDesign } from '../lib/design';

/** Old | New | Compare — mounted at Root so it shows on every route
 *  (landing, app, setup wizard, compare), above bottom nav + BETA badge. */
export function DesignToggle() {
  const [design, setDesign] = useState<KaioDesign>(() => getDesign());
  const [compare, setCompare] = useState(() => window.location.hash.replace(/^#\/?/, '').startsWith('compare'));
  useEffect(() => {
    const onHash = () => { setDesign(getDesign()); setCompare(window.location.hash.replace(/^#\/?/, '').startsWith('compare')); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const pick = (d: KaioDesign) => { setDesign(d); applyDesign(d); if (compare) window.location.hash = '#/app/today'; };
  return (
    <div className="design-toggle no-print" role="group" aria-label="Design">
      <span className="design-toggle-label">Design</span>
      <button type="button" className={!compare && design === 'old' ? 'on' : ''} onClick={() => pick('old')}>Old</button>
      <button type="button" className={!compare && design === 'new' ? 'on' : ''} onClick={() => pick('new')}>New</button>
      <a href="#/compare" className={compare ? 'on' : ''}>Compare</a>
    </div>
  );
}
