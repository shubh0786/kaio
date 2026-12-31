/**
 * Phase 0 milestones 0.4 + 0.5 — shared MPI rules (mpiRules.ts).
 * Limits are the brief numbers from MPI Template Food Control Plan
 * S39-00006 only: fridge ≤5°C; cooking 65°C/15min, 70°C/3min,
 * 75°C/30s; reheat above 75°C; cooling 60→21°C in 2h then 21→5°C in
 * 4 more hours; calibration −1..1°C / 99..101°C inclusive; sickness
 * return 48h; proven = 3 consecutive qualifying batches.
 * Table-driven boundary tests: every limit is checked on, just inside
 * and just outside the boundary, plus missing/incomplete inputs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
import {
  MPI_TEMPLATE_ID, allergenState, allergenStateCounts, allergenStateLabel,
  assessCoolingCheckpoints, assessFridge, assessReheat, boilingPointOk,
  calibrationPairOk, complianceStatusFromBadge, complianceStatusFromCounts,
  complianceStatusFromStatuses, complianceStatusLabel, cookingAttemptQualifies,
  cookingProvenStreak, cookingTierMet, coolingAttemptQualifies,
  coolingProvenStreak, earliestSicknessReturnDate, icePointOk,
  isCookingProvenRule, isCoolingProvenRule, reheatOk, sicknessReturnDateOk,
  sicknessReturnOk, weeklyCookingStatus, weeklyCoolingStatus,
  type ComplianceStatus, type CoolingAttemptInput, type RuleResult,
} from '../src/lib/mpiRules';
import {
  cookingQualifyingCount, getRecordStatus, isCookingProven,
  weeklyCoolingCheckStatus,
} from '../src/lib/recordsStatus';
import { computeCompliance } from '../src/lib/compliance';
import { assessCooling, assessMeatPoultry, assessReheating } from '../src/lib/chompRecords';
import { validateSicknessRecord } from '../src/lib/mpiRecords';
import { gatherPack } from '../src/lib/verificationPack';
import { STORAGE_KEYS } from '../src/lib/storageKeys';

const store = installLocalStorageStub();

test('rules cite MPI template S39-00006', () => {
  assert.equal(MPI_TEMPLATE_ID, 'S39-00006');
});

/* ---------------- fridge ≤5°C ---------------- */

