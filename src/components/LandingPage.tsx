import { useState } from 'react';
import {
  Thermometer, ClipboardCheck, Download, Shield, ChevronDown, Check, ArrowRight,
  WifiOff,
} from 'lucide-react';
import { KaioLogo } from './KaioLogo';
import { loadStr } from '../lib/storage';
import { cafeHero } from '../lib/kaioPhotos';
import { STORAGE_KEYS } from '../lib/storageKeys';

interface LandingPageProps {
  onEnterApp: () => void;
}

const FEATURES = [
  { icon: ClipboardCheck, title: 'Daily checks', desc: 'Opening and closing diary, cleaning and pest checks — one guided run, every shift.' },
  { icon: Thermometer, title: 'Temperatures', desc: 'Fridge, freezer and hot-hold temps, tap-to-log, with corrective action when out of range.' },
  { icon: Download, title: 'Verifier pack', desc: 'Audit mode plus PDF and Excel exports per section — hand your verifier a complete pack.' },
  { icon: WifiOff, title: 'Offline & private', desc: 'Installs on any phone, no account, no WiFi needed. Records stay on your device.' },
];

const MORE_INCLUDED = [
  'Staff & training records', 'Suppliers & deliveries', 'Complaints & incidents',
  '4-week self-audit review', 'Cooking validation', 'Cooling records',
  'Thermometer calibration', 'Allergen register', 'Cleaning & maintenance',
];

const FREE_FEATURES = [
  'All 13 compliance modules',
  'Offline PWA',
  'PDF & Excel export',
  'Manual JSON backup',
  'Operator & audit modes',
];

const PRO_FEATURES = [
  'Automatic cloud backup',
  'Multi-device sync',
  'Staff accounts + PIN sign-off',
  'Photo evidence',
  'Email & push alerts',
  'Verifier share link',
];

const FAQ = [
  {
    q: 'Is Kaio approved by MPI?',
    a: 'No — Kaio helps you keep the records your Food Control Plan requires (MPI Simply Safe & Suitable template). It is not affiliated with MPI, and you stay responsible for your plan.',
  },
  {
    q: 'Is my data safe?',
    a: 'On the free plan, records stay on your device and nothing is sent to a server. Use Backup & Export for a copy; Pro will add optional cloud backup.',
  },
  {
    q: 'Do I need an account?',
    a: 'No. Open Kaio, add your name, and start logging.',
  },
  {
    q: 'Does it work on iPhone and Android?',
    a: 'Yes — add it to your home screen from the browser. No app store needed.',
  },
  {
    q: 'Can my verifier use it?',
    a: 'Yes. Audit mode lays out every record category, and each section exports to PDF or Excel.',
  },
  {
    q: 'How is this different from Chomp or Safe Food Pro?',
    a: 'Those suit larger and multi-site operations. Kaio is free for independents who need MPI record-keeping without a monthly subscription.',
  },
];

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b" style={{ borderColor: 'var(--border)' }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between gap-4 py-4 text-left"
      >
        <span className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{q}</span>
        <ChevronDown
          size={18}
          className="shrink-0 transition-transform duration-200"
          style={{ color: 'var(--text-faint)', transform: open ? 'rotate(180deg)' : undefined }}
        />
      </button>
      {open && (
        <p className="text-sm pb-4 leading-relaxed" style={{ color: 'var(--text-muted)' }}>{a}</p>
      )}
    </div>
  );
}

