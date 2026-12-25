import { useEffect, useRef, useState } from 'react';
import { Building2, Store, ClipboardCheck, HardHat, ShieldCheck, ChevronDown, Eye, Lock } from 'lucide-react';
import {
  TEST_ROLES, roleMeta, roleHasPin, setRolePin, removeRolePin, verifyRolePin,
  type TestRole,
} from '../lib/testRole';
import { Card, SectionTitle } from './ui/Card';

const ROLE_ICONS: Record<TestRole, typeof Store> = {
  hq: Building2,
  owner: Store,
  manager: ClipboardCheck,
  staff: HardHat,
  verifier: ShieldCheck,
};

/**
 * Header avatar menu: "View as" role switcher for testing.
 * Local only — no accounts, no cloud. Switching asks for the
 * role's demo PIN only if one was set in Settings.
 */
export function RoleMenu({
  role,
  onSwitch,
  initials,
}: {
  role: TestRole;
  onSwitch: (role: TestRole) => void;
  initials: string;
}) {
  const [open, setOpen] = useState(false);
  const [pinFor, setPinFor] = useState<TestRole | null>(null);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const pick = (next: TestRole) => {
    if (next === role) { setOpen(false); return; }
    if (roleHasPin(next)) {
      setPinFor(next);
      setPin('');
      setPinError(false);
      return;
    }
    setOpen(false);
    onSwitch(next);
  };

  const submitPin = async () => {
    if (!pinFor) return;
    if (await verifyRolePin(pinFor, pin)) {
      const next = pinFor;
      setPinFor(null);
      setOpen(false);
      onSwitch(next);
    } else {
      setPinError(true);
    }
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`View as ${roleMeta(role).label} (testing) — switch role`}
        className="motion-tap flex items-center gap-1.5 rounded-full pl-1 pr-2 py-1"
        style={{ background: 'rgba(20,184,166,0.14)', border: '1px solid rgba(45,212,191,0.45)' }}
      >
        <span
          aria-hidden="true"
          className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0"
          style={{ background: 'linear-gradient(135deg,#0d9488,#0891b2)' }}
        >
          {initials}
        </span>
        <span className="text-[11px] font-bold" style={{ color: 'var(--text)' }}>{roleMeta(role).short}</span>
        <ChevronDown size={13} style={{ color: 'var(--text-muted)' }} />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="View as role (testing)"
          className="absolute right-0 mt-2 w-72 rounded-2xl p-2 z-50 motion-page-enter"
          style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-card)' }}
        >
          <p className="px-2 pt-1 pb-2 text-[11px] font-bold uppercase tracking-wide flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
            <Eye size={13} /> View as — testing only
          </p>
          {pinFor ? (
            <div className="px-2 pb-2">
              <p className="text-sm font-semibold mb-1" style={{ color: 'var(--text)' }}>
                {roleMeta(pinFor).label} PIN
              </p>
              <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Demo PIN set in Settings.</p>
              <input
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                inputMode="numeric"
                type="password"
                placeholder="4-digit PIN"
                className="kinput mb-2"
                autoFocus
                onKeyDown={(e) => { if (e.key === 'Enter') void submitPin(); }}
              />
              {pinError && <p className="text-xs mb-2" style={{ color: '#ef4444' }}>Wrong PIN — try again.</p>}
              <div className="flex gap-2">
                <button type="button" onClick={() => void submitPin()} className="motion-tap flex-1 rounded-xl py-2 text-sm font-bold text-white" style={{ background: 'linear-gradient(135deg,#0d9488,#0891b2)' }}>
                  Switch
                </button>
                <button type="button" onClick={() => setPinFor(null)} className="motion-tap flex-1 rounded-xl py-2 text-sm font-semibold" style={{ color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                  Back
                </button>
              </div>
            </div>
          ) : (
            TEST_ROLES.map((r) => {
              const Icon = ROLE_ICONS[r.id];
              const active = r.id === role;
              return (
                <button
                  key={r.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => pick(r.id)}
                  className="motion-tap w-full flex items-center gap-3 px-2 py-2.5 rounded-xl text-left"
                  style={active ? { background: 'rgba(20,184,166,0.14)' } : undefined}
                >
                  <span className="record-card-icon shrink-0" style={{ background: 'rgba(20,184,166,0.16)', color: '#2dd4bf' }}>
                    <Icon size={17} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold" style={{ color: 'var(--text)' }}>
                      {r.label}{active ? ' · current' : ''}
                    </span>
                    <span className="block text-xs truncate" style={{ color: 'var(--text-muted)' }}>{r.desc}</span>
                  </span>
                  {roleHasPin(r.id) && <Lock size={13} style={{ color: 'var(--text-faint)' }} />}
                </button>
              );
            })
          )}
          <p className="px-2 pt-2 pb-1 text-[11px]" style={{ color: 'var(--text-faint)' }}>
            Local preview only — real logins/roles arrive with Kaio Cloud.
          </p>
        </div>
      )}
    </div>
  );
}

