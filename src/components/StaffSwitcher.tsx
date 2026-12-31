import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, Lock, Users } from 'lucide-react';
import { load } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import {
  isCurrentRecorder, parseStaffList, recorderChipLabel, staffInitials,
  type SwitchableStaff,
} from '../lib/staffSwitcher';
import { appendAudit } from '../lib/auditTrail';
import { unsignedSignOff } from '../lib/pinAuth';
import { toast } from '../lib/toast';
import { useSheetA11y } from './useSheetA11y';

/**
 * 1-tap shift staff switcher (E2) for the header and sidebar.
 *
 * Shows who records will be attributed to and switches that person in
 * one tap from the café staff list (`cafe-staff-list`) — shift handover
 * on a shared tablet without digging through Settings.
 *
 * PIN safety: when a PIN session is live (`pinLockedName`), identity is
 * the PIN, not the recorder field. Tapping another person then locks to
 * the PIN pad (`onLockSwitch`) so they sign in as themselves — the
 * switcher never impersonates or promotes anyone.
 */
export default function StaffSwitcher({
  recorder,
  onSwitch,
  variant = 'header',
  pinLockedName = null,
  onLockSwitch,
}: {
  recorder: string;
  onSwitch: (name: string) => void;
  variant?: 'header' | 'sidebar' | 'bar';
  pinLockedName?: string | null;
  onLockSwitch?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [staff, setStaff] = useState<SwitchableStaff[]>(() =>
    parseStaffList(load<unknown>(STORAGE_KEYS.staffList, [])));
  const sheetProps = useSheetA11y(open, () => setOpen(false));

  const refresh = useCallback(() => {
    setStaff(parseStaffList(load<unknown>(STORAGE_KEYS.staffList, [])));
  }, []);

  // Staff added/edited in another tab (or the Staff module) show up
  // without a reload; also refresh every time the sheet opens.
  useEffect(() => {
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  const currentName = pinLockedName?.trim() || recorder;
  const openSheet = () => { refresh(); setOpen(true); };

  const pick = (person: SwitchableStaff) => {
    if (isCurrentRecorder(person, currentName)) { setOpen(false); return; }
    if (pinLockedName) {
      // Identity is PIN-bound: hand over by locking, never by renaming.
      setOpen(false);
      onLockSwitch?.();
      return;
    }
    const previous = recorder.trim();
    onSwitch(person.name);
    appendAudit(
      unsignedSignOff(person.name),
      'staff',
      person.id,
      'edit',
      `Shift recorder switched: ${previous || 'not set'} → ${person.name}`,
    );
    toast.success(`Recording as ${person.name}`);
    setOpen(false);
  };

  const chip = variant === 'sidebar' ? (
    <button
      type="button"
      onClick={openSheet}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`On shift: ${currentName.trim() || 'not set'}. Switch staff`}
      className="motion-tap w-full min-h-11 flex items-center gap-2.5 px-2 py-2 rounded-lg text-left"
      style={{ color: 'var(--text)' }}
    >
      <span
        aria-hidden="true"
        className="grid place-items-center w-8 h-8 rounded-full shrink-0 text-xs font-extrabold"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--navy)' }}
      >
        {staffInitials(currentName)}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
          On shift
        </span>
        <span className="block text-sm font-semibold truncate">
          {currentName.trim() || 'Who’s on?'}
        </span>
      </span>
      <ChevronDown size={16} aria-hidden="true" style={{ color: 'var(--text-muted)' }} />
    </button>
  ) : (
    <button
      type="button"
      onClick={openSheet}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`On shift: ${currentName.trim() || 'not set'}. Switch staff`}
      className="motion-tap motion-tap--sm flex items-center gap-1.5 min-h-11 shrink-0 rounded-full pl-1.5 pr-2.5 text-[13px] font-bold"
      style={{ color: 'var(--text)', background: 'var(--bg-card)', border: '1px solid var(--border)' }}
    >
      <span
        aria-hidden="true"
        className="grid place-items-center w-8 h-8 rounded-full shrink-0 text-[11px] font-extrabold"
        style={{ background: 'var(--bg-alt)', color: 'var(--navy)' }}
      >
        {staffInitials(currentName)}
      </span>
      <span className="max-w-[88px] truncate">{recorderChipLabel(currentName)}</span>
      <ChevronDown size={14} aria-hidden="true" style={{ color: 'var(--text-muted)' }} />
    </button>
  );

  return (
    <>
      {chip}
      {open && (
        <>
          <div className="sheet-overlay" onClick={() => setOpen(false)} aria-hidden />
          <div className="sheet" {...sheetProps} aria-label="Who is on shift?">
            <div className="sheet-handle" />
            <div className="p-5 space-y-3">
              <h3 className="text-lg font-semibold flex items-center gap-2" style={{ color: 'var(--text)' }}>
                <Users size={18} aria-hidden="true" /> Who’s on shift?
              </h3>
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                {pinLockedName
                  ? <>Signed in as <strong>{pinLockedName}</strong> with a PIN. Tap the next person to lock — they enter their own PIN, so records stay signed by the right person.</>
                  : 'Records will be attributed to the person you tap.'}
              </p>
              {staff.length === 0 ? (
                <p className="text-sm rounded-xl px-3 py-3" style={{ background: 'var(--bg-alt)', color: 'var(--text-muted)' }}>
                  No staff on the list yet. Add your team in the Staff module and they’ll appear here for one-tap switching.
                  {currentName.trim() && <> Currently recording as <strong>{currentName.trim()}</strong>.</>}
                </p>
              ) : (
                <div className="space-y-2 max-h-[55vh] overflow-y-auto">
                  {staff.map((person) => {
                    const current = isCurrentRecorder(person, currentName);
                    return (
                      <button
                        key={person.id}
                        type="button"
                        onClick={() => pick(person)}
                        aria-current={current ? 'true' : undefined}
                        aria-label={current
                          ? `${person.name} (currently on shift)`
                          : pinLockedName
                            ? `Lock and switch to ${person.name} (PIN required)`
                            : `Switch to ${person.name}`}
                        className="w-full min-h-[52px] flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all active:scale-[0.99]"
                        style={{
                          background: current ? 'var(--bg-alt)' : 'var(--bg-card)',
                          border: `1px solid ${current ? 'var(--navy)' : 'var(--border)'}`,
                          color: 'var(--text)',
                        }}
                      >
                        <span
                          aria-hidden="true"
                          className="grid place-items-center w-9 h-9 rounded-full shrink-0 text-xs font-extrabold"
                          style={{ background: 'var(--bg-alt)', color: 'var(--navy)' }}
                        >
                          {staffInitials(person.name)}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block font-semibold truncate">{person.name}</span>
                          {(person.position || person.isManager) && (
                            <span className="block text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                              {person.position || 'Manager'}
                            </span>
                          )}
                        </span>
                        {current
                          ? <Check size={18} aria-hidden="true" style={{ color: 'var(--navy)' }} />
                          : pinLockedName
                            ? <Lock size={16} aria-hidden="true" style={{ color: 'var(--text-muted)' }} />
                            : null}
                      </button>
                    );
                  })}
                </div>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="btn-outline w-full py-3 min-h-[44px] rounded-xl text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