export default function LandingPage({ onEnterApp }: LandingPageProps) {
  const dark = loadStr(STORAGE_KEYS.theme) !== 'light'; // deep-navy default, as in the app

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  const joinWaitlist = () => {
    window.location.href = 'mailto:hello@kaio.app?subject=Kaio%20Pro%20waitlist&body=Please%20notify%20me%20when%20Kaio%20Pro%20launches.%0A%0AVenue%20name%3A%20%0ACity%3A%20';
  };

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg)' }}>
      {/* Nav */}
      <header
        className="sticky top-0 z-50 backdrop-blur-md"
        style={{ background: dark ? 'rgba(15, 27, 45, 0.85)' : 'rgba(246, 248, 251, 0.85)', borderBottom: '1px solid var(--border)' }}
      >
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center">
            <KaioLogo dark={dark} className="h-11 w-auto" />
          </div>
          <nav className="hidden sm:flex items-center gap-6">
            <button type="button" onClick={() => scrollTo('features')} className="text-sm" style={{ color: 'var(--text-muted)' }}>Features</button>
            <button type="button" onClick={() => scrollTo('pricing')} className="text-sm" style={{ color: 'var(--text-muted)' }}>Pricing</button>
            <button type="button" onClick={() => scrollTo('faq')} className="text-sm" style={{ color: 'var(--text-muted)' }}>FAQ</button>
          </nav>
          <button
            type="button"
            onClick={onEnterApp}
            className="text-sm font-semibold px-4 py-2 rounded-xl transition-opacity hover:opacity-90"
            style={{ background: 'var(--navy)', color: 'var(--btn-primary-text)' }}
          >
            Open Kaio free
          </button>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <img src={cafeHero.src} alt="" aria-hidden="true" loading="lazy" decoding="async"
          className="absolute inset-0 w-full h-full object-cover pointer-events-none" style={{ opacity: 0.16 }} />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ background: 'linear-gradient(180deg, color-mix(in srgb, var(--bg) 55%, transparent), var(--bg) 92%), radial-gradient(ellipse 80% 60% at 50% -10%, rgba(34, 197, 94, 0.12), transparent)' }}
        />
        <div className="max-w-5xl mx-auto px-4 pt-16 pb-20 md:pt-24 md:pb-28 text-center relative">
          <div className="flex justify-center mb-6"><KaioLogo dark={dark} className="h-24 w-auto" /></div>
          <p className="text-xs font-semibold uppercase tracking-widest mb-3" style={{ color: 'var(--gold)' }}>
            Free MPI compliance for NZ hospitality
          </p>
          <h1
            className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-4"
            style={{ color: 'var(--navy)', fontFamily: "'Poppins', sans-serif" }}
          >
            Food safety, sorted.
          </h1>
          <p className="text-lg md:text-xl max-w-2xl mx-auto mb-8 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            The Food Control Plan app for NZ cafes and restaurants — temperatures and daily checks
            on any phone, with audit-ready PDF exports.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-6">
            <button
              type="button"
              onClick={onEnterApp}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 text-base font-semibold px-8 py-3.5 rounded-xl transition-opacity hover:opacity-90"
              style={{ background: 'var(--navy)', color: 'var(--btn-primary-text)', boxShadow: 'var(--shadow-fab)' }}
            >
              Open Kaio free
              <ArrowRight size={18} />
            </button>
            <button
              type="button"
              onClick={() => scrollTo('modes')}
              className="text-sm font-medium underline underline-offset-4"
              style={{ color: 'var(--text-muted)' }}
            >
              See how audit mode works
            </button>
          </div>
          <p className="text-xs" style={{ color: 'var(--text-faint)' }}>
            For MPI Simply Safe &amp; Suitable template FCPs · No account needed
          </p>
          <figure className="relative overflow-hidden rounded-3xl mt-10 mx-auto max-w-3xl shadow-lg" style={{ aspectRatio: '16 / 9' }}>
            <img src={cafeHero.src} alt={cafeHero.alt} loading="lazy" decoding="async"
              className="absolute inset-0 w-full h-full object-cover" />
            <figcaption className="absolute inset-x-0 bottom-0 text-left px-5 py-4 text-sm font-semibold text-white"
              style={{ background: 'linear-gradient(180deg, transparent, rgba(6, 42, 52, 0.82))' }}>
              Built for real cafés — checks done between coffees, not after close.
            </figcaption>
          </figure>
        </div>
      </section>

      {/* Problem */}
      <section className="py-16 md:py-20" style={{ background: 'var(--bg-card)' }}>
        <div className="max-w-3xl mx-auto px-4 text-center">
          <h2 className="text-2xl md:text-3xl font-bold mb-4" style={{ color: 'var(--navy)', fontFamily: "'Poppins', sans-serif" }}>
            Paper binders don&apos;t pass verifications.<br className="hidden sm:block" /> $90/month apps don&apos;t fit small cafes.
          </h2>
          <p className="text-base leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Food Control Plan records must be kept for four years, yet most independents still use clipboards
            and ring binders — and the digital tools are priced for chains. Kaio is free, NZ-native, and
            ready in minutes.
          </p>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="py-16 md:py-20">
        <div className="max-w-5xl mx-auto px-4">
          <div className="text-center mb-12">
            <h2 className="text-2xl md:text-3xl font-bold mb-3" style={{ color: 'var(--navy)', fontFamily: "'Poppins', sans-serif" }}>
              Everything MPI expects. Nothing you don&apos;t.
            </h2>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {FEATURES.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="card rounded-2xl p-5 shadow-sm">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-3" style={{ background: 'var(--bg-check)' }}>
                  <Icon size={20} style={{ color: 'var(--navy)' }} />
                </div>
                <h3 className="text-sm font-bold mb-1.5" style={{ color: 'var(--text)' }}>{title}</h3>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>{desc}</p>
              </div>
            ))}
          </div>
          <details className="mt-8 text-center">
            <summary className="text-sm font-semibold cursor-pointer" style={{ color: 'var(--navy)' }}>
              More included
            </summary>
            <div className="flex flex-wrap justify-center gap-2 mt-4">
              {MORE_INCLUDED.map((label) => (
                <span
                  key={label}
                  className="text-xs font-medium px-3 py-1.5 rounded-full"
                  style={{ background: 'var(--bg-check)', color: 'var(--text-secondary)' }}
                >
                  {label}
                </span>
              ))}
            </div>
          </details>
        </div>
      </section>

      {/* Two modes, one comparison strip */}
      <section id="modes" className="py-16 md:py-20" style={{ background: 'var(--bg-card)' }}>
        <div className="max-w-4xl mx-auto px-4">
          <h2 className="text-2xl md:text-3xl font-bold text-center mb-8" style={{ color: 'var(--navy)', fontFamily: "'Poppins', sans-serif" }}>
            Two modes. One app.
          </h2>
          <div className="card rounded-2xl shadow-sm grid sm:grid-cols-2 overflow-hidden">
            <div className="p-6" style={{ borderLeft: '4px solid var(--navy)' }}>
              <p className="flex items-center gap-2 text-base font-bold mb-2" style={{ color: 'var(--navy)' }}>
                <ClipboardCheck size={20} /> Operator mode
              </p>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                For your team, daily: what&apos;s due, tap-to-log temps, diary checks — built for the 6am shift.
              </p>
            </div>
            <div className="p-6" style={{ borderLeft: '4px solid var(--gold)' }}>
              <p className="flex items-center gap-2 text-base font-bold mb-2" style={{ color: 'var(--navy)' }}>
                <Shield size={20} style={{ color: 'var(--gold)' }} /> Audit mode
              </p>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                For your verifier: every MPI record category in one screen, export and go.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="py-16 md:py-20">
        <div className="max-w-4xl mx-auto px-4">
          <h2 className="text-2xl md:text-3xl font-bold text-center mb-3" style={{ color: 'var(--navy)', fontFamily: "'Poppins', sans-serif" }}>
            Free forever. Upgrade when you need more.
          </h2>
          <p className="text-center text-sm mb-10" style={{ color: 'var(--text-muted)' }}>
            Start with the full app at no cost. Add cloud backup and team features when your cafe grows.
          </p>
          <div className="grid md:grid-cols-2 gap-6">
            <div className="card rounded-2xl p-6 shadow-sm flex flex-col">
              <p className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: 'var(--text-faint)' }}>Kaio Free</p>
              <p className="text-3xl font-bold mb-4" style={{ color: 'var(--navy)' }}>$0</p>
              <ul className="space-y-2.5 mb-6 flex-1">
                {FREE_FEATURES.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm" style={{ color: 'var(--text)' }}>
                    <Check size={16} className="shrink-0 mt-0.5" style={{ color: 'var(--gold)' }} />
                    {f}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={onEnterApp}
                className="w-full text-sm font-semibold py-3 rounded-xl transition-opacity hover:opacity-90"
                style={{ background: 'var(--navy)', color: 'var(--btn-primary-text)' }}
              >
                Open Kaio free
              </button>
            </div>
            <div
              className="card rounded-2xl p-6 shadow-sm flex flex-col relative overflow-hidden"
              style={{ border: '2px solid var(--gold)' }}
            >
              <span
                className="absolute top-4 right-4 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-full"
                style={{ background: 'var(--bg-check)', color: 'var(--navy)' }}
              >
                Coming soon
              </span>
              <p className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: 'var(--text-faint)' }}>Kaio Pro</p>
              <p className="text-3xl font-bold mb-1" style={{ color: 'var(--navy)' }}>
                $29<span className="text-base font-medium" style={{ color: 'var(--text-muted)' }}>/mo</span>
              </p>
              <p className="text-xs mb-4" style={{ color: 'var(--text-faint)' }}>or $299/year · NZD ex GST</p>
              <ul className="space-y-2.5 mb-6 flex-1">
                {PRO_FEATURES.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm" style={{ color: 'var(--text)' }}>
                    <Check size={16} className="shrink-0 mt-0.5" style={{ color: 'var(--gold)' }} />
                    {f}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={joinWaitlist}
                className="w-full text-sm font-semibold py-3 rounded-xl transition-opacity hover:opacity-90"
                style={{ background: 'var(--bg-check)', color: 'var(--navy)', border: '1px solid var(--border)' }}
              >
                Join Pro waitlist — 3 months free at launch
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-16 md:py-20">
        <div className="max-w-2xl mx-auto px-4">
          <h2 className="text-2xl md:text-3xl font-bold text-center mb-8" style={{ color: 'var(--navy)', fontFamily: "'Poppins', sans-serif" }}>
            Frequently asked questions
          </h2>
          <div>
            {FAQ.map(({ q, a }) => (
              <FaqItem key={q} q={q} a={a} />
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-16 text-center" style={{ background: 'var(--bg-alt)' }}>
        <div className="max-w-xl mx-auto px-4">
          <h2 className="text-2xl font-bold mb-3" style={{ color: 'var(--navy)', fontFamily: "'Poppins', sans-serif" }}>
            Ready when you are
          </h2>
          <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>
            Log your first temperature check in under five minutes.
          </p>
          <button
            type="button"
            onClick={onEnterApp}
            className="inline-flex items-center gap-2 text-base font-semibold px-8 py-3.5 rounded-xl transition-opacity hover:opacity-90"
            style={{ background: 'var(--navy)', color: 'var(--btn-primary-text)', boxShadow: 'var(--shadow-fab)' }}
          >
            Open Kaio free
            <ArrowRight size={18} />
          </button>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-10 px-4" style={{ background: 'var(--bg-card)', borderTop: '1px solid var(--border)' }}>
        <div className="max-w-5xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-6 mb-6">
            <div>
              <KaioLogo dark={dark} className="h-12 w-auto mb-2" />
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Food safety, sorted.</p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>Built in Aotearoa New Zealand</p>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              <button type="button" onClick={onEnterApp} className="hover:underline">Open Kaio free</button>
              <button type="button" onClick={() => scrollTo('pricing')} className="hover:underline">Pricing</button>
              <button type="button" onClick={() => scrollTo('faq')} className="hover:underline">FAQ</button>
              <a href="mailto:hello@kaio.app?subject=Kaio%20feedback" className="hover:underline">Contact</a>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-faint)' }}>
            Kaio assists with food safety record-keeping but does not guarantee MPI compliance.
            Not affiliated with the Ministry for Primary Industries.
          </p>
        </div>
      </footer>
    </div>
  );
}
