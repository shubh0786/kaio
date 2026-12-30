import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react';
import {
  ArrowRight, BadgeCheck, BookOpen, CalendarCheck, Check, ChevronDown,
  ClipboardCheck, Download, FileText, LayoutDashboard, ListChecks, Lock, MessagesSquare,
  Mic, Moon, PackageCheck, QrCode, ShieldCheck, Smartphone, Snowflake, Sparkles, SprayCan,
  Sun, Thermometer, Truck, Users, WifiOff,
} from 'lucide-react';
import { KAIO_WEBSITE_LOGO, KAIO_WEBSITE_LOGO_DARK } from '../lib/kaioWebsiteLogo';
import { cafeHero, displayPhoto, fridgePhoto, freezerPhoto } from '../lib/kaioPhotos';
import { physicalStorageKey } from '../lib/storageNamespace';
import { BetaInkWipe } from './BetaTransitions';
import { BETA_TRANSITIONS, prefersReducedMotion } from '../lib/betaTransitions';

/**
 * Kaio WEBSITE landing only. White/black + lime palette is forced by the
 * scoped .kaio-landing styles in landing.css regardless of the app theme;
 * the app UI, routes and data are untouched. Website lime logo (landing only; app logo unchanged).
 */
interface LandingPageProps {
  onEnterApp: () => void;
}

const cssVars = (vars: Record<string, string>) => vars as CSSProperties;
const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- decorative SVG vectors ---------- */
function SunRays({ className = '' }: { className?: string }) {
  const rays = Array.from({ length: 24 }, (_, i) => (i * 360) / 24);
  return (
    <svg className={className} viewBox="0 0 200 200" fill="none" aria-hidden="true" focusable="false">
      <circle cx="100" cy="100" r="34" stroke="#c8f542" strokeWidth="2" />
      <circle cx="100" cy="100" r="52" stroke="#c8f542" strokeWidth="1" strokeDasharray="3 7" opacity="0.7" />
      {rays.map((deg) => (
        <line
          key={deg} x1="100" y1="18" x2="100" y2={deg % 45 === 0 ? '44' : '34'}
          stroke="#c8f542" strokeWidth="2.5" strokeLinecap="round"
          transform={`rotate(${deg} 100 100)`} opacity={deg % 45 === 0 ? 0.95 : 0.45}
        />
      ))}
    </svg>
  );
}

function DotGrid({ className = '', style }: { className?: string; style?: CSSProperties }) {
  const dots = Array.from({ length: 48 }, (_, i) => ({ x: (i % 8) * 24 + 6, y: Math.floor(i / 8) * 24 + 6 }));
  return (
    <svg className={className} style={style} viewBox="0 0 180 144" fill="none" aria-hidden="true" focusable="false">
      {dots.map((d) => <circle key={`${d.x}-${d.y}`} cx={d.x} cy={d.y} r="3" fill="#c8f542" />)}
    </svg>
  );
}

