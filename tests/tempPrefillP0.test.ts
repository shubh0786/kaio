import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { saveGridEntries } from '../src/lib/chillerGrid';
import {
  correctiveCanSave,
  correctiveSummary,
  effectiveFollowUpNeeded,
  parseRecheckTemperature,
  saveCorrectiveAction,
  type CorrectiveAnswers,
} from '../src/lib/correctiveActions';
import type { SignOff } from '../src/lib/pinAuth';
import type { Unit } from '../src/temp-log/types';
import { installLocalStorageStub, LocalStorageStub } from './localStorageStub';

/**
 * P0 temp-prefill fix: guided/chiller temps start unset (no one-tap save
 * of a prefilled safe value), already-logged units are never re-recorded,
 * and corrective actions have no unsafe "food at risk: no" default and
 * require a recheck temperature.
 */

let local: LocalStorageStub;
const TEMP_RECORDS_KEY = 'cafe-tl-records';
const AUDIT_KEY = 'kaio-audit-trail-v1';
const fridge: Unit = { id: 'fridge-1', name: 'Fridge 1', minTemp: 0, maxTemp: 5 };
const freezer: Unit = { id: 'freezer-1', name: 'Freezer 1', minTemp: -25, maxTemp: -18 };
const signed: SignOff = { staffName: 'Aroha', signed: true, signedAt: '2026-12-30T08:00:00.000Z' };

beforeEach(() => {
  local = installLocalStorageStub();
  (globalThis as { sessionStorage: unknown }).sessionStorage = new LocalStorageStub();
});

const seedRecords = (records: unknown[]) => local.setItem(TEMP_RECORDS_KEY, JSON.stringify(records));
const storedRecords = () => JSON.parse(local.getItem(TEMP_RECORDS_KEY) ?? '[]') as { unitId: string; temperature: string }[];

/* ---- No duplicate re-record of already-logged units ---- */

test('saveGridEntries refuses to re-record a unit already logged that date', () => {
  seedRecords([{ unitId: 'fridge-1', date: '2026-12-30', temperature: '3.5' }]);
  const result = saveGridEntries([{ unit: fridge, temperature: 4.0 }], '2026-12-30', signed);
  assert.deepEqual(result.saved, []);
  assert.deepEqual(result.failed, []);
  assert.equal(result.duplicates.length, 1);
  assert.equal(result.duplicates[0].existingTemperature, '3.5');
  assert.equal(result.duplicates[0].temperature, 4.0);
  // First reading stands, untouched; no audit entry for the refused save.
  assert.deepEqual(storedRecords().map((r) => r.temperature), ['3.5']);
  assert.equal(local.getItem(AUDIT_KEY), null);
});

test('mixed batch saves only the unlogged units, duplicates do not route to corrective', () => {
  seedRecords([{ unitId: 'fridge-1', date: '2026-12-30', temperature: '9.9' }]); // logged, out of range
  const result = saveGridEntries(
    [
      { unit: fridge, temperature: 3.0 }, // duplicate attempt with a safe value
      { unit: freezer, temperature: -20 },
    ],
    '2026-12-30',
    signed,
  );
  assert.equal(result.duplicates.length, 1);
  assert.deepEqual(result.failed, []); // the safe duplicate must not hide the logged 9.9
  assert.equal(result.saved.length, 1);
  assert.equal(storedRecords().find((r) => r.unitId === 'fridge-1')?.temperature, '9.9');
  assert.equal(storedRecords().find((r) => r.unitId === 'freezer-1')?.temperature, '-20');
});

test('same unit twice in one batch: first entry wins, second is a duplicate', () => {
  const result = saveGridEntries(
    [
      { unit: fridge, temperature: 3.5 },
      { unit: fridge, temperature: 4.5 },
    ],
    '2026-12-30',
    signed,
  );
  assert.equal(result.saved.length, 1);
  assert.equal(result.duplicates.length, 1);
  assert.deepEqual(storedRecords().map((r) => r.temperature), ['3.5']);
});

test('an empty-temperature placeholder is not a logged reading and can be recorded', () => {
  seedRecords([{ unitId: 'fridge-1', date: '2026-12-30', temperature: '' }]);
  const result = saveGridEntries([{ unit: fridge, temperature: 3.5 }], '2026-12-30', signed);
  assert.equal(result.saved.length, 1);
  assert.deepEqual(result.duplicates, []);
  assert.deepEqual(storedRecords().map((r) => r.temperature), ['3.5']);
});

test('a reading logged on a different date does not block today', () => {
  seedRecords([{ unitId: 'fridge-1', date: '2026-12-29', temperature: '3.5' }]);
  const result = saveGridEntries([{ unit: fridge, temperature: 4.0 }], '2026-12-30', signed);
  assert.equal(result.saved.length, 1);
  assert.deepEqual(result.duplicates, []);
});

/* ---- Corrective: no unsafe food-at-risk default, recheck required ---- */

const answers = (over: Partial<CorrectiveAnswers> = {}): CorrectiveAnswers => ({
  whatHappened: 'Door left open',
  actionTaken: 'Closed door and rechecked',
  handledBy: 'Aroha',
  foodAtRisk: null,
  foodDiscarded: null,
  followUpNeeded: null,
  foodMadeSafe: 'Moved food to a safe unit',
  preventRecurrence: 'Checked door / seal / settings',
  recheckTemperature: '',
  minTemp: 0,
  maxTemp: 5,
  ...over,
});