/** Settings card: same switcher + optional demo PIN per role. */
export function RoleSwitcherCard({
  role,
  onSwitch,
}: {
  role: TestRole;
  onSwitch: (role: TestRole) => void;
}) {
  const [, setTick] = useState(0);
  const [pinDraft, setPinDraft] = useState<Partial<Record<TestRole, string>>>({});

  return (
    <section className="mb-6">
      <SectionTitle className="mb-3">View as — role testing</SectionTitle>
      <Card size="lg">
        <p className="text-sm mb-1" style={{ color: 'var(--text)' }}>
          Preview Kaio as each franchise role. Local only, no accounts — switch back anytime from the header avatar.
        </p>
        <p className="text-xs mb-4" style={{ color: 'var(--text-muted)' }}>
          Currently viewing as <strong>{roleMeta(role).label}</strong>. Optional demo PINs add realism when switching.
        </p>
        <div className="space-y-2">
          {TEST_ROLES.map((r) => {
            const Icon = ROLE_ICONS[r.id];
            const active = r.id === role;
            const hasPin = roleHasPin(r.id);
            return (
              <div key={r.id} className="rounded-2xl p-3" style={{ border: '1px solid var(--border)', background: active ? 'rgba(20,184,166,0.10)' : undefined }}>
                <div className="flex items-center gap-3">
                  <span className="record-card-icon shrink-0" style={{ background: 'rgba(20,184,166,0.16)', color: '#2dd4bf' }}>
                    <Icon size={17} />
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{r.label}</p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{r.desc}</p>
                  </div>
                  <button
                    type="button"
                    disabled={active}
                    onClick={() => onSwitch(r.id)}
                    className="motion-tap rounded-xl px-3 py-2 text-xs font-bold shrink-0"
                    style={active
                      ? { color: 'var(--text-faint)', border: '1px solid var(--border)' }
                      : { color: '#fff', background: 'linear-gradient(135deg,#0d9488,#0891b2)' }}
                  >
                    {active ? 'Viewing' : 'View as'}
                  </button>
                </div>
                <div className="flex items-center gap-2 mt-2 pl-12">
                  {hasPin ? (
                    <>
                      <span className="text-[11px] font-semibold flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                        <Lock size={11} /> Demo PIN set
                      </span>
                      <button type="button" className="text-[11px] underline" style={{ color: 'var(--text-muted)' }}
                        onClick={() => { removeRolePin(r.id); setTick((t) => t + 1); }}>
                        Remove
                      </button>
                    </>
                  ) : (
                    <>
                      <input
                        value={pinDraft[r.id] ?? ''}
                        onChange={(e) => setPinDraft((d) => ({ ...d, [r.id]: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                        inputMode="numeric"
                        type="password"
                        placeholder="Optional PIN"
                        aria-label={`Optional demo PIN for ${r.label}`}
                        className="kinput"
                        style={{ maxWidth: 130, padding: '6px 10px', fontSize: 12 }}
                      />
                      <button type="button" className="text-[11px] font-semibold underline" style={{ color: '#2dd4bf' }}
                        onClick={async () => {
                          if (await setRolePin(r.id, pinDraft[r.id] ?? '')) {
                            setPinDraft((d) => ({ ...d, [r.id]: '' }));
                            setTick((t) => t + 1);
                          }
                        }}>
                        Set PIN
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </section>
  );
}