function Squiggle({ className = '' }: { className?: string }) {
  return (
    <svg className={className} style={{ width: '180px', height: 'auto', margin: '0 auto 1rem', display: 'block' }} viewBox="0 0 220 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M4 14 C 34 4, 58 22, 88 12 S 148 4, 178 13 S 208 18, 216 10" stroke="#a8e02e" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

/* ---------- animated CSS phone mockup screens ---------- */
function DrawTick({ delay }: { delay: string }) {
  return (
    <span className="kl-tick" aria-hidden="true">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
        <path className="kl-draw-check" style={cssVars({ '--d': delay })} d="M4 12.5 L9.5 18 L20 6.5" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

function ScreenGuided() {
  const rows = [
    { name: 'Main fridge', sub: 'Chilled · target ≤ 5°C', temp: '3.8°C' },
    { name: 'Display cabinet', sub: 'Chilled · target ≤ 5°C', temp: '4.2°C' },
    { name: 'Freezer', sub: 'Frozen · target ≤ −18°C', temp: '−19.4°C' },
  ];
  return (
    <div className="kl-screen">
      <span className="kl-screen-kicker">Guided checks · 7:02am</span>
      <h4>Morning fridge round</h4>
      <div className="kl-ui-progress" aria-hidden="true"><i style={cssVars({ '--w': '75%' })} /></div>
      {rows.map((r, i) => (
        <div key={r.name} className="kl-ui-card kl-anim" style={cssVars({ '--d': `${0.15 + i * 0.18}s` })}>
          <div className="kl-ui-row">
            <DrawTick delay={`${0.45 + i * 0.25}s`} />
            <span>{r.name}<small>{r.sub}</small></span>
            <span className="kl-temp">{r.temp}</span>
          </div>
        </div>
      ))}
      <div className="kl-ui-card kl-anim" style={cssVars({ '--d': '0.75s' })}>
        <div className="kl-ui-row">
          <span className="kl-ui-icon"><Thermometer size={19} /></span>
          <span>Hot hold<small>Next up — one tap, no hunting</small></span>
          <ArrowRight size={18} style={{ marginLeft: 'auto' }} />
        </div>
      </div>
      <div className="kl-ui-btn kl-ui-btn--lime kl-anim" style={cssVars({ '--d': '0.9s' })}>Continue checks</div>
    </div>
  );
}

function ScreenAsk() {
  return (
    <div className="kl-screen">
      <span className="kl-screen-kicker">Ask Kaio</span>
      <h4>Answers from your own menu</h4>
      <div className="kl-bubble kl-bubble--me kl-anim" style={cssVars({ '--d': '0.15s' })}>
        Does the chicken sandwich contain egg?
      </div>
      <div className="kl-bubble kl-bubble--kaio kl-anim" style={cssVars({ '--d': '0.55s' })}>
        Yes — the mayo contains egg. The chicken, bun and salad don&apos;t.
        <span className="kl-chip">Owner-approved profile</span>
      </div>
      <div className="kl-bubble kl-bubble--me kl-anim" style={cssVars({ '--d': '1s' })}>
        Anything gluten-free for a coeliac guest?
      </div>
      <div className="kl-bubble kl-bubble--kaio kl-typing kl-anim" style={cssVars({ '--d': '1.35s' })} aria-hidden="true">
        <i /><i /><i />
      </div>
      <div className="kl-ui-btn kl-anim" style={cssVars({ '--d': '1.5s' })}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
          <QrCode size={18} /> Customer QR mode
        </span>
      </div>
    </div>
  );
}

function ScreenManager() {
  const bars = [42, 58, 50, 72, 64, 88, 96];
  return (
    <div className="kl-screen">
      <span className="kl-screen-kicker">Manager dashboard</span>
      <h4>Today at a glance</h4>
      <div className="kl-ui-card kl-anim" style={cssVars({ '--d': '0.15s' })}>
        <div className="kl-ui-row">
          <svg className="kl-score-ring" width="86" height="86" viewBox="0 0 96 96" aria-hidden="true">
            <circle className="kl-ring-bg" cx="48" cy="48" r="42" />
            <circle className="kl-ring-fg" cx="48" cy="48" r="42" style={cssVars({ '--off': '34' })} />
          </svg>
          <span style={{ fontSize: '1.7rem', fontWeight: 700 }}>
            92<small style={{ fontSize: '0.8rem', color: 'var(--kl-grey-2)', fontWeight: 500 }}> / 100</small>
            <small>Verifier score · demo data</small>
          </span>
        </div>
      </div>
      <div className="kl-ui-card kl-anim" style={cssVars({ '--d': '0.4s' })}>
        <div className="kl-ui-row"><span>Checks completed<small>Last 7 days</small></span></div>
        <div className="kl-chart" aria-hidden="true">
          {bars.map((h, i) => (
            <i key={h} className={i >= 5 ? 'kl-hot' : ''} style={cssVars({ '--h': `${h}%`, '--d': `${0.45 + i * 0.09}s` })} />
          ))}
        </div>
      </div>
      <div className="kl-ui-card kl-anim" style={cssVars({ '--d': '0.8s' })}>
        <div className="kl-ui-row">
          <span className="kl-ui-icon kl-ui-icon--black"><BadgeCheck size={19} /></span>
          <span>Nothing overdue<small>4-week review due in 9 days</small></span>
        </div>
      </div>
      <div className="kl-ui-btn kl-anim" style={cssVars({ '--d': '0.95s' })}>See what needs attention</div>
    </div>
  );
}

function ScreenVerifier() {
  return (
    <div className="kl-screen">
      <span className="kl-screen-kicker">Verifier pack</span>
      <h4>Hand it over, sorted</h4>
      <div className="kl-doc-stack" aria-hidden="true">
        <div className="kl-doc" style={cssVars({ '--r': '-7deg', '--x': '-46px', '--d': '0.1s' })}>
          <b>Temperatures</b><i className="kl-lime-line" /><i /><i /><i style={{ width: '70%' }} />
        </div>
        <div className="kl-doc" style={cssVars({ '--r': '6deg', '--x': '46px', '--d': '0.25s' })}>
          <b>Daily diary</b><i className="kl-lime-line" /><i /><i style={{ width: '80%' }} /><i />
        </div>
        <div className="kl-doc" style={cssVars({ '--r': '0deg', '--x': '0px', '--d': '0.45s' })}>
          <b>Training &amp; cleaning</b><i className="kl-lime-line" /><i /><i /><i style={{ width: '60%' }} />
        </div>
      </div>
      {['PDF & Excel per section', 'PIN sign-off audit trail', 'Records you keep searchable — back up off-device'].map((t, i) => (
        <div key={t} className="kl-ui-card kl-anim" style={cssVars({ '--d': `${0.65 + i * 0.16}s` })}>
          <div className="kl-ui-row"><DrawTick delay={`${0.9 + i * 0.2}s`} /><span>{t}</span></div>
        </div>
      ))}
      <div className="kl-ui-btn kl-ui-btn--lime kl-anim" style={cssVars({ '--d': '1.2s' })}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
          <Download size={18} /> Export verifier pack
        </span>
      </div>
    </div>
  );
}

const STEP_SCREENS = [ScreenGuided, ScreenAsk, ScreenManager, ScreenVerifier];

const STEPS = [
  {
    kicker: 'Step 1 · Guided checks',
    title: 'Staff just follow the phone, fridge by fridge',
    body: 'Kaio walks your team through each check one at a time — no menus to hunt through at 6am. Out-of-range temps prompt the corrective action on the spot, and voice logging keeps hands free.',
    tags: ['One check at a time', 'Corrective actions', 'Voice logging', 'Works offline'],
  },
  {
    kicker: 'Step 2 · Ask Kaio',
    title: 'Allergen answers your team can trust',
    body: 'Ask Kaio answers from allergen and dietary profiles you approve for your own menu — so a new starter gives the same safe answer as you would. Guests can scan a QR code and ask for themselves.',
    tags: ['Owner-approved profiles', 'Staff Ask', 'Customer QR mode'],
  },
  {
    kicker: 'Step 3 · Manager dashboard',
    title: 'See the whole day before service starts',
    body: 'What is done, what is overdue, and your verifier score — one screen for the owner or duty manager. PIN sign-off keeps a clear audit trail of who did what, and when.',
    tags: ['Verifier score', 'Overdue alerts in-app', 'PIN sign-off'],
  },
  {
    kicker: 'Step 4 · Verifier pack',
    title: 'Verification day, minus the scramble',
    body: 'Export a tidy PDF and Excel pack per section — temperatures, diary, cleaning, training, suppliers and more. You must keep records for at least four years; on the pilot this device holds the sole copy until you export a backup off-device, so Kaio alone does not guarantee four-year retention.',
    tags: ['PDF & Excel exports', 'Audit mode', '4-year duty — back up off-device'],
  },
];

const MODULES = [
  'Temperature logging', 'Daily diary', 'Cleaning & maintenance', 'Staff training',
  'Suppliers & deliveries', 'Allergen register', 'Cooking validation', 'Cooling records',
  'Calibration', 'Complaints & incidents', '4-week review', 'Ask Kaio',
];

const FREE_FEATURES = [
  'All compliance modules, guided checks included',
  'Ask Kaio with owner-approved menu profiles',
  'Manager dashboard & verifier score',
  'Offline PWA — installs on any phone or tablet',
  'PDF & Excel verifier pack exports',
  'PIN sign-off audit trail',
  'Manual backup export — sole copy on your device until you export it off-device',
];

const PLANNED_FEATURES = [
  'Automatic cloud backup',
  'Multi-device sync for the whole team',
  'Read-only verifier share link',
  'Email & push reminders',
  'Photo evidence attached to checks',
];

const FAQ = [
  {
    q: 'Is Kaio approved by MPI?',
    a: 'Kaio helps you keep records required under the Food Act 2014 and MPI\u2019s Simply Safe & Suitable template. It is not affiliated with or endorsed by MPI. You remain responsible for your registered Food Control Plan.',
  },
  {
    q: 'Is the pilot really free?',
    a: 'Yes. The pilot is free, with no account and no credit card. A paid plan is planned from NZ$39/month for cloud features that are not available yet — pilot users will hear about it well before anything changes, and the on-device app you start with stays yours to use.',
  },
  {
    q: 'How is this different from other established tools?',
    a: 'They are established tools, priced around NZ$80\u2013102/month at the time of writing. Kaio is built for independent caf\u00e9s first: free to pilot, guided staff checks, Ask Kaio for allergen questions, and a planned paid tier from NZ$39/month. Check each provider for current pricing and plans.',
  },
  {
    q: 'Is my data safe?',
    a: 'On the free pilot, records stay on your device in your browser and are not sent to a Kaio server. This page does load the Inter font from Google Fonts, so your IP address and browser details go to Google. Your device holds the sole copy of your records until you export a backup off-device — use Backup & Export regularly, because a lost phone or cleared browser storage can lose records you must keep for at least 4 years. Optional encrypted cloud backup is planned for the paid tier; you will choose if and when to sync.',
  },
  {
    q: 'Do I need to create an account?',
    a: 'No. Open the app, enter your name, and start logging. Planned cloud features will need an account for sync — the free pilot never will.',
  },
  {
    q: 'Does it work on iPhone and Android, offline?',
    a: 'Yes. Kaio is a Progressive Web App — install it from your browser to your home screen, no app store required. Checks work fully offline in the kitchen and stay on the device.',
  },
  {
    q: 'Can my verifier use it?',
    a: 'Yes. Audit mode gives verifier-friendly navigation across every record category, and you can export a PDF and Excel pack per section. A read-only share link for remote verification is planned, not available yet.',
  },
  {
    q: 'What if I lose my phone?',
    a: 'On the free pilot, that device holds the sole copy, so records are lost with it unless you have exported a backup off-device — export regularly, it takes seconds, to meet the 4-year record-keeping duty. Automatic cloud backup is planned for the paid tier so records survive device changes.',
  },
];

function FaqItem({ q, a, open, onToggle, id }: {
  q: string; a: string; open: boolean; onToggle: () => void; id: string;
}) {
  return (
    <div className={`kl-faq-item${open ? ' is-open' : ''}`}>
      <button
        type="button" className="kl-faq-q" aria-expanded={open}
        aria-controls={`${id}-panel`} id={`${id}-button`} onClick={onToggle}
      >
        <span>{q}</span>
        <span className="kl-faq-icon" aria-hidden="true"><ChevronDown size={19} /></span>
      </button>
      <div className="kl-faq-a" id={`${id}-panel`} role="region" aria-labelledby={`${id}-button`} aria-hidden={!open} inert={!open}>
        <div><p>{a}</p></div>
      </div>
    </div>
  );
}

function PhoneMockup({ step }: { step: number }) {
  const Screen = STEP_SCREENS[step];
  return (
    <div className="kl-phone" aria-hidden="true">
      <div className="kl-phone-screen">
        <Screen key={step} />
      </div>
    </div>
  );
}

export default function LandingPage({ onEnterApp }: LandingPageProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stepRefs = useRef<Array<HTMLElement | null>>([]);
  const [activeStep, setActiveStep] = useState(0);
  const [openFaq, setOpenFaq] = useState(0);
  /* Website-only theme: saved choice wins, else prefers-color-scheme. */
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = window.localStorage.getItem(physicalStorageKey('kaio-website-theme'));
      if (saved === 'light' || saved === 'dark') return saved;
    } catch { /* storage unavailable */ }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      try {
        if (window.localStorage.getItem(physicalStorageKey('kaio-website-theme'))) return;
      } catch { /* storage unavailable */ }
      setTheme(e.matches ? 'dark' : 'light');
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  /* Beta-only ink wipe on the website theme toggle: dark spreads from
     the toggle like ink, then the theme flips under it. Live builds and
     reduced-motion flip instantly, exactly as before. Wipe colours match
     the landing backgrounds in landing.css (light paper / dark #0c0e0b). */
  const [wipe, setWipe] = useState<{
    id: number; x: number; y: number; colour: string; toTheme: 'light' | 'dark';
  } | null>(null);
  const wipeTimers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  useEffect(() => () => { wipeTimers.current.forEach(clearTimeout); }, []);
  // Icon/aria reflect the target theme while the ink is still spreading.
  const shownTheme = wipe ? wipe.toTheme : theme;

  const applyTheme = (next: 'light' | 'dark') => {
    try { window.localStorage.setItem(physicalStorageKey('kaio-website-theme'), next); } catch { /* ignore */ }
    setTheme(next);
  };
  const toggleTheme = (event: ReactMouseEvent<HTMLButtonElement>) => {
    const next = shownTheme === 'dark' ? 'light' : 'dark';
    if (!BETA_TRANSITIONS || prefersReducedMotion()) {
      applyTheme(next);
      return;
    }
    wipeTimers.current.forEach(clearTimeout);
    const r = event.currentTarget.getBoundingClientRect();
    setWipe({
      id: (wipe?.id ?? 0) + 1,
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
      colour: next === 'dark' ? '#0c0e0b' : '#ffffff',
      toTheme: next,
    });
    // Ink spreads for 400ms (BetaInkWipe transition); flip the theme under
    // it once it has (nearly) covered the viewport, then lift the overlay.
    wipeTimers.current = [
      setTimeout(() => applyTheme(next), 320),
      setTimeout(() => setWipe(null), 400),
    ];
  };
  const navLogo = theme === 'dark' ? KAIO_WEBSITE_LOGO_DARK : KAIO_WEBSITE_LOGO;

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth' });
  };

  const joinWaitlist = () => {
    window.location.href = 'mailto:hello@kaio.app?subject=Kaio%20Pro%20waitlist&body=Please%20notify%20me%20when%20Kaio%20Pro%20launches.%0A%0AVenue%20name%3A%20%0ACity%3A%20';
  };

  /* Scroll reveals (IntersectionObserver) + parallax layers
     (rAF-throttled, transform only). Both respect reduced motion. */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reduce = reducedMotion();
    const revealEls = Array.from(root.querySelectorAll<HTMLElement>('.kl-reveal'));
    let revealIO: IntersectionObserver | null = null;
    if (reduce || !('IntersectionObserver' in window)) {
      revealEls.forEach((el) => el.classList.add('is-in'));
    } else {
      revealIO = new IntersectionObserver(
        (entries) => entries.forEach((e) => {
          if (e.isIntersecting) { e.target.classList.add('is-in'); revealIO?.unobserve(e.target); }
        }),
        { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
      );
      revealEls.forEach((el) => revealIO?.observe(el));
    }

    const layers = reduce
      ? []
      : Array.from(root.querySelectorAll<HTMLElement>('[data-parallax]')).map((el) => ({
          el, speed: Number(el.dataset.parallax) || 0,
        }));
    let raf = 0;
    let ticking = false;
    const update = () => {
      ticking = false;
      const vh = window.innerHeight;
      for (const { el, speed } of layers) {
        const r = el.getBoundingClientRect();
        if (r.bottom < -80 || r.top > vh + 80) continue;
        const offset = (r.top + r.height / 2 - vh / 2) * speed;
        el.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`;
      }
    };
    const onScroll = () => {
      if (!ticking) { ticking = true; raf = requestAnimationFrame(update); }
    };
    if (layers.length) {
      update();
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll, { passive: true });
    }
    return () => {
      revealIO?.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  /* How-it-works scroll story: the step crossing mid-viewport drives
     the sticky phone mockup. */
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) setActiveStep(Number((e.target as HTMLElement).dataset.step) || 0);
      }),
      { rootMargin: '-42% 0px -42% 0px' },
    );
    stepRefs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <div ref={rootRef} className="kaio-landing" data-theme={theme}>
      {BETA_TRANSITIONS && wipe && (
        <BetaInkWipe key={wipe.id} x={wipe.x} y={wipe.y} colour={wipe.colour} active />
      )}
      {/* ---------- nav ---------- */}
      <header className="kl-nav">
        <div className="kl-wrap kl-nav-inner">
          <span className="kl-nav-logo"><img src={navLogo} alt="Kaio" className="h-[38px]" /></span>
          <nav className="kl-nav-links" aria-label="Website">
            <button type="button" onClick={() => scrollTo('how')}>How it works</button>
            <button type="button" onClick={() => scrollTo('features')}>Features</button>
            <button type="button" onClick={() => scrollTo('pricing')}>Pricing</button>
            <button type="button" onClick={() => scrollTo('faq')}>FAQ</button>
          </nav>
          <span className="kl-nav-actions">
            <button
              type="button" className="kl-theme-toggle" onClick={toggleTheme}
              aria-label={shownTheme === 'dark' ? 'Switch website to light mode' : 'Switch website to dark mode'}
              aria-pressed={shownTheme === 'dark'}
            >
              {shownTheme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <button type="button" className="kl-btn kl-btn--black kl-btn--sm" onClick={onEnterApp}>
              Start free pilot <ArrowRight size={16} />
            </button>
          </span>
        </div>
      </header>

      {/* ---------- hero ---------- */}
      <section className="kl-hero">
        <div className="kl-hero-media kl-parallax" data-parallax="-0.08" aria-hidden="true">
          <img src={cafeHero.src} alt="" loading="eager" decoding="async" />
        </div>
        <div className="kl-hero-shade" aria-hidden="true" />
        <div aria-hidden="true" style={{ position: 'absolute', width: 420, height: 420, borderRadius: '50%', filter: 'blur(90px)', opacity: .45, background: '#ff2d78', top: -140, left: -120, pointerEvents: 'none' }} />
        <div aria-hidden="true" style={{ position: 'absolute', width: 420, height: 420, borderRadius: '50%', filter: 'blur(90px)', opacity: .4, background: '#00c2e8', bottom: -180, right: -120, pointerEvents: 'none' }} />
        <SunRays className="kl-deco kl-deco--sun" />
        <DotGrid className="kl-deco kl-deco--dots" />
        <div className="kl-float kl-float--check kl-parallax" data-parallax="0.1" aria-hidden="true">
          <div className="kl-glass kl-rise" style={{ ...cssVars({ '--d': '0.7s' }), padding: '1rem 1.1rem' }}>
            <div className="kl-float-title"><span>Morning checks</span><span>6 / 8</span></div>
            {[
              { n: 'Main fridge', t: '3.8°C' },
              { n: 'Display cabinet', t: '4.2°C' },
              { n: 'Freezer', t: '−19.4°C' },
            ].map((r) => (
              <div key={r.n} className="kl-float-row">
                <span className="kl-tick"><Check size={12} strokeWidth={3.5} /></span>
                {r.n}<span className="kl-temp">{r.t}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="kl-float kl-float--score kl-parallax" data-parallax="-0.06" aria-hidden="true">
          <div className="kl-glass kl-rise" style={{ ...cssVars({ '--d': '0.9s' }), padding: '0.95rem 1.1rem' }}>
            <div className="kl-float-title"><span>Verifier score · demo</span><ShieldCheck size={15} /></div>
            <div className="kl-float-score-num">92<small> / 100</small></div>
            <div className="kl-bar"><i style={cssVars({ '--w': '92%' })} /></div>
          </div>
        </div>

        <div className="kl-wrap kl-hero-inner">
          <span className="kl-hero-badge kl-rise">
            <span className="kl-dot" aria-hidden="true" />
            Free pilot for NZ cafés &amp; restaurants
          </span>
          <h1 className="kl-rise" style={cssVars({ '--d': '0.12s' })}>
            Food safety, <span style={{ background: 'linear-gradient(90deg,#ff2d78,#ff7a18 45%,#a6e22e 75%,#00c2e8)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>done in taps.</span>
          </h1>
          <p className="kl-hero-sub kl-rise" style={cssVars({ '--d': '0.24s' })}>
            The Food Control Plan app built for independent NZ cafés. Guided temperature
            checks, allergen answers, a manager dashboard and a verifier-ready pack —
            on any phone, offline, free to pilot.
          </p>
          <div className="kl-hero-ctas kl-rise" style={cssVars({ '--d': '0.36s' })}>
            <button type="button" className="kl-btn kl-btn--lime" onClick={onEnterApp}>
              Start the free pilot <ArrowRight size={18} />
            </button>
          </div>
          <p className="kl-hero-note kl-rise" style={cssVars({ '--d': '0.48s' })}>
            <span><Check size={15} /> No account needed</span>
            <span><WifiOff size={15} /> Works offline</span>
            <span><Smartphone size={15} /> Installs from your browser</span>
          </p>
        </div>
      </section>

      {/* ---------- marquee ---------- */}
      <div className="kl-marquee" aria-hidden="true">
        <div className="kl-marquee-track">
          {[0, 1].map((copy) => (
            <div key={copy} className="kl-marquee-group">
              {MODULES.map((m) => (
                <span key={m}>{m}<Sparkles size={15} /></span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* ---------- stats (neumorphism) ---------- */}
      <section className="kl-section kl-stats" style={{ paddingTop: 'clamp(3rem, 6vw, 4.5rem)', paddingBottom: 'clamp(3rem, 6vw, 4.5rem)' }}>
        <div className="kl-wrap">
          <div className="kl-stats-grid">
            {[
              { icon: ListChecks, num: <>{MODULES.length}</>, label: 'compliance modules listed below — temps to training' },
              { icon: WifiOff, num: <>100<em>%</em></>, label: 'offline in the kitchen, no WiFi required' },
              { icon: CalendarCheck, num: <>4<em> yrs</em></>, label: 'you must keep records — sole copy is on your device until you back up off-device' },
              { icon: Sparkles, num: <><em>$</em>0</>, label: 'free pilot — no account, no credit card' },
            ].map(({ icon: Icon, num, label }, i) => (
              <div key={label} className="kl-neu-card kl-reveal" style={cssVars({ '--d': `${i * 0.1}s` })}>
                <div className="kl-neu-icon"><Icon size={22} /></div>
                <div className="kl-stat-num">{num}</div>
                <p className="kl-stat-label">{label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- problem / split ---------- */}
      <section className="kl-section">
        <div className="kl-wrap kl-split">
          <div className="kl-reveal kl-reveal--left">
            <span className="kl-eyebrow">The clipboard problem</span>
            <h2 className="kl-h2">Paper binders don&apos;t pass verifications. <span className="kl-mark">$90-a-month apps</span> don&apos;t fit small cafés.</h2>
            <p className="kl-lede">
              Every NZ café on a Food Control Plan keeps daily records for at least four
              years. Most independents still use clipboards and ring binders — messy,
              easy to lose, stressful when the verifier walks in. The digital tools
              are priced for groups and chains.
            </p>
            <ul className="kl-check-list">
              <li><span className="kl-tick"><Check size={14} strokeWidth={3.5} /></span><span><strong>Built for one-site cafés first</strong> — guided checks a new starter can follow on day one.</span></li>
              <li><span className="kl-tick"><Check size={14} strokeWidth={3.5} /></span><span><strong>NZ-native</strong> — shaped around MPI&apos;s Simply Safe &amp; Suitable template.</span></li>
              <li><span className="kl-tick"><Check size={14} strokeWidth={3.5} /></span><span><strong>Free to pilot</strong> — prove it on your own floor before paying anyone anything.</span></li>
            </ul>
          </div>
          <figure className="kl-photo-frame kl-reveal kl-reveal--right" style={{ margin: 0 }}>
            <div className="kl-parallax" data-parallax="-0.05">
              <img src={displayPhoto.src} alt={displayPhoto.alt} loading="lazy" decoding="async" />
            </div>
            <figcaption className="kl-glass kl-photo-caption">
              Checks done between coffees, not after close.
              <small>Guided rounds take minutes — even mid-rush.</small>
            </figcaption>
          </figure>
        </div>
      </section>

      {/* ---------- how it works: scroll story ---------- */}
      <section id="how" className="kl-section kl-how" style={{ scrollMarginTop: '72px' }}>
        <DotGrid className="kl-deco" style={{ right: '2%', top: '3rem', opacity: 0.35 }} />
        <div className="kl-wrap">
          <div className="kl-reveal" style={{ maxWidth: '44rem' }}>
            <span className="kl-eyebrow kl-eyebrow--on-dark">How the app works</span>
            <h2 className="kl-h2">From 6am fridge round to verifier pack.</h2>
            <p className="kl-lede">
              Four moments, one app. Scroll through a day with Kaio — the phone
              follows along.
            </p>
          </div>
          <div className="kl-how-grid">
            <div className="kl-phone-col">
              <div style={{ position: 'relative' }}>
                <div className="kl-phone-glow" aria-hidden="true" />
                <PhoneMockup step={activeStep} />
              </div>
              <div className="kl-step-dots" role="group" aria-label="Jump to a step">
                {STEPS.map((s, i) => (
                  <button
                    key={s.kicker} type="button" className="kl-step-dot"
                    aria-current={activeStep === i} aria-label={`Go to ${s.kicker}`}
                    onClick={() => stepRefs.current[i]?.scrollIntoView({
                      behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center',
                    })}
                  >
                    <i />
                  </button>
                ))}
              </div>
            </div>
            <div className="kl-steps">
              {STEPS.map((s, i) => (
                <article
                  key={s.kicker}
                  ref={(el) => { stepRefs.current[i] = el; }}
                  data-step={i}
                  className={`kl-step${activeStep === i ? ' is-active' : ''}`}
                >
                  <span className="kl-step-num"><i>{i + 1}</i>{s.kicker}</span>
                  <h3>{s.title}</h3>
                  <p>{s.body}</p>
                  <div className="kl-step-tags">
                    {s.tags.map((t) => <span key={t} className="kl-tag">{t}</span>)}
                  </div>
                  <div className="kl-step-phone">
                    <PhoneMockup step={i} />
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ---------- features bento ---------- */}
      <section id="features" className="kl-section" style={{ scrollMarginTop: '72px' }}>
        <div className="kl-wrap">
          <div className="kl-reveal" style={{ textAlign: 'center', maxWidth: '44rem', marginInline: 'auto' }}>
            <span className="kl-eyebrow" style={{ justifyContent: 'center' }}>Features</span>
            <h2 className="kl-h2">Everything MPI expects. Nothing you don&apos;t.</h2>
            <Squiggle />
            <p className="kl-lede" style={{ marginInline: 'auto' }}>
              One app for the whole Food Control Plan — designed for the pass,
              not the office.
            </p>
          </div>

          <div className="kl-bento">
            <article className="kl-tile kl-tile--wide kl-tile--photo kl-reveal">
              <div className="kl-tile-media kl-parallax" data-parallax="-0.04" aria-hidden="true">
                <img src={fridgePhoto.src} alt="" loading="lazy" decoding="async" />
              </div>
              <div className="kl-glass kl-tile-body">
                <h3>Guided temperature checks</h3>
                <p>Fridge by fridge, one tap at a time. Out-of-range readings prompt the corrective action immediately — no blank boxes discovered at verification.</p>
              </div>
            </article>

            <article className="kl-tile kl-tile--black kl-reveal" style={cssVars({ '--d': '0.08s' })}>
              <div className="kl-tile-icon"><LayoutDashboard size={22} /></div>
              <h3>Manager dashboard</h3>
              <p>Verifier score, overdue items and today&apos;s progress on one screen.</p>
              <div className="kl-mini-bars" aria-hidden="true">
                {[38, 55, 48, 70, 62, 86, 100].map((h, i) => (
                  <i key={h} className={i >= 5 ? 'kl-hot' : ''} style={cssVars({ '--h': `${h}%` })} />
                ))}
              </div>
            </article>

            <article className="kl-tile kl-tile--lime kl-reveal" style={cssVars({ '--d': '0.16s' })}>
              <div className="kl-tile-icon"><MessagesSquare size={22} /></div>
              <h3>Ask Kaio</h3>
              <p>Allergen and dietary answers from profiles you approve — for staff, and for guests via QR.</p>
              <div className="kl-qr" aria-hidden="true"><QrCode size={46} strokeWidth={1.6} /></div>
            </article>

            <article className="kl-tile kl-tile--neu kl-reveal">
              <div className="kl-tile-icon"><WifiOff size={22} /></div>
              <h3>Offline-first</h3>
              <p>Installs on any phone or tablet. No app store, no kitchen WiFi required.</p>
            </article>

            <article className="kl-tile kl-tile--neu kl-reveal" style={cssVars({ '--d': '0.08s' })}>
              <div className="kl-tile-icon"><Lock size={22} /></div>
              <h3>PIN sign-off</h3>
              <p>Every check signed by the person who did it — a clean audit trail.</p>
            </article>

            <article className="kl-tile kl-tile--wide kl-tile--black kl-reveal" style={cssVars({ '--d': '0.16s' })}>
              <div className="kl-tile-icon"><FileText size={22} /></div>
              <h3>Verifier pack exports</h3>
              <p>PDF and Excel per section, plus an audit mode that mirrors how verifiers navigate. Hand over a complete pack in minutes, not a weekend of photocopying.</p>
            </article>

            {[
              { icon: BookOpen, title: 'Allergen register', desc: 'Keep allergen info current and consistent across the menu.' },
              { icon: SprayCan, title: 'Cleaning & maintenance', desc: 'Schedules, sign-offs and the jobs everyone forgets.' },
              { icon: Users, title: 'Staff & training', desc: 'Who was trained, when, and on what — ready to show.' },
              { icon: Mic, title: 'Voice logging', desc: 'Call out temps hands-free while your hands stay on the job.' },
            ].map(({ icon: Icon, title, desc }, i) => (
              <article key={title} className="kl-tile kl-reveal" style={cssVars({ '--d': `${i * 0.07}s` })}>
                <div className="kl-tile-icon"><Icon size={22} /></div>
                <h3>{title}</h3>
                <p>{desc}</p>
              </article>
            ))}
          </div>

          <div className="kl-module-cloud kl-reveal" aria-label="All modules">
            {[
              { icon: ClipboardCheck, label: 'Daily diary' },
              { icon: Truck, label: 'Suppliers & deliveries' },
              { icon: Snowflake, label: 'Cooling records' },
              { icon: Thermometer, label: 'Cooking validation' },
              { icon: CalendarCheck, label: '4-week review' },
              { icon: PackageCheck, label: 'Calibration' },
              { icon: Download, label: 'Backup & export' },
            ].map(({ icon: Icon, label }) => (
              <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <Icon size={15} />{label}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- parallax band ---------- */}
      <section className="kl-band">
        <div className="kl-band-media kl-parallax" data-parallax="-0.07" aria-hidden="true">
          <img src={freezerPhoto.src} alt="" loading="lazy" decoding="async" />
        </div>
        <div className="kl-band-shade" aria-hidden="true" />
        <div className="kl-wrap">
          <div className="kl-band-inner kl-reveal kl-reveal--left">
            <span className="kl-eyebrow kl-eyebrow--on-dark">Verification day</span>
            <h2>The verifier walks in. You just open Kaio.</h2>
            <p>
              No hunting through binders, no missing weeks, no mystery handwriting.
              Every record signed, dated and exportable — the way it should have
              been all along.
            </p>
            <button type="button" className="kl-btn kl-btn--lime" onClick={onEnterApp}>
              Try it on your next shift <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </section>

      {/* ---------- pricing ---------- */}
      <section id="pricing" className="kl-section kl-pricing" style={{ scrollMarginTop: '72px' }}>
        <div className="kl-wrap">
          <div className="kl-reveal" style={{ textAlign: 'center', maxWidth: '44rem', marginInline: 'auto' }}>
            <span className="kl-eyebrow" style={{ justifyContent: 'center' }}>Pricing</span>
            <h2 className="kl-h2">Free pilot now. Honest pricing later.</h2>
            <p className="kl-lede" style={{ marginInline: 'auto' }}>
              Start with the full app at no cost. Cloud features are planned from
              NZ$39/month — labelled as planned because they are not live yet.
            </p>
          </div>

          <div className="kl-price-grid">
            <article className="kl-price-card kl-price-card--hero kl-reveal">
              <p className="kl-price-name">Kaio pilot <span className="kl-pill">Free now</span></p>
              <p className="kl-price-num">NZ$0<small> /month</small></p>
              <p className="kl-price-sub">The full app on your device. No account, no credit card, no trial countdown.</p>
              <ul className="kl-price-list">
                {FREE_FEATURES.map((f) => (
                  <li key={f}><Check size={17} strokeWidth={3} />{f}</li>
                ))}
              </ul>
              <button type="button" className="kl-btn kl-btn--lime" onClick={onEnterApp}>
                Start the free pilot <ArrowRight size={17} />
              </button>
            </article>

            <article className="kl-price-card kl-reveal" style={cssVars({ '--d': '0.1s' })}>
              <p className="kl-price-name">Kaio Pro <span className="kl-pill kl-pill--grey">Planned</span></p>
              <p className="kl-price-num">from NZ$39<small> /month</small></p>
              <p className="kl-price-sub">
                Planned pricing for cloud features still in development. Nothing to
                pay today — join the waitlist and we will email before launch.
              </p>
              <ul className="kl-price-list">
                {PLANNED_FEATURES.map((f) => (
                  <li key={f}><Sparkles size={16} />{f} <span style={{ color: 'var(--kl-grey-2)' }}>(planned)</span></li>
                ))}
              </ul>
              <button type="button" className="kl-btn kl-btn--outline" onClick={joinWaitlist}>
                Join the Pro waitlist
              </button>
            </article>

            <article className="kl-price-card kl-reveal" style={cssVars({ '--d': '0.2s' })}>
              <p className="kl-price-name">The usual alternatives</p>
              <p className="kl-price-num">NZ$80–102<small> /month</small></p>
              <p className="kl-price-sub">
                What established tools cost NZ venues today, before you have logged
                a single temperature.
              </p>
              <ul className="kl-price-list">
                <li><Check size={17} strokeWidth={3} />Established tools — around NZ$80–92/month</li>
                <li><Check size={17} strokeWidth={3} />Premium established tools — around NZ$102/month</li>
                <li><Check size={17} strokeWidth={3} />Priced for groups and multi-site operations</li>
                <li><Check size={17} strokeWidth={3} />Kaio pilot: NZ$0 while you prove it works</li>
              </ul>
              <button type="button" className="kl-btn kl-btn--black" onClick={() => scrollTo('faq')}>
                Compare in the FAQ
              </button>
            </article>
          </div>

          <div className="kl-compare kl-reveal">
            <h3>Monthly cost, side by side</h3>
            <p>
              Indicative NZ monthly pricing at the time of writing. Other providers'
              prices vary by plan and number of sites — check each provider for
              current pricing. Kaio Pro is planned, not yet available or charged.
            </p>
            {[
              { name: 'Kaio pilot (today)', price: 'NZ$0', w: '1.5%', kaio: true },
              { name: 'Kaio Pro (planned, from)', price: 'NZ$39', w: '38%', kaio: true },
              { name: 'Established tools', price: 'NZ$80–92', w: '90%', kaio: false },
              { name: 'Premium established tools', price: 'NZ$102', w: '100%', kaio: false },
            ].map((row, i) => (
              <div key={row.name} className={`kl-compare-row${row.kaio ? ' kl-compare-row--kaio' : ''}`}>
                <span className="kl-compare-name">
                  {row.name}
                  {row.kaio && <span className="kl-pill">{i === 0 ? 'Free now' : 'Planned'}</span>}
                </span>
                <span className="kl-compare-price">{row.price}<span style={{ color: 'var(--kl-grey-2)', fontWeight: 500 }}>/mo</span></span>
                <span className="kl-compare-track" aria-hidden="true">
                  <i style={cssVars({ '--w': row.w, '--d': `${i * 0.12}s` })} />
                </span>
              </div>
            ))}
            <p className="kl-fineprint">
              Bars are scaled to NZ$102/month; the established-tools bar reaches the top of its
              NZ$80–92 range. Kaio&apos;s planned NZ$39 starting price may change
              before launch — pilot users will be told well in advance, and nothing
              is charged without you choosing to upgrade.
            </p>
          </div>
        </div>
      </section>

      {/* ---------- FAQ ---------- */}
      <section id="faq" className="kl-section" style={{ scrollMarginTop: '72px' }}>
        <div className="kl-wrap" style={{ maxWidth: '860px' }}>
          <div className="kl-reveal" style={{ textAlign: 'center' }}>
            <span className="kl-eyebrow" style={{ justifyContent: 'center' }}>FAQ</span>
            <h2 className="kl-h2">Straight answers.</h2>
          </div>
          <div className="kl-faq-list kl-reveal">
            {FAQ.map(({ q, a }, i) => (
              <FaqItem
                key={q} id={`kl-faq-${i}`} q={q} a={a}
                open={openFaq === i}
                onToggle={() => setOpenFaq(openFaq === i ? -1 : i)}
              />
            ))}
          </div>
        </div>
      </section>

      {/* ---------- pilot CTA ---------- */}
      <section className="kl-cta">
        <SunRays className="kl-deco kl-deco--sun" />
        <div className="kl-wrap kl-cta-inner kl-reveal kl-reveal--zoom">
          <span className="kl-cta-logo"><img src={KAIO_WEBSITE_LOGO} alt="Kaio" className="h-[46px]" /></span>
          <h2>Your next fridge round could already be sorted.</h2>
          <p>
            Open Kaio on your phone, add it to your home screen, and log your first
            guided check in under five minutes. Free pilot, no account.
          </p>
          <button type="button" className="kl-btn kl-btn--black" onClick={onEnterApp}>
            Start the free pilot <ArrowRight size={18} />
          </button>
          <p className="kl-hero-note">
            <span><Check size={15} /> No credit card</span>
            <span><WifiOff size={15} /> Works offline</span>
            <span><ShieldCheck size={15} /> Sole copy on your device — back up off-device</span>
          </p>
        </div>
      </section>

      {/* ---------- footer ---------- */}
      <footer className="kl-footer">
        <div className="kl-wrap">
          <div className="kl-footer-grid">
            <div>
              <span className="kl-footer-logo"><img src={navLogo} alt="Kaio" className="h-[38px]" /></span>
              <p className="kl-footer-tag">Food safety, sorted. Built in Aotearoa New Zealand.</p>
            </div>
            <nav className="kl-footer-links" aria-label="Footer">
              <button type="button" onClick={onEnterApp}>Open app</button>
              <button type="button" onClick={() => scrollTo('how')}>How it works</button>
              <button type="button" onClick={() => scrollTo('features')}>Features</button>
              <button type="button" onClick={() => scrollTo('pricing')}>Pricing</button>
              <button type="button" onClick={() => scrollTo('faq')}>FAQ</button>
              <a href="mailto:hello@kaio.app?subject=Kaio%20feedback">Contact</a>
            </nav>
          </div>
          <div className="kl-footer-legal">
            <p>
              Records must be kept for at least 4 years; on the pilot this device holds
              the sole copy until you export a backup off-device, and Kaio does not guarantee
              retention if the device is lost or browser storage is cleared. This page loads
              the Inter font from Google Fonts (IP address and browser details go to Google;
              your records do not). Kaio assists with food safety record-keeping but does not guarantee MPI
              compliance. Not affiliated with or endorsed by the Ministry for Primary
              Industries. You remain responsible for your registered Food Control Plan.
            </p>
            <p>
              Competitor prices are indicative NZ monthly figures at the time of
              writing and may change; check each provider for current pricing.
              Kaio Pro cloud features and pricing from NZ$39/month are planned and
              not yet available.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
