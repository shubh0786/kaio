import { useState } from 'react';
import { ShieldCheck, Trash2 } from 'lucide-react';
import { Card, SectionTitle } from './ui/Card';
import { Button } from './ui/Button';
import {
  hasPinFor, isValidPin, pinToggleOn, removeStaffPin, setPinsEnabled,
  setStaffPin, staffOptions,
} from '../lib/pinAuth';

/**
 * Settings card for optional PIN sign-off. PINs are stored only as salted
 * hashes; this is attribution on a shared device, not server security.
 */
export default function PinSettings({ recorder }: { recorder: string }) {
  const [enabled, setEnabled] = useState(() => pinToggleOn());
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [, force] = useState(0);
  const staff = staffOptions(recorder);

  const toggle = (on: boolean) => {
    setEnabled(on);
    setPinsEnabled(on);
  };

  const savePin = async (id: string, name: string) => {
    const pin = drafts[id] ?? '';
    if (!isValidPin(pin)) {
      setMsg(`PIN for ${name} must be exactly 4 digits.`);
      return;
    }
    await setStaffPin(id, name, pin);
    setDrafts((d) => ({ ...d, [id]: '' }));
    setMsg(`PIN saved for ${name}.`);
    force((n) => n + 1);
  };

  return (
    <section className="mb-6">
      <SectionTitle className="mb-3">PIN sign-off</SectionTitle>
      <Card size="lg">
        <div className="flex items-center gap-3 mb-3">
          <span className="record-card-icon" style={{ background: 'rgba(22,163,74,0.12)', color: 'var(--navy)' }}>
            <ShieldCheck size={18} />
          </span>
          <div className="flex-1">
            <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Require PIN to sign records</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Staff confirm temperature and corrective-action records with a 4-digit PIN.
              Optional — records keep working without it.
            </p>
          </div>
          <button
            type="button"
            onClick={() => toggle(!enabled)}
            className={`toggle ${enabled ? 'on' : ''}`}
            aria-pressed={enabled}
            aria-label="Require PIN sign-off"
          />
        </div>

        {staff.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Add staff in Staff training (or set your recorder name above) to give them PINs.
          </p>
        ) : (
          <div className="space-y-3">
            {staff.map((s) => (
              <div key={s.id} className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>{s.name}</p>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {hasPinFor(s.id) ? 'PIN set' : 'No PIN yet'}
                  </p>
                </div>
                <input
                  className="kinput"
                  style={{ width: 110 }}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="4-digit PIN"
                  aria-label={`New PIN for ${s.name}`}
                  value={drafts[s.id] ?? ''}
                  onChange={(e) => setDrafts((d) => ({ ...d, [s.id]: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                />
                <Button onClick={() => savePin(s.id, s.name)}>Save</Button>
                {hasPinFor(s.id) && (
                  <button
                    type="button"
                    aria-label={`Remove PIN for ${s.name}`}
                    onClick={() => { removeStaffPin(s.id); setMsg(`PIN removed for ${s.name}.`); force((n) => n + 1); }}
                    style={{ color: '#ef4444' }}
                  >
                    <Trash2 size={18} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {msg && <p className="text-sm mt-3" style={{ color: 'var(--text-muted)' }}>{msg}</p>}
        <p className="text-xs mt-3" style={{ color: 'var(--text-faint)' }}>
          PINs are stored only as salted hashes on this device. They show who signed a record,
          but they are not a login — anyone with the device could clear app data.
        </p>
      </Card>
    </section>
  );
}
