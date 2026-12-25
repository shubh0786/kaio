import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
import {
  RISK_PRESETS, buildEquipmentUnits, buildSetupConfig, isOpeningDay,
  loadSetupConfig, saveSetupConfig,
} from '../src/lib/setupConfig';
import { STORAGE_KEYS } from '../src/lib/storageKeys';

installLocalStorageStub();

const cafe = {
  businessType: 'Cafe',
  openingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const,
  processes: { cooks: true, cools: true, reheats: true, displays: true },
  units: buildEquipmentUnits(2, 1, true),
};

test('risk presets are low/medium/high scaffolds with required records', () => {
  assert.deepEqual(RISK_PRESETS.map((p) => p.id), ['low', 'medium', 'high']);
  for (const preset of RISK_PRESETS) assert.ok(preset.records.length >= 7);
  const high = RISK_PRESETS[2].records.map((r) => r.id);
  assert.ok(high.includes('cooling') && high.includes('cleaning-deep'));
});

test('generate: medium cafe gets equipment, diary, cleaning, weekly process tasks', () => {
  const config = buildSetupConfig({ ...cafe, openingDays: [...cafe.openingDays], riskCategory: 'medium' });
  const kinds = config.generatedTasks.map((t) => t.kind);
  // One temperature task per unit (2 fridges + freezer + display).
  assert.equal(kinds.filter((k) => k === 'temperatures').length, 4);
  for (const kind of ['diary', 'cleaning', 'cooking', 'cooling', 'reheating', 'calibration', 'allergens', 'review']) {
    assert.ok(kinds.includes(kind as never), `missing ${kind}`);
  }
  assert.equal(config.cleaningCadence, 'daily');
  assert.equal(config.riskPresetDraft, true);
});

test('generate: high risk adds weekly deep clean; low risk still honours processes', () => {
  const high = buildSetupConfig({ ...cafe, openingDays: [...cafe.openingDays], riskCategory: 'high' });
  assert.equal(high.cleaningCadence, 'daily + weekly deep clean');
  assert.ok(high.generatedTasks.some((t) => t.kind === 'cleaning-deep' && t.cadence === 'weekly'));

  const low = buildSetupConfig({
    businessType: 'Takeaway', openingDays: ['Mon'],
    processes: { cooks: false, cools: true, reheats: false, displays: false },
    riskCategory: 'low', units: [],
  });
  const kinds = low.generatedTasks.map((t) => t.kind);
  assert.ok(kinds.includes('cooling')); // process-driven, preset or not
  assert.ok(!kinds.includes('cooking'));
  assert.ok(!kinds.includes('temperatures')); // no equipment
});

test('save/load round-trips every answer under its own storage key', () => {
  const config = buildSetupConfig({ ...cafe, openingDays: [...cafe.openingDays], riskCategory: 'high' });
  saveSetupConfig(config);
  assert.equal(localStorage.getItem(STORAGE_KEYS.businessType), 'Cafe');
  assert.equal(localStorage.getItem(STORAGE_KEYS.riskCategory), 'high');
  assert.deepEqual(JSON.parse(localStorage.getItem(STORAGE_KEYS.openingDays)!), cafe.openingDays);
  assert.deepEqual(JSON.parse(localStorage.getItem(STORAGE_KEYS.setupProcesses)!), cafe.processes);
  assert.deepEqual(JSON.parse(localStorage.getItem(STORAGE_KEYS.taskConfig)!), config.generatedTasks);
  assert.deepEqual(loadSetupConfig(), config);
});

test('opening days gate trading weekdays', () => {
  const config = buildSetupConfig({ ...cafe, openingDays: [...cafe.openingDays], riskCategory: 'high' });
  // 2026-12-25 is a Friday (trading); 2026-12-27 is a Sunday (closed).
  assert.equal(isOpeningDay('2026-12-25', config), true);
  assert.equal(isOpeningDay('2026-12-27', config), false);
  assert.equal(isOpeningDay('2026-12-27', null), true); // legacy: always open
});
