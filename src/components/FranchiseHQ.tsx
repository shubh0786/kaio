import { useState } from 'react';
import { AlertTriangle, Store, Thermometer, SprayCan, ClipboardCheck, ChevronRight } from 'lucide-react';
import { ComplianceRing, EmptyStateScene, GlowBackdrop, Sparkline, type VisualTone } from './visuals';
import { storePhotos } from '../lib/kaioPhotos';

/* Franchise HQ dashboard — mock design. Demo/local data only until cloud
   multi-site lands; clearly labelled, never mixed with real records. */
const STORES = [
  { name: 'Majestic Tea Bar — Whangaparāoa', area: 'Hibiscus Coast', score: 96, readiness: 98, verifier: 'Sarah L. · Today 11:00', trend: '+3%' },
  { name: 'Majestic Café — Orewa', area: 'Hibiscus Coast', score: 81, readiness: 76, verifier: 'James T. · Today 14:00', trend: '+1%' },
  { name: 'Majestic Café — Albany', area: 'North Shore', score: 62, readiness: 54, verifier: 'Mia R. · Not started', trend: '-9%' },
  { name: 'Majestic Café — Takapuna', area: 'North Shore', score: 89, readiness: 92, verifier: 'Alex K. · Tomorrow 10:30', trend: '+2%' },
  { name: 'Majestic Café — Silverdale', area: 'Hibiscus Coast', score: 74, readiness: 71, verifier: 'Sam P. · Tomorrow 13:00', trend: '-2%' },
];
const ALERTS = [
  { icon: Thermometer, title: 'Temp log overdue', sub: 'Majestic Café — Albany · Due 07:00 today', tag: 'CRITICAL', cls: 'badge-danger', ago: '2h ago' },
  { icon: SprayCan, title: 'Cleaning checklist missed', sub: 'Majestic Café — Takapuna · Due yesterday 22:00', tag: 'MISSED', cls: 'badge-warn', ago: '18h ago' },
  { icon: ClipboardCheck, title: 'Verifier check not started', sub: 'Majestic Café — Albany · Assigned to Mia R.', tag: 'OVERDUE', cls: 'badge-warn', ago: '5h ago' },
];
const tone = (s: number) => (s >= 85 ? '#22c55e' : s >= 70 ? '#f59e0b' : '#ef4444');
const toneName = (s: number): VisualTone => (s >= 85 ? 'good' : s >= 70 ? 'warn' : 'bad');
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