test('fridge: 5°C passes, above fails, missing is incomplete', () => {
  const cases: [unknown, RuleResult][] = [
    [5, 'pass'], ['5', 'pass'], [4.9, 'pass'], [0, 'pass'], [-2, 'pass'],
    [5.1, 'fail'], ['5.01', 'fail'], [12, 'fail'],
    [null, 'incomplete'], [undefined, 'incomplete'], ['', 'incomplete'],
    ['warm', 'incomplete'], [Number.NaN, 'incomplete'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(assessFridge(input), expected, `fridge ${String(input)}`);
  }
});

/* ---------------- cooking tiers ---------------- */

test('cooking tiers: 65/15min, 70/3min, 75/30s boundaries', () => {
  const cases: [number, number, boolean][] = [
    // [tempC, holdSeconds, qualifies]
    [75, 30, true], [75, 29, false], [74.9, 30, false],
    [70, 180, true], [70, 179, false], [69.9, 180, false],
    [65, 900, true], [65, 899, false], [64.9, 900, false],
    // A hotter temp held longer meets a lower tier.
    [74.9, 180, true], [69.9, 900, true], [80, 900, true], [90, 30, true],
    // The old wrong tiers never qualify.
    [70, 60, false], [65, 600, false], [72, 120, false],
    [60, 3600, false],
  ];
  for (const [temp, hold, expected] of cases) {
    assert.equal(cookingTierMet(temp, hold), expected, `${temp}°C/${hold}s`);
  }
  assert.equal(cookingTierMet(null, 30), false);
  assert.equal(cookingTierMet(75, null), false);
  assert.equal(cookingTierMet('', ''), false);
});

test('cooking attempts: hold keys, legacy keys, trials', () => {
  const cases: [Parameters<typeof cookingAttemptQualifies>[0], boolean][] = [
    [{ finalTemp: '75', holdKey: '30s' }, true],
    [{ finalTemp: '70', holdKey: '3m' }, true],
    [{ finalTemp: '65', holdKey: '15m' }, true],
    [{ finalTemp: '70', holdKey: '1m' }, false], // legacy wrong tier
    [{ finalTemp: '65', holdKey: '10m' }, false], // legacy wrong tier
    [{ finalTemp: '65', timeMinutes: '15' }, true],
    [{ finalTemp: '70', timeMinutes: '3' }, true],
    [{ finalTemp: '75', holdKey: '30s', isProvingRecord: false }, false], // trial
    [{ finalTemp: '75' }, false], // no hold recorded
    [{ holdKey: '30s' }, false], // no temp
    [null, false], [undefined, false],
  ];
  for (const [attempt, expected] of cases) {
    assert.equal(cookingAttemptQualifies(attempt), expected, JSON.stringify(attempt));
  }
});

/* ---------------- reheat above 75°C ---------------- */

test('reheat: exactly 75°C fails, above passes', () => {
  const cases: [unknown, RuleResult][] = [
    [75, 'fail'], ['75', 'fail'], [74.9, 'fail'], [60, 'fail'],
    [75.1, 'pass'], [76, 'pass'], [100, 'pass'],
    [null, 'incomplete'], ['', 'incomplete'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(assessReheat(input), expected, `reheat ${String(input)}`);
    assert.equal(reheatOk(input), expected === 'pass');
  }
  // Wired surface (chompRecords) agrees; meat/poultry cooking is ≥75.
  assert.equal(assessReheating(75), 'fail');
  assert.equal(assessReheating(75.1), 'pass');
  assert.equal(assessReheating(null), 'na');
  assert.equal(assessMeatPoultry(75), 'pass');
});

/* ---------------- cooling ---------------- */

const cool = (over: Partial<CoolingAttemptInput> = {}): CoolingAttemptInput => ({
  startTemp: '60', startTime: '10:00',
  midTemp: '21', midTime: '12:00',
  endTemp: '5', endTime: '16:00',
  ...over,
});

test('cooling: both legs on the boundary pass, just outside fails', () => {
  const cases: [CoolingAttemptInput, RuleResult][] = [
    [cool(), 'pass'], // exactly 60→21 in 2h, 21→5 in 4h
    [cool({ startTemp: '85', midTemp: '18', endTemp: '3' }), 'pass'],
    [cool({ midTime: '11:59', endTime: '15:59' }), 'pass'],
    [cool({ startTime: '23:00', midTime: '01:00', endTime: '05:00' }), 'pass'], // overnight
    [cool({ midTemp: '21.1' }), 'fail'],
    [cool({ midTime: '12:01' }), 'fail'], // first leg over 2h
    [cool({ endTemp: '5.1' }), 'fail'],
    [cool({ endTime: '16:01' }), 'fail'], // second leg over 4h
    [cool({ startTemp: '59.9' }), 'fail'], // 60→21 leg not shown
  ];
  for (const [attempt, expected] of cases) {
    assert.equal(assessCoolingCheckpoints(attempt).status, expected, JSON.stringify(attempt));
    assert.equal(coolingAttemptQualifies(attempt), expected === 'pass');
  }
});

test('cooling: every checkpoint is required — incomplete never passes', () => {
  const incomplete: CoolingAttemptInput[] = [
    { startTemp: '65', startTime: '10:00' }, // start-only
    cool({ midTemp: '' }), cool({ midTime: '' }),
    cool({ endTemp: '' }), cool({ endTime: '' }),
    cool({ startTemp: '' }), cool({ startTime: '' }),
    {}, { startTemp: '65', endTemp: '5' }, // legacy start/end shape
  ];
  for (const attempt of incomplete) {
    const result = assessCoolingCheckpoints(attempt);
    assert.equal(result.status, 'incomplete', JSON.stringify(attempt));
    assert.equal(result.checkpointsComplete, false);
    assert.equal(coolingAttemptQualifies(attempt), false);
    assert.equal(weeklyCoolingStatus(attempt), 'incomplete');
  }
  assert.equal(assessCoolingCheckpoints(null).status, 'incomplete');
  // Wired surface (chompRecords) agrees, incl. the start checkpoint.
  assert.equal(assessCooling({
    startTempC: null, startTime: '10:00', midTempC: 21, midTime: '12:00',
    endTempC: 5, endTime: '16:00',
  }).pass, false);
  assert.equal(assessCooling({
    startTempC: 60, startTime: '10:00', midTempC: 21, midTime: '12:00',
    endTempC: 5, endTime: '16:00',
  }).pass, true);
});

/* ---------------- calibration ---------------- */

test('calibration: −1..1°C and 99..101°C inclusive', () => {
  const ice: [unknown, boolean][] = [
    [-1, true], [1, true], [0, true], ['0.5', true],
    [-1.1, false], [1.1, false], [2, false], ['', false], [null, false],
  ];
  for (const [input, expected] of ice) {
    assert.equal(icePointOk(input), expected, `ice ${String(input)}`);
  }
  const boil: [unknown, boolean][] = [
    [99, true], [101, true], [100, true],
    [98.9, false], [101.1, false], [97, false], ['', false], [null, false],
  ];
  for (const [input, expected] of boil) {
    assert.equal(boilingPointOk(input), expected, `boil ${String(input)}`);
  }
  assert.equal(calibrationPairOk('-1', '101'), true);
  assert.equal(calibrationPairOk('0', ''), false); // missing reading
  assert.equal(calibrationPairOk('', '100'), false);
});

/* ---------------- sickness 48h ---------------- */

test('sickness return: 48 hours after symptoms stop', () => {
  assert.equal(sicknessReturnOk('2026-12-28T10:00:00Z', '2026-12-30T10:00:00Z'), true);
  assert.equal(sicknessReturnOk('2026-12-28T10:00:00Z', '2026-12-30T09:59:00Z'), false);
  assert.equal(sicknessReturnOk('2026-12-28T10:00:00Z', '2026-12-29T10:00:00Z'), false);
  assert.equal(sicknessReturnOk('', '2026-12-30'), false);
  assert.equal(sicknessReturnOk('2026-12-28', 'not-a-date'), false);

  assert.equal(earliestSicknessReturnDate('2026-12-28'), '2026-12-30');
  assert.equal(earliestSicknessReturnDate('2026-12-31'), '2027-01-02'); // year boundary
  assert.equal(earliestSicknessReturnDate('28/12/2026'), null);
  assert.equal(sicknessReturnDateOk('2026-12-28', '2026-12-29'), false);
  assert.equal(sicknessReturnDateOk('2026-12-28', '2026-12-30'), true);

  // Wired form validation (mpiRecords) enforces the same gate.
  const base = { name: 'Melissa', symptoms: 'Vomiting', date: '2026-12-28', returnDate: '' };
  assert.equal(validateSicknessRecord(base), null);
  assert.match(validateSicknessRecord({ ...base, returnDate: '2026-12-29' }) ?? '', /48 hours/);
  assert.equal(validateSicknessRecord({ ...base, returnDate: '2026-12-30' }), null);
});

/* ---------------- proven = 3 consecutive ---------------- */

const passCook = { finalTemp: '75', holdKey: '30s', isProvingRecord: true };
const failCook = { finalTemp: '60', holdKey: '30s', isProvingRecord: true };
const trialCook = { finalTemp: '75', holdKey: '30s', isProvingRecord: false };

test('proven cooking: pass,fail,pass,pass,pass qualifies only at the end', () => {
  const seq = [passCook, failCook, passCook, passCook, passCook];
  const streaks = seq.map((_, i) => cookingProvenStreak(seq.slice(0, i + 1)));
  assert.deepEqual(streaks, [1, 0, 1, 2, 3]);
  for (let i = 0; i < seq.length - 1; i += 1) {
    assert.equal(isCookingProvenRule(seq.slice(0, i + 1)), false, `prefix ${i + 1}`);
  }
  assert.equal(isCookingProvenRule(seq), true);
  // recordsStatus wrappers agree (same streak semantics).
  assert.equal(cookingQualifyingCount(seq), 3);
  assert.equal(isCookingProven(seq), true);
});

test('proven cooking: trials never prove and break the streak (assumption)', () => {
  assert.equal(isCookingProvenRule([trialCook, trialCook, trialCook]), false);
  assert.equal(cookingProvenStreak([trialCook, trialCook, trialCook]), 0);
  // Documented assumption: a trial between proving batches means the
  // batches are not consecutive, so the streak restarts.
  assert.equal(isCookingProvenRule([passCook, passCook, trialCook, passCook]), false);
  assert.equal(
    isCookingProvenRule([passCook, passCook, trialCook, passCook, passCook, passCook]),
    true,
  );
  // Once proven, a later failure un-proves (streak resets).
  assert.equal(isCookingProvenRule([passCook, passCook, passCook, failCook]), false);
  // Streak display is capped at the required 3.
  assert.equal(cookingProvenStreak([passCook, passCook, passCook, passCook]), 3);
});

test('proven cooling: 3 start-only attempts never prove; incomplete resets', () => {
  const startOnly: CoolingAttemptInput = { startTemp: '65', startTime: '10:00' };
  assert.equal(isCoolingProvenRule([startOnly, startOnly, startOnly]), false);
  assert.equal(coolingProvenStreak([startOnly, startOnly, startOnly]), 0);
  assert.equal(isCoolingProvenRule([cool(), cool(), startOnly, cool()]), false);
  assert.equal(isCoolingProvenRule([cool(), cool(), cool()]), true);
  assert.equal(
    isCoolingProvenRule([cool(), cool({ midTemp: '25' }), cool(), cool(), cool()]),
    true,
  );
});

/* ---------------- weekly incomplete never Pass ---------------- */

test('weekly checks: incomplete is never Pass', () => {
  assert.equal(weeklyCookingStatus({ temperature: '75', holdKey: '30s' }), 'pass');
  assert.equal(weeklyCookingStatus({ temperature: '75' }), 'incomplete');
  assert.equal(weeklyCookingStatus({ temperature: '70', holdKey: '1m' }), 'fail');
  assert.equal(weeklyCookingStatus({}), 'incomplete');
  assert.equal(weeklyCookingStatus(null), 'incomplete');

  assert.equal(weeklyCoolingStatus(cool()), 'pass');
  assert.equal(weeklyCoolingStatus(cool({ midTemp: '30' })), 'fail');
  // A stored manual passed flag cannot turn incomplete into Pass.
  const legacy = { startTemp: '60', endTemp: '5', passed: true } as CoolingAttemptInput;
  assert.equal(weeklyCoolingStatus(legacy), 'incomplete');
  assert.equal(weeklyCoolingCheckStatus(legacy), 'incomplete');
});

/* ---------------- allergens (K02, 0.5) ---------------- */

test('allergen states: not-assessed / reviewed-none / contains / may-contain', () => {
  const cases: [Parameters<typeof allergenState>[0], string][] = [
    [{ name: 'Muffin' } as never, 'not-assessed'], // name-only
    [{ allergens: [] }, 'not-assessed'],
    [{ allergens: [], mayContain: [] }, 'not-assessed'],
    [{ allergens: [], allergensAssessed: false }, 'not-assessed'],
    [{ allergens: [], allergensAssessed: 'yes' }, 'not-assessed'], // only true counts
    [{ allergens: [], mayContain: [], allergensAssessed: true }, 'reviewed-none'],
    [{ allergens: ['Dairy'] }, 'contains'],
    [{ allergens: ['Dairy'], mayContain: ['Nuts'] }, 'contains'],
    [{ allergens: [], mayContain: ['Nuts'] }, 'may-contain'],
    [{ allergens: [], mayContain: ['Nuts'], allergensAssessed: true }, 'may-contain'],
    [null, 'not-assessed'], [undefined, 'not-assessed'],
  ];
  for (const [item, expected] of cases) {
    assert.equal(allergenState(item), expected, JSON.stringify(item));
  }
  // Name-only is never labelled allergen-free.
  assert.equal(allergenStateLabel({ allergens: [] }), 'Not assessed');
  assert.equal(allergenStateLabel({ allergens: [], allergensAssessed: true }), 'Reviewed — none');
  assert.equal(allergenStateLabel({ allergens: ['Dairy'] }), 'Contains: Dairy');
  assert.equal(allergenStateLabel({ mayContain: ['Nuts'] }), 'May contain: Nuts');
  assert.equal(
    allergenStateLabel({ allergens: ['Dairy'], mayContain: ['Nuts'] }),
    'Contains: Dairy; May contain: Nuts',
  );

  const counts = allergenStateCounts([
    { allergens: [] },
    { allergens: [], allergensAssessed: true },
    { allergens: ['Dairy'] },
    { mayContain: ['Nuts'] },
    { allergens: ['Egg'], mayContain: ['Soy'] },
  ]);
  assert.deepEqual(counts, {
    total: 5, 'not-assessed': 1, 'reviewed-none': 1, contains: 2, 'may-contain': 1,
  });
  assert.equal(
    counts['not-assessed'] + counts['reviewed-none'] + counts.contains + counts['may-contain'],
    counts.total,
  );
});

test('verification pack: allergen count reconciles, calibration derived', () => {
  store.setItem(STORAGE_KEYS.menuItems, JSON.stringify([
    { id: 'a', name: 'Name only muffin', category: '', allergens: [], notes: '' },
    { id: 'b', name: 'Assessed salad', category: '', allergens: [], allergensAssessed: true, notes: '' },
    { id: 'c', name: 'Cheese scone', category: '', allergens: ['Dairy'], notes: '' },
    { id: 'd', name: 'Trail mix bar', category: '', allergens: [], mayContain: ['Nuts'], notes: '' },
  ]));
  store.setItem(STORAGE_KEYS.calibrations, JSON.stringify([
    // Stored flag says accurate; readings say otherwise — pack derives.
    { date: '2026-12-20', thermometerId: 'T1', icePointReading: '2', boilingPointReading: '100', isAccurate: true, actionTaken: '', recorder: 'Sam' },
    { date: '2026-12-20', thermometerId: 'T2', icePointReading: '-1', boilingPointReading: '101', isAccurate: false, actionTaken: '', recorder: 'Sam' },
  ]));
  const pack = gatherPack('2026-12-20', '2026-12-21');
  const section = pack.sections.find((x) => x.id === 'allergens')!;
  assert.equal(section.count, 4);
  assert.match(section.detail ?? '', /1 not assessed/);
  assert.match(section.detail ?? '', /1 reviewed-none/);
  assert.match(section.detail ?? '', /1 contains/);
  assert.match(section.detail ?? '', /1 may contain/);
  const table = pack.details.find((t) => t.id === 'allergens')!;
  assert.equal(table.total, section.count);
  assert.ok(table.rows.some((r) => r[0] === 'Trail mix bar' && r[2] === 'May contain: Nuts'));
  assert.ok(table.rows.some((r) => r[0] === 'Name only muffin' && r[2] === 'Not assessed'));

  const calRows = pack.details.find((t) => t.id === 'calibration')!.rows;
  assert.ok(calRows.some((r) => r[1] === 'T1' && r[4] === 'No'));
  assert.ok(calRows.some((r) => r[1] === 'T2' && r[4] === 'Yes'));
});

/* ---------------- one status (0.5) ---------------- */

test('compliance status from counts: precedence and incomplete never Complete', () => {
  const cases: [Parameters<typeof complianceStatusFromCounts>[0], ComplianceStatus][] = [
    [{ total: 0, completed: 0 }, 'not-started'],
    [{ total: 3, completed: 0 }, 'not-started'],
    [{ total: 3, completed: 0, started: true }, 'in-progress'],
    [{ total: 3, completed: 1 }, 'in-progress'],
    [{ total: 3, completed: 2 }, 'in-progress'],
    [{ total: 3, completed: 3 }, 'complete'],
    [{ total: 3, completed: 3, needsAction: 1 }, 'needs-action'],
    [{ total: 3, completed: 1, needsAction: 1 }, 'needs-action'],
    [{ total: 0, completed: 0, needsAction: 1 }, 'needs-action'],
  ];
  for (const [counts, expected] of cases) {
    assert.equal(complianceStatusFromCounts(counts), expected, JSON.stringify(counts));
  }
});

test('compliance status from task/record statuses', () => {
  const cases: [string[], ComplianceStatus][] = [
    [[], 'not-started'],
    [['due', 'due'], 'not-started'],
    [['completed', 'due'], 'in-progress'],
    [['completed', 'completed'], 'complete'],
    [['completed', 'overdue'], 'needs-action'],
    [['completed', 'needs_action'], 'needs-action'],
    [['failed'], 'needs-action'],
    [['missing'], 'needs-action'],
    [['completed', 'something-unknown'], 'needs-action'], // fail closed
  ];
  for (const [statuses, expected] of cases) {
    assert.equal(complianceStatusFromStatuses(statuses), expected, statuses.join(','));
  }
  assert.equal(complianceStatusFromBadge('completed'), 'complete');
  assert.equal(complianceStatusFromBadge('due'), 'not-started');
  assert.equal(complianceStatusFromBadge('overdue'), 'needs-action');
  assert.equal(complianceStatusFromBadge(undefined), 'not-started');
  assert.equal(complianceStatusLabel('not-started'), 'Not started');
  assert.equal(complianceStatusLabel('in-progress'), 'In progress');
  assert.equal(complianceStatusLabel('needs-action'), 'Needs action');
  assert.equal(complianceStatusLabel('complete'), 'Complete');
});

test('wired status surfaces: compliance summary + record overall', () => {
  assert.equal(computeCompliance([]).status, 'not-started');
  assert.equal(computeCompliance([{ status: 'due' }]).status, 'not-started');
  assert.equal(
    computeCompliance([{ status: 'completed' }, { status: 'due' }]).status,
    'in-progress',
  );
  assert.equal(computeCompliance([{ status: 'completed' }]).status, 'complete');
  assert.equal(
    computeCompliance([{ status: 'completed' }, { status: 'overdue' }]).status,
    'needs-action',
  );

  store.setItem(STORAGE_KEYS.diaryChecks, JSON.stringify({
    '2026-12-28': {
      openingChecks: [true, true, true],
      closingChecks: [true, true, true, true, true],
    },
  }));
  const diary = getRecordStatus('diary', '2026-12-28');
  assert.equal(diary.status, 'completed');
  assert.equal(diary.overall, 'complete');
});
