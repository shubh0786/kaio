import { AlertTriangle, Store, Thermometer, SprayCan, ClipboardCheck } from 'lucide-react';
import { ComplianceRing, Sparkline, type VisualTone } from './visuals';
import { AlertBanner } from './ui/AlertBanner';
import { storePhotos } from '../lib/kaioPhotos';

/* Franchise HQ dashboard — demo/sample data only until cloud multi-site
   lands. Exactly one banner labels it: the shell's TESTING banner when a
   non-default role is active, otherwise the banner below (showDemoBanner).
   Alerts live on their store row as a warning line, not a separate list. */
interface StoreAlert { icon: typeof Thermometer; title: string; detail: string; tag: string; critical?: boolean }
const STORES: {
  name: string; area: string; score: number; verifier: string; trend: string;
  photo: number; alerts: StoreAlert[];
}[] = [
  { name: 'Majestic Tea Bar — Whangaparāoa', area: 'Hibiscus Coast', score: 96, verifier: 'Sarah L. · Today 11:00', trend: '+3%', photo: 0, alerts: [] },
  { name: 'Majestic Café — Orewa', area: 'Hibiscus Coast', score: 81, verifier: 'James T. · Today 14:00', trend: '+1%', photo: 1, alerts: [] },
  {
    name: 'Majestic Café — Albany', area: 'North Shore', score: 62, verifier: 'Mia R. · Not started', trend: '-9%', photo: 2,
    alerts: [
      { icon: Thermometer, title: 'Temp log overdue', detail: 'Due 07:00 today · 2h ago', tag: 'CRITICAL', critical: true },
      { icon: ClipboardCheck, title: 'Verifier check not started', detail: 'Assigned to Mia R. · 5h ago', tag: 'OVERDUE' },
    ],
  },
  {
    name: 'Majestic Café — Takapuna', area: 'North Shore', score: 89, verifier: 'Alex K. · Tomorrow 10:30', trend: '+2%', photo: 3,
    alerts: [
      { icon: SprayCan, title: 'Cleaning checklist missed', detail: 'Due yesterday 22:00 · 18h ago', tag: 'MISSED' },
    ],
  },
  { name: 'Majestic Café — Silverdale', area: 'Hibiscus Coast', score: 74, verifier: 'Sam P. · Tomorrow 13:00', trend: '-2%', photo: 1, alerts: [] },
];
const tone = (s: number) => (s >= 85 ? '#22c55e' : s >= 70 ? '#f59e0b' : '#ef4444');
const toneName = (s: number): VisualTone => (s >= 85 ? 'good' : s >= 70 ? 'warn' : 'bad');
const statusLabel = (s: number) => (s >= 85 ? 'Compliant' : s >= 70 ? 'At risk' : 'Critical');
/* Demo sparkline shape ending at the store's score, starting from
   score − stated trend (sample data only, like the rest of HQ). */
const storeTrendPoints = (score: number, trend: string): number[] => {
  const delta = parseInt(trend, 10) || 0;
  const start = score - delta;
  return Array.from({ length: 7 }, (_, i) => {
    const t = i / 6;
    const wave = Math.sin(i * 1.7 + score) * 2.2 * (1 - t);
    return Math.max(0, Math.min(100, Math.round(start + (score - start) * t + wave)));
  });
};

