import { useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { Check, ChevronLeft, Mic, Play, SkipForward, X } from 'lucide-react';
import { load, save } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import {
  buildGuidedQueue, isOutOfRange, loggedToday, setCorrective, summarise,
  tempTapValues, upsertTempRecord, type GuidedStep,
} from '../lib/guidedFlow';
import { pinsEnabled, unsignedSignOff, type SignOff } from '../lib/pinAuth';
import { appendAudit } from '../lib/auditTrail';
import { isClosedDay, loadClosedRanges } from '../lib/closedDays';
import { listenOnce, parseVoiceTemp, speechSupported } from '../lib/voiceTemp';
import { PinSignOff } from './TrustFeatures';

const DEFAULT_UNITS: Unit[] = [
  { id: '1', name: 'Fridge 1', minTemp: 0, maxTemp: 5 },
  { id: '2', name: 'Fridge 2', minTemp: 0, maxTemp: 5 },
];

interface DiaryEntryLike {
  openingChecks?: boolean[];
  closingChecks?: boolean[];
  recorder?: string;
  [k: string]: unknown;
}
interface CleaningEntryLike { id: string; date: string; task: string; cleanedBy: string }

type Result = { step: GuidedStep; status: 'done' | 'skipped'; outOfRange?: boolean; label: string };

const CORRECTIVE_CHIPS = [
  'Moved food to another fridge', 'Adjusted thermostat', 'Called technician',
  'Threw food away', 'Re-checking in 30 minutes',
];

export default function GuidedChecks({ recorder, onClose }: { recorder: string; onClose: () => void }) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const [units] = useState<Unit[]>(() => {
    const u = load<Unit[]>(STORAGE_KEYS.tempUnits, DEFAULT_UNITS);
    return (u.length ? u : DEFAULT_UNITS).map((x) => ({
      id: x.id, name: x.name, minTemp: x.minTemp ?? 0, maxTemp: x.maxTemp ?? 5,
    }));
  });
  const [phase, setPhase] = useState<'start' | 'pin' | 'run' | 'corrective' | 'done'>('start');
  const [signOff, setSignOff] = useState<SignOff | null>(null);
  const [voiceMsg, setVoiceMsg] = useState('');
  const [recheck, setRecheck] = useState(false);
  const [queue, setQueue] = useState<GuidedStep[]>([]);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [savedFlash, setSavedFlash] = useState('');
  const [exact, setExact] = useState('');
  const [correctiveText, setCorrectiveText] = useState('');
  const [pendingTemp, setPendingTemp] = useState<{ unit: Unit; temp: number } | null>(null);
  const startedAt = useRef(0);
  const [elapsed, setElapsed] = useState(0);

  const diary = load<Record<string, DiaryEntryLike>>(STORAGE_KEYS.diaryChecks, {});
  const todayDiary = diary[today];
  const openingDone = !!todayDiary?.openingChecks?.length && todayDiary.openingChecks.every(Boolean);
  const closingDone = !!todayDiary?.closingChecks?.length && todayDiary.closingChecks.every(Boolean);
  const cleaning = load<CleaningEntryLike[]>(STORAGE_KEYS.cleaningLog, []);
  const cleaningDoneToday = cleaning.some((c) => c.date === today);
  const recordsNow = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
  const alreadyLogged = units.filter((u) => loggedToday(recordsNow, u.id, today));

  const previewQueue = useMemo(() => buildGuidedQueue({
    units, records: recordsNow, today, hour: new Date().getHours(),
    openingDone, closingDone, cleaningDoneToday, recheck,
  }), [units, today, openingDone, closingDone, cleaningDoneToday, recheck]); // eslint-disable-line react-hooks/exhaustive-deps

  const step = queue[index];
  const summary = summarise(results);

  function start() {
    if (pinsEnabled() && !signOff) { setPhase('pin'); return; }
    setQueue(previewQueue);
    setIndex(0);
    setResults([]);
    startedAt.current = Date.now();
    setPhase(previewQueue.length ? 'run' : 'done');
  }

  function advance(result: Result) {
    const next = [...results, result];
    setResults(next);
    setExact('');
    if (index + 1 >= queue.length) {
      setElapsed(Math.round((Date.now() - startedAt.current) / 1000)); // eslint-disable-line react-hooks/purity -- event handler timing
      setPhase('done');
    } else {
      setIndex(index + 1);
      setPhase('run');
    }
  }

  function saveTemp(unit: Unit, temp: number) {
    const so = signOff ?? unsignedSignOff(recorder);
    const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
    const existing = records.find((r) => r.unitId === unit.id && r.date === today);
    const next = upsertTempRecord(records, unit.id, today, String(temp)).map((r) =>
      r.unitId === unit.id && r.date === today
        ? { ...r, recorder: so.staffName || undefined, signed: so.signed, signedAt: so.signedAt }
        : r);
    save(STORAGE_KEYS.tempRecords, next);
    appendAudit(so, 'temps', `${unit.id}-${today}`, existing?.temperature ? 'edit' : 'create',
      existing?.temperature
        ? `${unit.name}: ${existing.temperature}°C → ${temp}°C (guided checks)`
        : `${unit.name}: ${temp}°C recorded (guided checks)`);
    const out = isOutOfRange(unit, temp);
    if (out) {
      setPendingTemp({ unit, temp });
      setCorrectiveText('');
      setPhase('corrective');
      return;
    }
    setSavedFlash(`${unit.name} ${temp}°C saved`);
    setTimeout(() => setSavedFlash(''), 900);
    advance({ step: { kind: 'temp', unit }, status: 'done', outOfRange: false, label: `${unit.name}: ${temp}°C` });
  }

  function saveCorrective() {
    if (!pendingTemp) return;
    const action = correctiveText.trim() || 'Corrective action recorded in guided checks';
    const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
    save(STORAGE_KEYS.tempRecords, setCorrective(records, pendingTemp.unit.id, today, action));
    appendAudit(signOff ?? unsignedSignOff(recorder), 'corrective', `${pendingTemp.unit.id}-${today}`, 'create',
      `${pendingTemp.unit.name}: ${pendingTemp.temp}°C — ${action}`);
    const { unit, temp } = pendingTemp;
    setPendingTemp(null);
    advance({ step: { kind: 'temp', unit }, status: 'done', outOfRange: true, label: `${unit.name}: ${temp}°C — ${action}` });
  }

  function doDiary(phaseName: 'opening' | 'closing') {
    const all = load<Record<string, DiaryEntryLike>>(STORAGE_KEYS.diaryChecks, {});
    const entry: DiaryEntryLike = {
      openingChecks: [false, false, false],
      closingChecks: [false, false, false, false, false],
      notes: '', weeklyCleaningDone: false, weeklyMaintenanceDone: false,
      pestActivity: false, pestNotes: '', recorder,
      ...all[today],
    };
    if (phaseName === 'opening') entry.openingChecks = [true, true, true];
    else entry.closingChecks = [true, true, true, true, true];
    entry.recorder = recorder;
    save(STORAGE_KEYS.diaryChecks, { ...all, [today]: entry });
    appendAudit(signOff ?? unsignedSignOff(recorder), 'diary', today, 'create',
      `${phaseName === 'opening' ? 'Opening' : 'Closing'} diary checks completed (guided checks)`);
    advance({
      step: { kind: 'diary', phase: phaseName }, status: 'done',
      label: phaseName === 'opening' ? 'Opening diary checks' : 'Closing diary checks',
    });
  }

  function doCleaning() {
    const entries = load<CleaningEntryLike[]>(STORAGE_KEYS.cleaningLog, []);
    save(STORAGE_KEYS.cleaningLog, [
      { id: crypto.randomUUID(), date: today, task: 'Daily cleaning', cleanedBy: recorder },
      ...entries,
    ]);
    appendAudit(signOff ?? unsignedSignOff(recorder), 'cleaning', today, 'create',
      'Daily cleaning completed (guided checks)');
    advance({ step: { kind: 'cleaning' }, status: 'done', label: 'Daily cleaning' });
  }

  function skip() {
    if (!step) return;
    advance({ step, status: 'skipped', label: stepLabel(step) });
  }

  function back() {
    if (index === 0) return;
    setResults(results.slice(0, -1));
    setIndex(index - 1);
    setPhase('run');
  }

  function stepLabel(s: GuidedStep): string {
    if (s.kind === 'temp') return s.unit.name;
    if (s.kind === 'diary') return s.phase === 'opening' ? 'Opening checks' : 'Closing checks';
    return 'Daily cleaning';
  }

  const shell = (children: React.ReactNode) => (
    <div className="fixed inset-0 z-[300] overflow-y-auto" style={{ background: 'var(--bg)' }}>
      <div className="max-w-lg mx-auto px-4 py-5 pb-24" style={{ paddingTop: 'max(20px, env(safe-area-inset-top))' }}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold" style={{ color: 'var(--navy)' }}>Guided checks</h2>
          <button onClick={onClose} className="p-2 rounded-xl" style={{ color: 'var(--text-faint)' }} aria-label="Close guided checks">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );

  if (phase === 'pin') {
    return shell(
      <PinSignOff recorder={recorder} onSigned={(so) => {
        setSignOff(so);
        setQueue(previewQueue);
        setIndex(0);
        setResults([]);
        startedAt.current = Date.now();
        setPhase(previewQueue.length ? 'run' : 'done');
      }} />,
    );
  }

  if (phase === 'start') {
    if (isClosedDay(today, loadClosedRanges())) {
      return shell(
        <div className="card rounded-2xl p-5 shadow-sm text-center">
          <p className="text-lg font-bold mb-1" style={{ color: 'var(--navy)' }}>Closed today — checks paused</p>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Today won't count as missed. Reopen in Trust &amp; verifier if you're trading.
          </p>
        </div>,
      );
    }
    const temps = previewQueue.filter((s) => s.kind === 'temp').length;
    const other = previewQueue.length - temps;
    return shell(
      <div>
        <div className="card rounded-2xl p-5 shadow-sm mb-4">
          <p className="text-base font-bold mb-1" style={{ color: 'var(--text)' }}>
            {previewQueue.length === 0
              ? 'All checks done for today'
              : `${temps} fridge${temps === 1 ? '' : 's'} to check${other ? ` + ${other} other check${other === 1 ? '' : 's'}` : ''}`}
          </p>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Tap the temperature and it saves automatically — the next fridge comes up by itself. No menus.
          </p>
          {alreadyLogged.length > 0 && (
            <label className="flex items-center gap-2 mt-4 text-sm" style={{ color: 'var(--text-muted)' }}>
              <input type="checkbox" checked={recheck} onChange={(e) => setRecheck(e.target.checked)} />
              Re-check fridges already logged today ({alreadyLogged.map((u) => u.name).join(', ')})
            </label>
          )}
        </div>
        <button onClick={start} disabled={previewQueue.length === 0}
          className="w-full flex items-center justify-center gap-2 text-base font-bold px-6 py-4 rounded-2xl transition-all active:scale-[0.98] disabled:opacity-40"
          style={{ background: 'var(--navy)', color: 'var(--btn-primary-text)', boxShadow: 'var(--shadow-fab)' }}>
          <Play size={18} /> Start guided checks — tap &amp; go
        </button>
      </div>,
    );
  }

  if (phase === 'done') {
    return shell(
      <div>
        <div className="card rounded-2xl p-5 shadow-sm mb-4 text-center">
          <div className="w-14 h-14 rounded-full mx-auto mb-3 flex items-center justify-center" style={{ background: 'var(--bg-check-active)' }}>
            <Check size={28} style={{ color: 'var(--navy)' }} />
          </div>
          <p className="text-lg font-bold" style={{ color: 'var(--text)' }}>All done</p>
          <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
            {summary.tempsLogged} temperatures logged ({summary.inRange} in range
            {summary.corrective ? `, ${summary.corrective} corrective` : ''})
            {summary.otherDone ? ` · ${summary.otherDone} other checks` : ''}
            {summary.skipped ? ` · ${summary.skipped} skipped` : ''}
            {elapsed ? ` · ${elapsed}s` : ''}
            {recorder ? ` · ${recorder}` : ''}
          </p>
        </div>
        {results.length > 0 && (
          <div className="card rounded-2xl p-4 shadow-sm mb-4 space-y-2">
            {results.map((r, i) => (
              <p key={i} className="text-sm flex justify-between gap-3" style={{ color: 'var(--text)' }}>
                <span>{r.label}</span>
                <span style={{ color: r.status === 'skipped' ? '#f59e0b' : r.outOfRange ? '#ef4444' : '#22c55e' }}>
                  {r.status === 'skipped' ? 'Skipped' : r.outOfRange ? 'Corrective' : '✓'}
                </span>
              </p>
            ))}
          </div>
        )}
        <button onClick={onClose}
          className="w-full text-base font-bold px-6 py-4 rounded-2xl active:scale-[0.98] transition-all"
          style={{ background: 'var(--navy)', color: 'var(--btn-primary-text)' }}>
          Back to home
        </button>
      </div>,
    );
  }

  if (phase === 'corrective' && pendingTemp) {
    return shell(
      <div>
        <div className="card rounded-2xl p-5 shadow-sm mb-4" style={{ borderLeft: '4px solid #ef4444' }}>
          <p className="text-lg font-bold" style={{ color: '#ef4444' }}>
            {pendingTemp.unit.name}: {pendingTemp.temp}°C is out of range
          </p>
          <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
            Safe range {pendingTemp.unit.minTemp}°C to {pendingTemp.unit.maxTemp}°C. What did you do?
          </p>
        </div>
        <div className="flex flex-wrap gap-2 mb-4">
          {CORRECTIVE_CHIPS.map((c) => (
            <button key={c} onClick={() => setCorrectiveText(c)}
              className="text-sm font-semibold px-3 py-2.5 rounded-xl border active:scale-[0.97] transition-all"
              style={correctiveText === c
                ? { background: 'var(--navy)', color: 'var(--btn-primary-text)', borderColor: 'var(--navy)' }
                : { background: 'var(--bg-card)', color: 'var(--text)', borderColor: 'var(--border)' }}>
              {c}
            </button>
          ))}
        </div>
        <textarea value={correctiveText} onChange={(e) => setCorrectiveText(e.target.value)}
          className="glass-input w-full px-4 py-3 rounded-xl text-sm mb-4" rows={3}
          placeholder="Corrective action taken…" />
        <button onClick={saveCorrective}
          className="w-full text-base font-bold px-6 py-4 rounded-2xl active:scale-[0.98] transition-all"
          style={{ background: 'var(--navy)', color: 'var(--btn-primary-text)' }}>
          Save &amp; next
        </button>
      </div>,
    );
  }

  if (!step) return shell(<p style={{ color: 'var(--text-muted)' }}>Nothing due.</p>);

  return shell(
    <div>
      <div className="flex items-center justify-between mb-2">
        <button onClick={back} disabled={index === 0}
          className="flex items-center gap-1 text-sm font-semibold disabled:opacity-30" style={{ color: 'var(--text-muted)' }}>
          <ChevronLeft size={16} /> Back
        </button>
        <span className="text-sm font-bold" style={{ color: 'var(--text-muted)' }}>{index + 1} of {queue.length}</span>
        <button onClick={skip} className="flex items-center gap-1 text-sm font-semibold" style={{ color: 'var(--text-muted)' }}>
          Skip <SkipForward size={16} />
        </button>
      </div>
      <div className="h-2 rounded-full mb-5 overflow-hidden" style={{ background: 'var(--bg-alt)' }}>
        <div className="h-full rounded-full transition-all" style={{ width: `${(index / queue.length) * 100}%`, background: 'var(--navy)' }} />
      </div>

      {savedFlash && (
        <p className="text-center text-sm font-bold mb-3" style={{ color: '#22c55e' }}>✓ {savedFlash}</p>
      )}

      {step.kind === 'temp' && (
        <div>
          <div className="text-center mb-5">
            <h3 className="text-3xl font-bold" style={{ color: 'var(--navy)' }}>{step.unit.name}</h3>
            <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
              Safe range {step.unit.minTemp}°C to {step.unit.maxTemp}°C — tap the temperature
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3 mb-4">
            {tempTapValues(step.unit).map((v) => {
              const out = isOutOfRange(step.unit, v);
              const isLimit = v === step.unit.maxTemp;
              return (
                <button key={v} onClick={() => saveTemp(step.unit, v)}
                  className="py-6 rounded-2xl text-2xl font-bold shadow-sm active:scale-[0.96] transition-all"
                  style={{
                    background: out ? 'rgba(239,68,68,0.10)' : 'var(--bg-card)',
                    color: out ? '#ef4444' : 'var(--navy)',
                    border: isLimit ? '3px solid #fbbf24' : '1px solid var(--border)',
                  }}>
                  {v}°
                </button>
              );
            })}
          </div>
          <button
            onClick={() => {
              if (!speechSupported()) { setVoiceMsg('Voice needs Chrome/Android — tap instead.'); return; }
              setVoiceMsg('Listening… say the temperature');
              listenOnce((transcript) => {
                const parsed = parseVoiceTemp(transcript, [step.unit]);
                if (parsed.temperature != null) saveTemp(step.unit, parsed.temperature);
                else setVoiceMsg(`Heard “${transcript}” — tap the temperature instead.`);
              }, () => setVoiceMsg('Didn\'t hear that — tap instead.'));
            }}
            className="w-full flex items-center justify-center gap-2 text-sm font-bold px-4 py-3.5 rounded-2xl mb-3 active:scale-[0.98] transition-all"
            style={{ background: 'var(--bg-alt)', color: 'var(--navy)' }}>
            <Mic size={18} /> Voice: say the temperature
          </button>
          {voiceMsg && <p className="text-center text-sm font-semibold mb-3" style={{ color: 'var(--text-muted)' }}>{voiceMsg}</p>}
          <div className="flex gap-2">
            <input type="number" inputMode="decimal" step="0.1" value={exact}
              onChange={(e) => setExact(e.target.value)}
              className="glass-input flex-1 min-h-[52px] px-4 rounded-xl text-base font-semibold"
              placeholder="Exact e.g. 3.2" />
            <button
              onClick={() => { const v = parseFloat(exact); if (!Number.isNaN(v)) saveTemp(step.unit, v); }}
              className="px-5 rounded-xl text-sm font-bold active:scale-[0.97] transition-all"
              style={{ background: 'var(--navy)', color: 'var(--btn-primary-text)' }}>
              Save &amp; next
            </button>
          </div>
        </div>
      )}

      {step.kind === 'diary' && (
        <div className="text-center">
          <h3 className="text-2xl font-bold mb-2" style={{ color: 'var(--navy)' }}>
            {step.phase === 'opening' ? 'Opening checks' : 'Closing checks'}
          </h3>
          <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>
            {step.phase === 'opening'
              ? 'Staff fit for work, prep areas clean, hand washing available?'
              : 'Food protected, stored correctly, cleaning done, waste removed?'}
          </p>
          <button onClick={() => doDiary(step.phase)}
            className="w-full text-base font-bold px-6 py-5 rounded-2xl active:scale-[0.98] transition-all"
            style={{ background: 'var(--navy)', color: 'var(--btn-primary-text)' }}>
            Yes — done
          </button>
        </div>
      )}

      {step.kind === 'cleaning' && (
        <div className="text-center">
          <h3 className="text-2xl font-bold mb-2" style={{ color: 'var(--navy)' }}>Daily cleaning</h3>
          <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>Cleaning completed for today?</p>
          <button onClick={doCleaning}
            className="w-full text-base font-bold px-6 py-5 rounded-2xl active:scale-[0.98] transition-all"
            style={{ background: 'var(--navy)', color: 'var(--btn-primary-text)' }}>
            Yes — done
          </button>
        </div>
      )}
    </div>,
  );
}
