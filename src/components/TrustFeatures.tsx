import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { ArrowRight, Check, Delete, Mic, Plus, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import { load, save, loadStr, saveStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import type { Tab } from '../lib/nav';
import {
  hasPinFor, isValidPin, listStaffPins, pinToggleOn, pinsEnabled, removeStaffPin,
  setPinsEnabled, setStaffPin, staffOptions, unsignedSignOff, verifyStaffPin, type SignOff,
} from '../lib/pinAuth';
import { auditModuleLabel, filterAuditTrail, listAuditTrail } from '../lib/auditTrail';
import { carouselValues, isInRange, saveGridEntries } from '../lib/chillerGrid';
import { searchModules, type SearchHit } from '../lib/search';
import { listenOnce, parseVoiceTemp, speechSupported } from '../lib/voiceTemp';
import { analyseTrends } from '../lib/trends';
import {
  CATEGORY_LABELS, expiryAlerts, expiryInfo, loadCertificates, saveCertificates,
  type Certificate, type CertificateCategory,
} from '../lib/expiry';
import { gatherVerifierScore } from '../lib/verifierScore';
import {
  addClosedRange, isClosedDay, loadClosedRanges, removeClosedRange, reopenDate,
} from '../lib/closedDays';
import { setCorrective } from '../lib/guidedFlow';
import { appendAudit } from '../lib/auditTrail';

const btnPrimary = {
  background: 'var(--navy)', color: 'var(--btn-primary-text)',
} as const;

export function OverlayShell({ title, onClose, children }: {
  title: string; onClose: () => void; children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[300] overflow-y-auto" style={{ background: 'var(--bg)' }}>
      <div className="max-w-lg mx-auto px-4 py-5 pb-24" style={{ paddingTop: 'max(20px, env(safe-area-inset-top))' }}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold" style={{ color: 'var(--navy)' }}>{title}</h2>
          <button onClick={onClose} className="p-2 rounded-xl" style={{ color: 'var(--text-faint)' }} aria-label={`Close ${title}`}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function PinSignOff({ recorder, onSigned }: {
  recorder: string; onSigned: (s: SignOff) => void;
}) {
  const staff = staffOptions(recorder).filter((s) => hasPinFor(s.id));
  const [staffId, setStaffId] = useState(staff[0]?.id ?? '');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const chosen = staff.find((s) => s.id === staffId) ?? staff[0];

  async function tryPin(next: string) {
    setPin(next);
    if (next.length < 4 || !chosen) return;
    if (await verifyStaffPin(chosen.id, next)) {
      onSigned({ staffName: chosen.name, signed: true, signedAt: new Date().toISOString() });
    } else {
      setError('Wrong PIN — try again');
      setPin('');
    }
  }

  return (
    <div className="card rounded-2xl p-5 shadow-sm">
      <p className="flex items-center gap-2 text-base font-bold mb-3" style={{ color: 'var(--text)' }}>
        <ShieldCheck size={18} style={{ color: 'var(--navy)' }} /> PIN sign-off
      </p>
      <div className="flex flex-wrap gap-2 mb-4">
        {staff.map((s) => (
          <button key={s.id} onClick={() => { setStaffId(s.id); setPin(''); setError(''); }}
            className="text-sm font-semibold px-3 py-2.5 rounded-xl border"
            style={chosen?.id === s.id
              ? { background: 'var(--navy)', color: 'var(--btn-primary-text)', borderColor: 'var(--navy)' }
              : { background: 'var(--bg-card)', color: 'var(--text)', borderColor: 'var(--border)' }}>
            {s.name}
          </button>
        ))}
      </div>
      <p className="text-center text-3xl tracking-[12px] font-bold mb-4" style={{ color: 'var(--navy)' }}>
        {'●'.repeat(pin.length)}{'○'.repeat(4 - pin.length)}
      </p>
      {error && <p className="text-center text-sm font-semibold mb-3" style={{ color: '#ef4444' }}>{error}</p>}
      <div className="grid grid-cols-3 gap-2 max-w-[260px] mx-auto">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k) => (
          <button key={k || 'blank'} disabled={!k}
            onClick={() => tryPin(k === 'del' ? pin.slice(0, -1) : (pin + k).slice(0, 4))}
            className="py-4 rounded-xl text-xl font-bold active:scale-[0.96] transition-all disabled:opacity-0"
            style={{ background: 'var(--bg-alt)', color: 'var(--text)' }}>
            {k === 'del' ? <Delete size={20} className="mx-auto" /> : k}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SearchBoxOld({ onPick }: { onPick: (hit: SearchHit) => void }) {
  const [q, setQ] = useState('');
  const hits = searchModules(q);
  return (
    <div className="mb-4">
      <div className="card rounded-2xl shadow-sm flex items-center gap-2 px-4">
        <Search size={18} style={{ color: 'var(--text-faint)' }} />
        <input value={q} onChange={(e) => setQ(e.target.value)}
          className="flex-1 min-h-[52px] bg-transparent outline-none text-sm font-medium"
          style={{ color: 'var(--text)' }} placeholder="Search — try “chiller”, “sick”, “pin”…" />
        {q && <button onClick={() => setQ('')} aria-label="Clear search"><X size={16} style={{ color: 'var(--text-faint)' }} /></button>}
      </div>
      {hits.length > 0 && (
        <div className="card rounded-2xl shadow-sm mt-2 divide-y" style={{ borderColor: 'var(--border)' }}>
          {hits.map((h) => (
            <button key={h.id} onClick={() => onPick(h)}
              className="w-full flex items-center gap-3 p-3.5 text-left active:scale-[0.99] transition-all">
              <span className="flex-1">
                <span className="block text-sm font-bold" style={{ color: 'var(--text)' }}>{h.label}</span>
                <span className="block text-xs" style={{ color: 'var(--text-faint)' }}>{h.desc}</span>
              </span>
              <ArrowRight size={14} style={{ color: 'var(--text-faint)' }} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const DEFAULT_UNITS: Unit[] = [
  { id: '1', name: 'Fridge 1', minTemp: 0, maxTemp: 5 },
  { id: '2', name: 'Fridge 2', minTemp: 0, maxTemp: 5 },
];

function loadUnits(): Unit[] {
  const u = load<Unit[]>(STORAGE_KEYS.tempUnits, DEFAULT_UNITS);
  return (u.length ? u : DEFAULT_UNITS).map((x) => ({
    id: x.id, name: x.name, minTemp: x.minTemp ?? 0, maxTemp: x.maxTemp ?? 5,
  }));
}

export function ChillerGridScreen({ recorder, onClose }: { recorder: string; onClose: () => void }) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const units = useMemo(() => loadUnits(), []);
  const [values, setValues] = useState<Record<string, number | null>>(() => {
    const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
    const init: Record<string, number | null> = {};
    for (const u of units) {
      const r = records.find((x) => x.unitId === u.id && x.date === today && x.temperature);
      init[u.id] = r ? parseFloat(r.temperature) : null;
    }
    return init;
  });
  const [signOff, setSignOff] = useState<SignOff | null>(null);
  const [failed, setFailed] = useState<{ unit: Unit; temperature: number }[]>([]);
  const [correctiveText, setCorrectiveText] = useState('');
  const [doneMsg, setDoneMsg] = useState('');
  const [voiceMsg, setVoiceMsg] = useState('');
  const [listening, setListening] = useState(false);

  function doSave(so: SignOff) {
    const entries = units
      .filter((u) => values[u.id] != null)
      .map((u) => ({ unit: u, temperature: values[u.id] as number }));
    const result = saveGridEntries(entries, today, so);
    if (result.failed.length) {
      setFailed(result.failed);
      setDoneMsg('');
    } else {
      setDoneMsg(`Saved ${result.saved.length} temperature${result.saved.length === 1 ? '' : 's'}${so.signed ? ` — signed by ${so.staffName}` : ''}`);
    }
  }

  function saveAll() {
    if (pinsEnabled() && !signOff) return; // sign-off card shown below
    doSave(signOff ?? unsignedSignOff(recorder));
  }

  function saveCorrective() {
    const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
    let next = records;
    for (const f of failed) {
      next = setCorrective(next, f.unit.id, today, correctiveText.trim() || 'Corrective action recorded');
      appendAudit(signOff ?? unsignedSignOff(recorder), 'corrective', `${f.unit.id}-${today}`, 'create',
        `${f.unit.name}: ${f.temperature}°C — ${correctiveText.trim() || 'Corrective action recorded'}`);
    }
    save(STORAGE_KEYS.tempRecords, next);
    setDoneMsg('Saved with corrective action');
    setFailed([]);
  }

  function voice() {
    if (!speechSupported()) {
      setVoiceMsg('Voice needs Chrome/Android — tap the temperatures instead.');
      return;
    }
    setListening(true);
    setVoiceMsg('Listening… say “Main fridge 3.2”');
    listenOnce(
      (transcript) => {
        setListening(false);
        const parsed = parseVoiceTemp(transcript, units);
        if (parsed.unit && parsed.temperature != null) {
          setValues((v) => ({ ...v, [parsed.unit!.id]: parsed.temperature }));
          setVoiceMsg(`Heard: ${parsed.unit.name} ${parsed.temperature}°C — check, then Save all`);
        } else {
          setVoiceMsg(`Heard “${transcript}” — couldn't match a fridge and temperature.`);
        }
      },
      () => { setListening(false); setVoiceMsg('Didn\'t hear that — try again or tap.'); },
    );
  }

  return (
    <OverlayShell title="Chiller grid — all fridges" onClose={onClose}>
      <button onClick={voice} disabled={listening}
        className="w-full flex items-center justify-center gap-2 text-sm font-bold px-4 py-3.5 rounded-2xl mb-3 active:scale-[0.98] transition-all disabled:opacity-50"
        style={{ background: 'var(--bg-alt)', color: 'var(--navy)' }}>
        <Mic size={18} /> {listening ? 'Listening…' : 'Voice: say fridge + temperature'}
      </button>
      {voiceMsg && <p className="text-sm font-semibold mb-3" style={{ color: 'var(--text-muted)' }}>{voiceMsg}</p>}

      <div className="space-y-3 mb-4">
        {units.map((u) => {
          const v = values[u.id];
          const out = v != null && !isInRange(v, u);
          return (
            <div key={u.id} className="card rounded-2xl p-4 shadow-sm"
              style={out ? { borderLeft: '4px solid #ef4444' } : {}}>
              <div className="flex items-baseline justify-between mb-2">
                <p className="text-base font-bold" style={{ color: 'var(--text)' }}>{u.name}</p>
                <p className="text-xs" style={{ color: 'var(--text-faint)' }}>
                  {u.minTemp}° to {u.maxTemp}°{v != null ? ` · ${v}°C` : ''}
                </p>
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {carouselValues(u).map((t) => {
                  const selected = v === t;
                  const tOut = !isInRange(t, u);
                  return (
                    <button key={t} onClick={() => setValues((prev) => ({ ...prev, [u.id]: t }))}
                      className="shrink-0 px-3.5 py-3 rounded-xl text-base font-bold active:scale-[0.95] transition-all"
                      style={{
                        background: selected ? (tOut ? '#ef4444' : 'var(--navy)') : 'var(--bg-alt)',
                        color: selected ? 'white' : tOut ? '#ef4444' : 'var(--text)',
                        border: t === u.maxTemp ? '2px solid #fbbf24' : '1px solid transparent',
                      }}>
                      {t}°
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {failed.length > 0 ? (
        <div className="card rounded-2xl p-4 shadow-sm" style={{ borderLeft: '4px solid #ef4444' }}>
          <p className="text-sm font-bold mb-2" style={{ color: '#ef4444' }}>
            Out of range: {failed.map((f) => `${f.unit.name} ${f.temperature}°C`).join(', ')}
          </p>
          <textarea value={correctiveText} onChange={(e) => setCorrectiveText(e.target.value)}
            className="glass-input w-full px-4 py-3 rounded-xl text-sm mb-3" rows={2}
            placeholder="Corrective action taken…" />
          <button onClick={saveCorrective} className="w-full text-sm font-bold px-4 py-3.5 rounded-xl" style={btnPrimary}>
            Save corrective action
          </button>
        </div>
      ) : pinsEnabled() && !signOff ? (
        <PinSignOff recorder={recorder} onSigned={(so) => { setSignOff(so); doSave(so); }} />
      ) : (
        <button onClick={saveAll}
          className="w-full text-base font-bold px-6 py-4 rounded-2xl active:scale-[0.98] transition-all" style={btnPrimary}>
          Save all
        </button>
      )}
      {doneMsg && <p className="text-center text-sm font-bold mt-3" style={{ color: '#22c55e' }}>✓ {doneMsg}</p>}
    </OverlayShell>
  );
}

export function HomeAlerts({ onTrust, onGuided }: { onTrust: () => void; onGuided: () => void }) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const units = useMemo(() => loadUnits(), []);
  const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
  const trends = analyseTrends(units, records, today);
  const certAlerts = expiryAlerts(loadCertificates(), today);
  const closed = isClosedDay(today, loadClosedRanges());
  const score = gatherVerifierScore(today);

  return (
    <div className="space-y-2 mb-4">
      {closed && (
        <div className="card rounded-2xl p-3.5 shadow-sm" style={{ borderLeft: '3px solid var(--navy)' }}>
          <p className="text-sm font-bold" style={{ color: 'var(--text)' }}>Closed today — checks paused</p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Today won't count as missed. Manage in Trust &amp; verifier.</p>
        </div>
      )}
      {trends.map((t) => (
        <button key={t.unitId} onClick={onGuided}
          className="w-full card rounded-2xl p-3.5 shadow-sm text-left active:scale-[0.98] transition-all"
          style={{ borderLeft: `3px solid ${t.severity === 'bad' ? '#ef4444' : '#f59e0b'}` }}>
          <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>{t.message}</p>
        </button>
      ))}
      {certAlerts.map((a) => (
        <button key={a.cert.id} onClick={onTrust}
          className="w-full card rounded-2xl p-3.5 shadow-sm text-left active:scale-[0.98] transition-all"
          style={{ borderLeft: `3px solid ${a.state === 'expired' ? '#ef4444' : '#f59e0b'}` }}>
          <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>
            {a.cert.name} {a.state === 'expired' ? `expired ${Math.abs(a.daysLeft)}d ago` : `expires in ${a.daysLeft}d`}
          </p>
        </button>
      ))}
      <button onClick={onTrust}
        className="w-full card rounded-2xl p-3.5 shadow-sm flex items-center gap-3 text-left active:scale-[0.98] transition-all">
        <span className="text-2xl font-bold" style={{ color: score.score >= 75 ? '#22c55e' : score.score >= 50 ? '#f59e0b' : '#ef4444' }}>
          {score.score}
        </span>
        <span className="flex-1">
          <span className="block text-sm font-bold" style={{ color: 'var(--text)' }}>Verifier readiness — {score.label}</span>
          <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>
            {score.fixes[0]?.message ?? 'No fixes needed'}
          </span>
        </span>
        <ArrowRight size={14} style={{ color: 'var(--text-faint)' }} />
      </button>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="card rounded-2xl p-4 shadow-sm mb-4">
      <p className="text-[11px] font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--gold)' }}>{title}</p>
      {children}
    </div>
  );
}

export function TrustCentre({ recorder, onClose, go }: {
  recorder: string; onClose: () => void; go: (t: Tab) => void;
}) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const [, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);
  const score = gatherVerifierScore(today);
  const staff = staffOptions(recorder);
  const [pinDraft, setPinDraft] = useState<Record<string, string>>({});
  const [certs, setCerts] = useState<Certificate[]>(() => loadCertificates());
  const [certName, setCertName] = useState('');
  const [certHolder, setCertHolder] = useState('');
  const [certDate, setCertDate] = useState('');
  const [certCat, setCertCat] = useState<CertificateCategory>('supplier');
  const [auditQuery, setAuditQuery] = useState('');
  const [auditModule, setAuditModule] = useState('all');
  const [signedOnly, setSignedOnly] = useState(false);
  const [showAllAudit, setShowAllAudit] = useState(false);
  const [closedFrom, setClosedFrom] = useState(today);
  const [closedTo, setClosedTo] = useState(today);
  const [closedNote, setClosedNote] = useState('');
  const [venueName, setVenueName] = useState(() => loadStr(STORAGE_KEYS.venueTitle));
  const [venueSetup, setVenueSetup] = useState(() => load('kaio-venue-setup-v1', {
    businessType: '', openingDays: '', processes: '',
  }));
  const [packMsg, setPackMsg] = useState('');
  const ranges = loadClosedRanges();
  const audit = filterAuditTrail(listAuditTrail(), {
    module: auditModule, query: auditQuery, signedOnly,
  });

  return (
    <OverlayShell title="Trust & verifier" onClose={onClose}>
      <Section title={`Verifier readiness — ${score.score}/100 · ${score.label}`}>
        <div className="space-y-2 mb-3">
          {score.components.map((c) => (
            <div key={c.id}>
              <div className="flex justify-between text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                <span>{c.label}</span><span>{c.earned}/{c.max}</span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg-alt)' }}>
                <div className="h-full" style={{ width: `${(c.earned / c.max) * 100}%`, background: 'var(--navy)' }} />
              </div>
            </div>
          ))}
        </div>
        {score.fixes.length === 0
          ? <p className="text-sm font-semibold" style={{ color: '#22c55e' }}>✓ No fixes needed</p>
          : score.fixes.map((f) => (
            <button key={f.id} onClick={() => { if (f.tab && f.tab !== 'trust') { go(f.tab); onClose(); } }}
              className="w-full text-left text-sm py-2 flex justify-between gap-3" style={{ color: 'var(--text)' }}>
              <span>{f.message}</span>
              <span className="font-bold shrink-0" style={{ color: 'var(--navy)' }}>+{f.points}</span>
            </button>
          ))}
        <p className="text-[11px] mt-2" style={{ color: 'var(--text-faint)' }}>
          Estimate from records on this device only. Closed days are excluded.
        </p>
      </Section>

      <Section title="Venue setup">
        <div className="space-y-2">
          <input value={venueName} placeholder="Business name"
            onChange={(e) => { setVenueName(e.target.value); saveStr(STORAGE_KEYS.venueTitle, e.target.value); }}
            className="glass-input w-full min-h-[44px] px-3 rounded-xl text-sm" />
          <input value={venueSetup.businessType} placeholder="Business type (e.g. café, bakery, food truck)"
            onChange={(e) => { const v = { ...venueSetup, businessType: e.target.value }; setVenueSetup(v); save('kaio-venue-setup-v1', v); }}
            className="glass-input w-full min-h-[44px] px-3 rounded-xl text-sm" />
          <input value={venueSetup.openingDays} placeholder="Opening days (e.g. Mon–Sat)"
            onChange={(e) => { const v = { ...venueSetup, openingDays: e.target.value }; setVenueSetup(v); save('kaio-venue-setup-v1', v); }}
            className="glass-input w-full min-h-[44px] px-3 rounded-xl text-sm" />
          <textarea value={venueSetup.processes} placeholder="Processes (e.g. cooking poultry, cooling, reheating)"
            onChange={(e) => { const v = { ...venueSetup, processes: e.target.value }; setVenueSetup(v); save('kaio-venue-setup-v1', v); }}
            className="glass-input w-full px-3 py-3 rounded-xl text-sm" rows={2} />
        </div>
        <p className="text-[11px] mt-2" style={{ color: 'var(--text-faint)' }}>
          Saved on this device and shown on the audit home and verification pack.
        </p>
      </Section>

      <Section title="Verification pack — full records">
        <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
          PDF with full record detail per section: temperatures, diary, cleaning,
          corrective actions, certificates, closed days and audit trail.
        </p>
        <button
          onClick={async () => {
            setPackMsg('Building pack…');
            try {
              const { downloadVerificationPack } = await import('../lib/verificationPack');
              await downloadVerificationPack();
              setPackMsg('Verification pack downloaded');
            } catch {
              setPackMsg('Could not build pack — try Backup & Export instead');
            }
          }}
          className="w-full text-sm font-bold px-4 py-3.5 rounded-xl" style={btnPrimary}>
          Download verification pack (PDF)
        </button>
        {packMsg && <p className="text-sm font-semibold mt-2" style={{ color: 'var(--text-muted)' }}>{packMsg}</p>}
      </Section>

      <Section title="PIN sign-off">
        <label className="flex items-center justify-between text-sm font-semibold mb-3" style={{ color: 'var(--text)' }}>
          Require PIN when recording
          <input type="checkbox" checked={pinToggleOn()}
            onChange={(e) => { setPinsEnabled(e.target.checked); refresh(); }} className="w-5 h-5" />
        </label>
        {staff.length === 0 && (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Add staff in the Staff section (or set your name) first.
          </p>
        )}
        <div className="space-y-2">
          {staff.map((s) => (
            <div key={s.id} className="flex items-center gap-2">
              <span className="flex-1 text-sm font-semibold" style={{ color: 'var(--text)' }}>
                {s.name}{hasPinFor(s.id) ? ' · PIN set' : ''}
              </span>
              <input type="password" inputMode="numeric" maxLength={4} placeholder="4-digit PIN"
                value={pinDraft[s.id] ?? ''}
                onChange={(e) => setPinDraft({ ...pinDraft, [s.id]: e.target.value.replace(/\D/g, '') })}
                className="glass-input w-28 min-h-[44px] px-3 rounded-xl text-sm" />
              <button
                onClick={async () => {
                  if (isValidPin(pinDraft[s.id] ?? '')) {
                    await setStaffPin(s.id, s.name, pinDraft[s.id]);
                    setPinDraft({ ...pinDraft, [s.id]: '' });
                    refresh();
                  }
                }}
                className="text-sm font-bold px-3 py-2.5 rounded-xl" style={btnPrimary}>
                Set
              </button>
              {hasPinFor(s.id) && (
                <button onClick={() => { removeStaffPin(s.id); refresh(); }} aria-label={`Remove PIN for ${s.name}`}>
                  <Trash2 size={16} style={{ color: '#ef4444' }} />
                </button>
              )}
            </div>
          ))}
        </div>
        <p className="text-[11px] mt-3" style={{ color: 'var(--text-faint)' }}>
          PINs are stored only as salted hashes. Local attribution on a shared device, not server authentication.
          {listStaffPins().length > 0 && pinsEnabled() ? ' Currently enforced.' : ''}
        </p>
      </Section>

      <Section title="Certificates & expiry">
        <div className="space-y-2 mb-3">
          {certs.map((c) => {
            const info = expiryInfo(c, today);
            return (
              <div key={c.id} className="flex items-center gap-2 text-sm">
                <span className="flex-1" style={{ color: 'var(--text)' }}>
                  <strong>{c.name}</strong>
                  <span style={{ color: 'var(--text-faint)' }}> · {CATEGORY_LABELS[c.category]}{c.holder ? ` · ${c.holder}` : ''} · expires {c.expiryDate}</span>
                </span>
                <span className="font-bold" style={{ color: info.state === 'expired' ? '#ef4444' : info.state === 'due-soon' ? '#f59e0b' : '#22c55e' }}>
                  {info.state === 'expired' ? `${Math.abs(info.daysLeft)}d ago` : `${info.daysLeft}d`}
                </span>
                <button onClick={() => {
                  const next = certs.filter((x) => x.id !== c.id);
                  setCerts(next); saveCertificates(next);
                }} aria-label={`Delete ${c.name}`}>
                  <Trash2 size={16} style={{ color: '#ef4444' }} />
                </button>
              </div>
            );
          })}
          {certs.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No certificates recorded yet.</p>}
        </div>
        <div className="space-y-2">
          <input value={certName} onChange={(e) => setCertName(e.target.value)} placeholder="Certificate name"
            className="glass-input w-full min-h-[44px] px-3 rounded-xl text-sm" />
          <input value={certHolder} onChange={(e) => setCertHolder(e.target.value)} placeholder="Holder / supplier (optional)"
            className="glass-input w-full min-h-[44px] px-3 rounded-xl text-sm" />
          <div className="flex gap-2">
            <select value={certCat} onChange={(e) => setCertCat(e.target.value as CertificateCategory)}
              className="glass-input flex-1 min-h-[44px] px-3 rounded-xl text-sm">
              {(Object.keys(CATEGORY_LABELS) as CertificateCategory[]).map((k) => (
                <option key={k} value={k}>{CATEGORY_LABELS[k]}</option>
              ))}
            </select>
            <input type="date" value={certDate} onChange={(e) => setCertDate(e.target.value)}
              className="glass-input flex-1 min-h-[44px] px-3 rounded-xl text-sm" />
          </div>
          <button
            onClick={() => {
              if (!certName.trim() || !certDate) return;
              const next = [...certs, {
                id: crypto.randomUUID(), name: certName.trim(), holder: certHolder.trim() || undefined,
                category: certCat, expiryDate: certDate,
              }];
              setCerts(next); saveCertificates(next);
              setCertName(''); setCertHolder(''); setCertDate('');
            }}
            className="w-full flex items-center justify-center gap-2 text-sm font-bold px-4 py-3 rounded-xl" style={btnPrimary}>
            <Plus size={16} /> Add certificate
          </button>
        </div>
      </Section>

      <Section title="Closed days">
        {isClosedDay(today, ranges) ? (
          <button onClick={() => { reopenDate(today); refresh(); }}
            className="w-full text-sm font-bold px-4 py-3 rounded-xl mb-3" style={btnPrimary}>
            Closed today — tap to reopen today
          </button>
        ) : (
          <button onClick={() => { addClosedRange(today, today, 'Closed today'); refresh(); }}
            className="w-full text-sm font-bold px-4 py-3 rounded-xl mb-3"
            style={{ background: 'var(--bg-alt)', color: 'var(--navy)' }}>
            Mark venue closed today
          </button>
        )}
        <div className="space-y-2 mb-3">
          {ranges.map((r) => (
            <div key={r.id} className="flex items-center gap-2 text-sm" style={{ color: 'var(--text)' }}>
              <span className="flex-1">{r.from}{r.to !== r.from ? ` → ${r.to}` : ''}{r.note ? ` · ${r.note}` : ''}</span>
              <button onClick={() => { removeClosedRange(r.id); refresh(); }} aria-label="Remove closed range">
                <Trash2 size={16} style={{ color: '#ef4444' }} />
              </button>
            </div>
          ))}
        </div>
        <div className="flex gap-2 mb-2">
          <input type="date" value={closedFrom} onChange={(e) => setClosedFrom(e.target.value)}
            className="glass-input flex-1 min-h-[44px] px-3 rounded-xl text-sm" />
          <input type="date" value={closedTo} onChange={(e) => setClosedTo(e.target.value)}
            className="glass-input flex-1 min-h-[44px] px-3 rounded-xl text-sm" />
        </div>
        <input value={closedNote} onChange={(e) => setClosedNote(e.target.value)} placeholder="Reason (optional)"
          className="glass-input w-full min-h-[44px] px-3 rounded-xl text-sm mb-2" />
        <button onClick={() => { addClosedRange(closedFrom, closedTo, closedNote || undefined); setClosedNote(''); refresh(); }}
          className="w-full text-sm font-bold px-4 py-3 rounded-xl" style={btnPrimary}>
          Add closed days
        </button>
        <p className="text-[11px] mt-2" style={{ color: 'var(--text-faint)' }}>
          Closed days don't count as missed in the verifier score.
        </p>
      </Section>

      <Section title="Audit trail">
        <div className="flex gap-2 mb-3">
          <input value={auditQuery} onChange={(e) => setAuditQuery(e.target.value)} placeholder="Search unit, person…"
            className="glass-input flex-1 min-h-[44px] px-3 rounded-xl text-sm" />
          <select value={auditModule} onChange={(e) => setAuditModule(e.target.value)}
            className="glass-input min-h-[44px] px-3 rounded-xl text-sm">
            <option value="all">All</option>
            <option value="temps">Temperatures</option>
            <option value="corrective">Corrective</option>
            <option value="diary">Diary</option>
            <option value="cleaning">Cleaning</option>
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
          <input type="checkbox" checked={signedOnly} onChange={(e) => setSignedOnly(e.target.checked)} />
          PIN-signed only
        </label>
        <div className="space-y-2">
          {(showAllAudit ? audit : audit.slice(0, 20)).map((e) => (
            <div key={e.id} className="text-sm" style={{ color: 'var(--text)' }}>
              <p className="font-medium">{e.detail}</p>
              <p className="text-xs" style={{ color: 'var(--text-faint)' }}>
                {auditModuleLabel(e.module)} · {e.who}{e.signed ? ' · PIN-signed' : ''} · {format(new Date(e.at), 'd MMM, h:mma')}
              </p>
            </div>
          ))}
          {audit.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No audit entries yet.</p>}
        </div>
        {audit.length > 20 && !showAllAudit && (
          <button onClick={() => setShowAllAudit(true)} className="text-sm font-bold mt-3" style={{ color: 'var(--navy)' }}>
            Show all {audit.length}
          </button>
        )}
        <p className="text-[11px] mt-2 flex items-center gap-1" style={{ color: 'var(--text-faint)' }}>
          <Check size={12} /> Append-only on this device — edits add entries, they don't rewrite history.
        </p>
      </Section>
    </OverlayShell>
  );
}