test('corrective cannot save with food-at-risk unanswered (no "no" default)', () => {
  assert.equal(correctiveCanSave(answers({ recheckTemperature: '3.8', followUpNeeded: false })), false);
});

test('corrective cannot save without a recheck temperature', () => {
  assert.equal(correctiveCanSave(answers({ foodAtRisk: false, followUpNeeded: false })), false);
  assert.equal(correctiveCanSave(answers({ foodAtRisk: false, followUpNeeded: false, recheckTemperature: 'warm' })), false);
  assert.equal(correctiveCanSave(answers({ foodAtRisk: false, followUpNeeded: false, recheckTemperature: '99' })), false);
});

test('food at risk requires the discarded answer too', () => {
  const base = { foodAtRisk: true, followUpNeeded: true, recheckTemperature: '3.8' };
  assert.equal(correctiveCanSave(answers(base)), false);
  assert.equal(correctiveCanSave(answers({ ...base, foodDiscarded: true })), true);
  assert.equal(correctiveCanSave(answers({ ...base, foodDiscarded: false })), true);
});

test('explicit answers + in-range recheck can save; follow-up must be answered', () => {
  const base = { foodAtRisk: false, recheckTemperature: '3.8' };
  assert.equal(correctiveCanSave(answers(base)), false); // follow-up unanswered
  assert.equal(correctiveCanSave(answers({ ...base, followUpNeeded: false })), true);
  assert.equal(effectiveFollowUpNeeded(answers({ ...base, followUpNeeded: false })), false);
});

test('recheck still out of range forces follow-up on', () => {
  const stillWarm = answers({ foodAtRisk: true, foodDiscarded: false, recheckTemperature: '7.2' });
  assert.equal(correctiveCanSave(stillWarm), true); // follow-up answer not needed: forced
  assert.equal(effectiveFollowUpNeeded(stillWarm), true);
  assert.equal(effectiveFollowUpNeeded({ ...stillWarm, followUpNeeded: false }), true);
});

test('parseRecheckTemperature accepts only plausible typed readings', () => {
  assert.equal(parseRecheckTemperature(''), null);
  assert.equal(parseRecheckTemperature('  '), null);
  assert.equal(parseRecheckTemperature('3.8'), 3.8);
  assert.equal(parseRecheckTemperature('-19.5'), -19.5);
  assert.equal(parseRecheckTemperature('abc'), null);
});

test('saved corrective summary carries food-at-risk and the recheck reading', () => {
  saveCorrectiveAction({
    module: 'temps',
    refId: 'fridge-1-2026-12-30',
    date: '2026-12-30',
    whatHappened: 'Door left open',
    actionTaken: 'Closed door and rechecked',
    foodAtRisk: true,
    foodDiscarded: false,
    foodMadeSafe: 'Moved food to a safe unit',
    preventRecurrence: 'Checked door / seal / settings',
    handledBy: 'Aroha',
    followUpNeeded: true,
    recheckTemperature: 3.8,
  });
  const summary = correctiveSummary('fridge-1-2026-12-30');
  assert.match(summary, /Food at risk: yes/);
  assert.match(summary, /Recheck: 3\.8°C/);
});

/* ---- UI starts unset (source guards: no DOM test harness in this repo) ---- */

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

test('guided temps start unset: no last-value prefill, wheel gets no anchor value', () => {
  const guided = read('src/components/GuidedFlow.tsx');
  assert.doesNotMatch(guided, /setExact\(isNew \? '' : item\.lastValue/);
  assert.match(guided, /setExact\(''\);\s*\n\s*setPicked\(null\);/);
  assert.match(guided, /<TempAlarmSheet unit=\{unit\} initial=\{selected\}/);
  assert.doesNotMatch(guided, /initial=\{selected \?\? anchor\}/);
  assert.doesNotMatch(guided, /Re-check fridges already logged/);
});

test('wheel starts unset and Save is disabled until staff set a reading', () => {
  const sheet = read('src/components/TempAlarmSheet.tsx');
  assert.match(sheet, /initial: number \| null/);
  assert.match(sheet, /useState\(initial !== null\)/); // touched only if staff already entered one
  assert.match(sheet, /disabled=\{!touched\}/);
  assert.match(sheet, /if \(!touched\) return;/);
});

test('chiller grid starts unset and already-logged units are excluded from save', () => {
  const grid = read('src/components/ChillerGrid.tsx');
  assert.match(grid, /Object\.fromEntries\(units\.map\(\(u\) => \[u\.id, null\]\)\)/);
  assert.doesNotMatch(grid, /init\[u\.id\] = rec \? parseFloat\(rec\.temperature\) : null/);
  assert.match(grid, /const filled = unlogged\.filter/);
  assert.match(grid, /already logged today — not recorded again|not recorded again/);
  // Steppers must not invent a value from the safe limit while unset.
  assert.doesNotMatch(grid, /\?\? u\.maxTemp/);
});

test('corrective screen starts food-at-risk unanswered with an unset recheck', () => {
  const screen = read('src/components/CorrectiveActionScreen.tsx');
  assert.match(screen, /useState<boolean \| null>\(null\)/);
  assert.doesNotMatch(screen, /useState\(false\)/);
  assert.match(screen, /const \[recheckTemp, setRecheckTemp\] = useState\(''\)/);
  assert.match(screen, /correctiveCanSave\(answers\)/);
});