export default function FranchiseHQ({ showDemoBanner = false }: { showDemoBanner?: boolean }) {
  const avg = Math.round(STORES.reduce((a, s) => a + s.score, 0) / STORES.length);
  const alerts = STORES.flatMap((s) => s.alerts);
  const critical = alerts.filter((a) => a.critical).length;
  const needAttention = STORES.filter((s) => s.score < 85).length;
  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-6 pb-28 md:pb-10">
      {showDemoBanner && (
        <div className="mb-4">
          <AlertBanner variant="info" title="HQ mode — demo data">
            Sample stores, not your records. Live multi-site data arrives with Kaio Cloud.
          </AlertBanner>
        </div>
      )}
      <p className="text-[11px] font-bold tracking-[0.14em] uppercase" style={{ color: 'var(--navy)' }}>HQ mode</p>
      <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text)' }}>Network overview</h1>
      <p className="text-sm mb-5" style={{ color: 'var(--text-muted)' }}>Across {STORES.length} cafés</p>

      {/* Summary: network score full-width on mobile so nothing clips,
          alerts/stores beside it from sm up. */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6">
        <div className="card col-span-2 sm:col-span-1 p-4 flex items-center gap-3 min-w-0">
          <ComplianceRing pct={avg} tone={toneName(avg)} size={64} strokeWidth={12}>
            <span className="today-gauge-pct" style={{ fontSize: 16 }}>{avg}%</span>
          </ComplianceRing>
          <div className="min-w-0">
            <p className="text-sm font-bold" style={{ color: 'var(--text)' }}>Network compliance</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{statusLabel(avg)} overall</p>
          </div>
        </div>
        <div className="card p-4 min-w-0">
          <p className="flex items-center gap-2 text-2xl font-bold" style={{ color: 'var(--text)' }}><AlertTriangle size={22} color="#ef4444" />{alerts.length}</p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Open alerts</p>
          <p className="text-xs font-semibold" style={{ color: '#ef4444' }}>{critical} critical</p>
        </div>
        <div className="card p-4 min-w-0">
          <p className="flex items-center gap-2 text-2xl font-bold" style={{ color: 'var(--text)' }}><Store size={22} />{STORES.length}</p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Café stores</p>
          <p className="text-xs font-semibold" style={{ color: 'var(--navy)' }}>{needAttention} need attention</p>
        </div>
      </div>

      <h2 className="text-base font-bold mb-3" style={{ color: 'var(--text)' }}>Café stores</h2>
      <div className="flex flex-col gap-3">
        {STORES.map((s) => {
          const photo = storePhotos[s.photo % storePhotos.length];
          return (
            <div key={s.name} className="card p-4">
              <div className="flex items-start gap-3">
                <div
                  className="relative overflow-hidden rounded-2xl shrink-0"
                  style={{ width: 64, aspectRatio: '1 / 1', background: 'linear-gradient(135deg,#0d9488,#0891b2)' }}
                >
                  <img src={photo.src} alt="" aria-hidden="true"
                    loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[15px] font-bold" style={{ color: 'var(--text)' }}>{s.name}</p>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{s.area}</p>
                  <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Verifier: {s.verifier}</p>
                </div>
                <div className="text-center shrink-0">
                  <p className="text-2xl font-extrabold leading-none" style={{ color: tone(s.score) }}>{s.score}</p>
                  <p className="text-[10px] font-bold tracking-wider mt-1" style={{ color: tone(s.score) }}>
                    {statusLabel(s.score).toUpperCase()}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 mt-3">
                <Sparkline points={storeTrendPoints(s.score, s.trend)} tone={toneName(s.score)} width={96} height={26} />
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  7-day trend{' '}
                  <span className="font-bold" style={{ color: s.trend.startsWith('+') ? '#22c55e' : '#ef4444' }}>{s.trend}</span>
                </p>
              </div>

              {s.alerts.map((a) => (
                <p key={a.title} className="flex items-start gap-2 text-xs mt-2.5" style={{ color: 'var(--text-muted)' }}>
                  <a.icon size={14} className="shrink-0 mt-px" style={{ color: a.critical ? '#ef4444' : '#f59e0b' }} />
                  <span className="flex-1 min-w-0">
                    <span className="font-bold" style={{ color: 'var(--text)' }}>{a.title}</span> · {a.detail}
                  </span>
                  <span className={`status-badge shrink-0 ${a.critical ? 'badge-danger' : 'badge-warn'}`}>{a.tag}</span>
                </p>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
