import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTempWrite, classifyTempWrite, describeTempAmendment, sanitizeTempImport,
  type TempSignOff,
} from '../src/temp-log/tempSecurity';
import type { TemperatureRecord, Unit } from '../src/temp-log/types';
import { gatherPack } from '../src/lib/verificationPack';
import { STORAGE_KEYS } from '../src/lib/storageKeys';
import { installLocalStorageStub, LocalStorageStub, type LocalStorageStub as Stub } from './localStorageStub';

const today = '2026-12-31';
const nowISO = '2026-12-31T09:00:00.000Z';
const editor: TempSignOff = { staffName: 'Sam', signed: true, signedAt: nowISO };
const original: TemperatureRecord = {
  id: 'temp-1', unitId: 'f1', date: '2026-12-29', temperature: '8',
  recorder: 'Ben', signed: true, signedAt: '2026-12-29T08:05:00.000Z',
  enteredAt: '2026-12-29T08:05:00.000Z', lateReason: 'Paper log',
};
const units: Unit[] = [{ id: 'f1', name: 'Fridge 1', minTemp: 0, maxTemp: 5 }];

test('amendment preserves original value/recorder/time/signature and reason', () => {
  const applied = applyTempWrite({
    existing: original, unitId: 'f1', unitName: 'Fridge 1', date: original.date,
    today, value: '3.5', signOff: editor, reason: 'Misread display', nowISO,
  });
  assert.equal(applied.record?.temperature, '3.5');
  assert.equal(applied.record?.recorder, 'Sam');
  assert.deepEqual(applied.record?.amendment, {
    originalRecordId: 'temp-1',
    originalTemperature: '8',
    originalRecorder: 'Ben',
    originalSigned: true,
    originalSignedAt: '2026-12-29T08:05:00.000Z',
    originalEnteredAt: '2026-12-29T08:05:00.000Z',
    amendedBy: 'Sam',
    amendedAt: nowISO,
    reason: 'Misread display',
  });
  // The correction's reason replaces, not inherits, the original late reason.
  assert.equal(applied.record?.lateReason, 'Misread display');
  assert.match(applied.audit!.detail, /8°C → 3\.5°C/);
  assert.match(describeTempAmendment(applied.record!), /Amended from 8°C \(Ben, PIN-signed, entered 2026-12-29/);
  assert.match(describeTempAmendment(applied.record!), /by Sam at 2026-12-31.*reason: Misread display/);
  assert.equal(original.temperature, '8'); // original entry untouched
});

test('clearing carries the amendment for the tombstone', () => {
  const applied = applyTempWrite({
    existing: original, unitId: 'f1', date: original.date, today,
    value: '', signOff: editor, reason: 'Wrong fridge', nowISO,
  });
  assert.equal(applied.record, null);
  assert.equal(applied.amendment?.originalTemperature, '8');
  assert.equal(applied.amendment?.reason, 'Wrong fridge');
  assert.match(
    describeTempAmendment({ ...original, temperature: '', amendment: applied.amendment }),
    /Cleared — was 8°C/,
  );
});

test('classify: every amendment needs a reason, light edits skip PIN gate', () => {
  const own: TemperatureRecord = { unitId: 'f1', date: today, temperature: '8', recorder: 'Sam', signed: false };
  const light = classifyTempWrite({ existing: own, date: today, today, newValue: '3', recorder: 'Sam' });
  assert.equal(light.isAmendment, true);
  assert.equal(light.needsReason, true);
  assert.equal(light.needsGate, false);
  const create = classifyTempWrite({ existing: undefined, date: today, today, newValue: '3', recorder: 'Sam' });
  assert.equal(create.isAmendment, false);
  assert.equal(create.needsReason, false);
});

test('import preserves amendment evidence, strips signature authority', () => {
  const amended: TemperatureRecord = {
    id: 'temp-2', unitId: 'f1', date: '2026-12-29', temperature: '3.5',
    recorder: 'Sam', signed: true, signedAt: nowISO, enteredAt: nowISO,
    editedAt: nowISO, lateReason: 'Misread display',
    amendment: {
      originalRecordId: 'temp-1', originalTemperature: '8', originalRecorder: 'Ben',
      originalSigned: true, originalSignedAt: '2026-12-29T08:05:00.000Z',
      originalEnteredAt: '2026-12-29T08:05:00.000Z',
      amendedBy: 'Sam', amendedAt: nowISO, reason: 'Misread display',
    },
  };
  const result = sanitizeTempImport(
    { units, records: [original, amended] }, [],
    { today, nowISO, allowHistory: true },
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const rec = result.data.records![1];
  assert.equal(rec.signed, false);
  assert.equal(rec.lateReason, 'Misread display');
  assert.equal(rec.editedAt, nowISO);
  assert.equal(rec.amendment?.originalTemperature, '8');
  assert.equal(rec.amendment?.originalRecorder, 'Ben');
  assert.equal(rec.amendment?.reason, 'Misread display');
  assert.equal(rec.amendment?.originalSigned, undefined); // authority stripped
  assert.equal(rec.amendment?.originalSignedAt, undefined);
});

test('import drops a malformed amendment instead of trusting or failing', () => {
  const result = sanitizeTempImport(
    { units, records: [{ unitId: 'f1', date: today, temperature: '3', amendment: { originalTemperature: 'warm', amendedAt: 'x' } }] },
    [], { today, nowISO },
  );
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.data.records![0].amendment, undefined);
});

let local: Stub;
beforeEach(() => {
  local = installLocalStorageStub();
  (globalThis as { sessionStorage: unknown }).sessionStorage = new LocalStorageStub();
});

test('verifier pack prints amendment original/recorder/time/reason (minimized too)', () => {
  local.setItem(STORAGE_KEYS.venueTitle, 'Test Cafe');
  local.setItem(STORAGE_KEYS.tempUnits, JSON.stringify(units));
  local.setItem(STORAGE_KEYS.tempRecords, JSON.stringify([
    original,
    {
      id: 'temp-2', unitId: 'f1', date: '2026-12-29', temperature: '3.5',
      recorder: 'Sam', signed: true, enteredAt: nowISO, editedAt: nowISO,
      amendment: {
        originalRecordId: 'temp-1', originalTemperature: '8', originalRecorder: 'Ben',
        originalSigned: true, originalEnteredAt: '2026-12-29T08:05:00.000Z',
        amendedBy: 'Sam', amendedAt: nowISO, reason: 'Misread display',
      },
    },
    {
      id: 'temp-3', unitId: 'f1', date: '2026-12-30', temperature: '',
      recorder: 'Sam', enteredAt: nowISO,
      amendment: {
        originalTemperature: '9', originalRecorder: 'Ben',
        originalEnteredAt: '2026-12-30T08:00:00.000Z',
        amendedBy: 'Sam', amendedAt: nowISO, reason: 'Wrong fridge',
      },
    },
  ]));
  const pack = gatherPack('2026-12-29', '2026-12-30'); // minimized default
  const temps = pack.details.find((d) => d.id === 'temps');
  assert.ok(temps);
  assert.equal(temps.rows.length, 3); // original + amendment + tombstone
  assert.ok(temps.head.some((h) => /Amendment/.test(h)));
  const text = temps.rows.map((r) => r.join(' ')).join('\n');
  assert.match(text, /Amended from 8°C \(Ben, PIN-signed, entered 2026-12-29/);
  assert.match(text, /reason: Misread display/);
  assert.match(text, /Cleared/);
  assert.match(text, /reason: Wrong fridge/);
  assert.match(pack.sections.find((s) => s.id === 'temps')?.detail ?? '', /2 amended\/cleared/);
});