export default function FranchiseHQ() {
  const [filter, setFilter] = useState<'all' | 'good' | 'risk' | 'critical'>('all');
  const stores = STORES.filter((s) => filter === 'all' || (filter === 'good' ? s.score >= 85 : filter === 'risk' ? s.score >= 70 && s.score < 85 : s.score < 70));
  const avg = Math.round(STORES.reduce((a, s) => a + s.score, 0) / STORES.length);
  return (
    <div className="kv-page max-w-2xl mx-auto px-4 sm:px-6 pt-6 pb-28 md:pb-10">
      <GlowBackdrop tone={toneName(avg)} />
      <p className="text-[11px] font-bold tracking-[0.14em] uppercase" style={{ color: 'var(--navy)' }}>Franchise HQ · Demo data</p>
      <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text)' }}>Network overview</h1>
      <p className="text-sm mb-1" style={{ color: 'var(--text-muted)' }}>Across {STORES.length} cafés</p>
      <p className="text-xs mb-5" style={{ color: 'var(--text-faint)' }}>Preview with sample stores — live multi-site data arrives with Kaio Cloud. Your real records are not shown here.</p>

      <div className="grid grid-cols-3 gap-3 mb-6">
        <div className={`card kv-glass-card kv-glow-${toneName(avg)} p-4 flex items-center gap-3`}>
          <ComplianceRing pct={avg} tone={toneName(avg)} size={72} strokeWidth={13}>
            <span className="today-gauge-pct" style={{ fontSize: 17 }}>{avg}%</span>
          </ComplianceRing>
          <div><p className="text-sm font-bold" style={{ color: 'var(--text)' }}>Network</p><p className="text-xs" style={{ color: 'var(--text-muted)' }}>Compliance</p></div>
        </div>
        <div className="card kv-glass-card kv-glow-bad p-4">
          <p className="flex items-center gap-2 text-2xl font-bold" style={{ color: 'var(--text)' }}><AlertTriangle size={22} color="#ef4444" />{ALERTS.length}</p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Open alerts</p><p className="text-xs font-semibold" style={{ color: '#ef4444' }}>1 critical</p>
        </div>
        <div className="card kv-glass-card kv-glow-teal p-4">
          <p className="flex items-center gap-2 text-2xl font-bold" style={{ color: 'var(--text)' }}><Store size={22} />{STORES.length}</p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Café stores</p><p className="text-xs font-semibold" style={{ color: 'var(--navy)' }}>2 need attention</p>
        </div>
      </div>

      <h2 className="text-base font-bold mb-3" style={{ color: 'var(--text)' }}>● Alerts — Missed checks</h2>
      <div className="flex flex-col gap-2 mb-6">
        {ALERTS.map((a) => (
          <div key={a.title} className={`card kv-glass-card ${a.cls === 'badge-danger' ? 'kv-glow-bad' : 'kv-glow-warn'} p-4 flex items-center gap-3`}>
            <span className="task-card-icon" style={{ background: 'var(--kaio-danger-bg)', color: 'var(--kaio-danger-text)' }}><a.icon size={20} /></span>
            <div className="flex-1 min-w-0"><p className="text-sm font-bold" style={{ color: 'var(--text)' }}>{a.title}</p><p className="text-xs" style={{ color: 'var(--text-muted)' }}>{a.sub}</p></div>
            <div className="text-right"><span className={`status-badge ${a.cls}`}>{a.tag}</span><p className="text-[11px] mt-1" style={{ color: 'var(--text-faint)' }}>{a.ago}</p></div>
          </div>
        ))}
      </div>

      <h2 className="text-base font-bold mb-3" style={{ color: 'var(--text)' }}>Café stores</h2>
      <div className="filter-tabs mb-3">
        {([['all', 'All'], ['good', '● Compliant'], ['risk', '● At risk'], ['critical', '● Critical']] as const).map(([id, label]) => (
          <button key={id} onClick={() => setFilter(id)} className={`filter-tab ${filter === id ? 'active' : ''}`}>{label}</button>
        ))}
      </div>
      <div className="flex flex-col gap-3">
        {stores.map((s, i) => (
          <div key={s.name} className={`card kv-glass-card kv-glow-${toneName(s.score)} p-4`}>
            <div className="flex items-start gap-3">
              <div className="relative overflow-hidden rounded-2xl shrink-0" style={{ width: 72, aspectRatio: '1 / 1' }}>
                <img src={storePhotos[i % storePhotos.length].src} alt={`${s.name}: ${storePhotos[i % storePhotos.length].alt}`}
                  loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
                <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, transparent 60%, rgba(6, 42, 52, 0.35))' }} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[15px] font-bold truncate" style={{ color: 'var(--text)' }}>{s.name}</p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{s.area} · <span style={{ color: s.trend.startsWith('+') ? '#22c55e' : '#ef4444' }}>{s.trend}</span></p>
                <Sparkline points={storeTrendPoints(s.score, s.trend)} tone={toneName(s.score)} width={112} height={30} />
              </div>
              <div className="text-center px-3 py-1.5 rounded-xl" style={{ background: tone(s.score), color: '#fff', boxShadow: `0 6px 18px ${tone(s.score)}55` }}>
                <p className="text-lg font-extrabold leading-none">{s.score}</p><p className="text-[9px] font-bold tracking-wider">SCORE</p>
              </div>
            </div>
            <div className="flex justify-between text-xs mt-3 mb-1"><span style={{ color: 'var(--navy)' }}>Verifier readiness</span><span className="font-bold" style={{ color: 'var(--text)' }}>{s.readiness}%</span></div>
            <div className="today-progress-track"><div className="today-progress-fill" style={{ width: `${s.readiness}%`, background: tone(s.score) }} /></div>
            <p className="flex items-center gap-1 text-xs mt-3" style={{ color: 'var(--text-muted)' }}>Verifier: {s.verifier}<ChevronRight size={14} className="ml-auto" /></p>
          </div>
        ))}
        {stores.length === 0 && (
          <div className="flex flex-col items-center">
            <EmptyStateScene variant="chart" size={120} />
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No stores in this group.</p>
          </div>
        )}
      </div>
    </div>
  );
}
