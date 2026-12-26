import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OPS_KEYS, addDaysKey, applyPrepTemplate, buildLabels, dayName, findShiftConflicts,
  formatDayLabel, formatNZD, groupShiftsByDay, isDateKey, isInWeek, labelStatus,
  labelUseBy, prepForDate, prepProgress, reorderEstTotal, reorderList, reorderListText,
  rosterHoursByStaff, sanitizeLabels, sanitizePrepItems, sanitizePrepTemplates,
  sanitizeShifts, sanitizeStockItems, sanitizeWasteEntries, shiftHours, shiftsForWeek,
  templateFromPrep, togglePrepDone, uncountedStock, validateLabelInput, validateShift,
  validateStockItem, validateWasteEntry, wasteCost, wasteForWeek, wasteTotals,
  weekDays, weekStartKey,
  type PrepItem, type RosterShift, type StockItem, type WasteEntry,
} from '../src/lib/managerOps';

const shift = (over: Partial<RosterShift> = {}): RosterShift => ({
  id: 's1', staffName: 'Aroha', date: '2026-12-28', start: '07:00', end: '15:00', role: '', notes: '', ...over,
});
const prep = (over: Partial<PrepItem> = {}): PrepItem => ({
  id: 'p1', date: '2026-12-28', name: 'Aioli', qty: '2 tubs', notes: '',
  done: false, doneBy: '', doneAt: '', ...over,
});
const stock = (over: Partial<StockItem> = {}): StockItem => ({
  id: 'k1', name: 'Milk', unit: 'L', parLevel: 20, count: null, unitCost: null,
  supplier: '', lastCountedAt: '', lastCountedBy: '', ...over,
});
const waste = (over: Partial<WasteEntry> = {}): WasteEntry => ({
  id: 'w1', date: '2026-12-28', item: 'Milk', qty: 2, unit: 'L',
  reason: 'Expired / use-by passed', cost: 6.5, recordedBy: 'Aroha', notes: '', ...over,
});

test('ops keys are kaio-prefixed so backup/restore includes them', () => {
  for (const key of Object.values(OPS_KEYS)) assert.match(key, /^kaio-ops-[a-z-]+-v1$/);
});

test('date keys: validation, add days across month/year, Monday week start', () => {
  assert.equal(isDateKey('2026-12-28'), true);
  assert.equal(isDateKey('2026-02-30'), false);
  assert.equal(isDateKey('28/12/2026'), false);
  assert.equal(addDaysKey('2026-12-31', 1), '2027-01-01');
  assert.equal(addDaysKey('2026-12-28', -7), '2026-12-21');
  // 2026-12-28 is a Monday; 2027-01-03 the Sunday of the same week.
  assert.equal(dayName('2026-12-28'), 'Mon');
  assert.equal(weekStartKey('2026-12-28'), '2026-12-28');
  assert.equal(weekStartKey('2027-01-03'), '2026-12-28');
  assert.equal(weekStartKey('2027-01-04'), '2027-01-04');
  assert.deepEqual(weekDays('2026-12-28'), [
    '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31',
    '2027-01-01', '2027-01-02', '2027-01-03',
  ]);
  assert.equal(isInWeek('2027-01-03', '2026-12-28'), true);
  assert.equal(isInWeek('2027-01-04', '2026-12-28'), false);
  assert.equal(formatDayLabel('2026-12-28'), 'Mon 28 Dec');
});

test('roster: validation, hours incl. overnight, week grouping, staff totals', () => {
  assert.equal(validateShift(shift()), null);
  assert.match(validateShift(shift({ staffName: ' ' }))!, /staff name/);
  assert.match(validateShift(shift({ start: '15:00', end: '15:00' }))!, /same time/);
  assert.match(validateShift(shift({ start: '7am' }))!, /start and end/);
  assert.equal(shiftHours(shift()), 8);
  assert.equal(shiftHours(shift({ start: '22:00', end: '02:00' })), 4);
  assert.equal(shiftHours(shift({ start: '07:30', end: '12:15' })), 4.75);

  const shifts = [
    shift(),
    shift({ id: 's2', date: '2026-12-29', start: '08:00', end: '12:00' }),
    shift({ id: 's3', staffName: 'Ben', date: '2026-12-28', start: '09:00', end: '17:00' }),
    shift({ id: 's4', date: '2027-01-05' }), // next week — excluded
  ];
  assert.deepEqual(shiftsForWeek(shifts, '2026-12-28').map((s) => s.id), ['s1', 's3', 's2']);
  const grouped = groupShiftsByDay(shifts, '2026-12-28');
  assert.equal(grouped.length, 7);
  assert.deepEqual(grouped[0].shifts.map((s) => s.id), ['s1', 's3']);
  assert.deepEqual(grouped[6].shifts, []);
  assert.deepEqual(rosterHoursByStaff(shifts, '2026-12-28'), [
    { staffName: 'Aroha', hours: 12, shifts: 2 },
    { staffName: 'Ben', hours: 8, shifts: 1 },
  ]);
});

test('roster: conflict detection is per-person and ignores the shift itself', () => {
  const existing = [shift(), shift({ id: 's2', staffName: 'Ben', start: '08:00', end: '16:00' })];
  assert.deepEqual(
    findShiftConflicts(existing, shift({ id: 'new', start: '14:00', end: '18:00' })).map((s) => s.id),
    ['s1'],
  );
  assert.deepEqual(findShiftConflicts(existing, shift({ id: 'new', start: '15:00', end: '19:00' })), []);
  assert.deepEqual(findShiftConflicts(existing, shift()), []); // editing itself
  assert.deepEqual(findShiftConflicts(existing, shift({ id: 'new', date: '2026-12-29' })), []);
});

test('prep: day list order, progress, tick stamps who/when and untick clears', () => {
  const items = [
    prep({ id: 'p2', name: 'Scones', done: true, doneBy: 'Ben' }),
    prep(),
    prep({ id: 'p3', date: '2026-12-29', name: 'Soup' }),
  ];
  assert.deepEqual(prepForDate(items, '2026-12-28').map((i) => i.id), ['p1', 'p2']);
  assert.deepEqual(prepProgress(items, '2026-12-28'), { done: 1, total: 2 });
  const ticked = togglePrepDone(items, 'p1', 'Aroha', '2026-12-28T07:05:00.000Z');
  assert.equal(ticked.find((i) => i.id === 'p1')?.doneBy, 'Aroha');
  const unticked = togglePrepDone(ticked, 'p1', 'Aroha', '2026-12-28T07:06:00.000Z');
  assert.deepEqual(
    (({ done, doneBy, doneAt }) => ({ done, doneBy, doneAt }))(unticked.find((i) => i.id === 'p1')!),
    { done: false, doneBy: '', doneAt: '' },
  );
});

test('prep templates: snapshot a day, apply without duplicating existing items', () => {
  const day = [prep(), prep({ id: 'p2', name: 'Scones', qty: '12', done: true, doneBy: 'Ben' })];
  const template = templateFromPrep('Weekday open', day, '2026-12-28');
  assert.deepEqual(template.items.map((i) => i.name), ['Aioli', 'Scones']);
  const target = [prep({ id: 'p9', date: '2026-12-29', name: 'aioli' })];
  const applied = applyPrepTemplate(target, template, '2026-12-29');
  assert.equal(applied.added, 1);
  assert.equal(applied.skipped, 1);
  const added = applied.items.find((i) => i.name === 'Scones');
  assert.equal(added?.date, '2026-12-29');
  assert.equal(added?.done, false);
  const again = applyPrepTemplate(applied.items, template, '2026-12-29');
  assert.equal(again.added, 0);
});

test('stock: reorder only counted-below-par, order qty, est cost, text list', () => {
  const items = [
    stock({ count: 6, unitCost: 2.1, supplier: 'Fonterra' }),
    stock({ id: 'k2', name: 'Coffee beans', unit: 'kg', parLevel: 5, count: 5 }), // at par — no order
    stock({ id: 'k3', name: 'Eggs', unit: 'tray', parLevel: 10, count: 2 }),
    stock({ id: 'k4', name: 'Flour', unit: 'kg', parLevel: 25, count: null }), // uncounted
  ];
  const lines = reorderList(items);
  assert.deepEqual(lines.map((l) => [l.item.name, l.orderQty]), [['Milk', 14], ['Eggs', 8]]);
  assert.equal(lines[0].estCost, 29.4);
  assert.equal(lines[1].estCost, null);
  assert.equal(reorderEstTotal(lines), 29.4);
  assert.deepEqual(uncountedStock(items).map((i) => i.name), ['Flour']);
  assert.match(reorderListText(lines, '2026-12-28'), /Milk: order 14 L \(have 6, par 20\) \(Fonterra\)/);
  assert.match(validateStockItem(stock({ parLevel: -1 }))!, /Par level/);
  assert.equal(validateStockItem(stock()), null);
});

test('labels: use-by from shelf life or override, copies capped, status', () => {
  const input = {
    kind: 'prep' as const, item: 'Aioli', prepDate: '2026-12-28',
    shelfLifeDays: 3, staffName: 'Aroha', copies: 4,
  };
  assert.equal(labelUseBy(input), '2026-12-31');
  assert.equal(labelUseBy({ ...input, useByDate: '2027-01-02' }), '2027-01-02');
  const labels = buildLabels(input, '2026-12-28T07:00:00.000Z');
  assert.equal(labels.length, 4);
  assert.ok(labels.every((l) => l.useByDate === '2026-12-31' && l.staffName === 'Aroha'));
  assert.equal(new Set(labels.map((l) => l.id)).size, 4);
  assert.equal(buildLabels({ ...input, copies: 500 }, 'x').length, 60);
  assert.equal(labelStatus(labels[0], '2026-12-30'), 'ok');
  assert.equal(labelStatus(labels[0], '2026-12-31'), 'use-today');
  assert.equal(labelStatus(labels[0], '2027-01-01'), 'expired');
  assert.match(validateLabelInput({ ...input, item: ' ' })!, /item name/);
  assert.match(validateLabelInput({ ...input, shelfLifeDays: -1 })!, /Shelf life/);
  assert.equal(validateLabelInput(input), null);
});

test('waste: cost calc, week filter, totals by reason and week', () => {
  assert.equal(wasteCost(2.5, 4.2, 99), 10.5);
  assert.equal(wasteCost(2.5, null, 7.25), 7.25);
  assert.match(validateWasteEntry(waste({ qty: 0 }))!, /Quantity/);
  assert.match(validateWasteEntry(waste({ cost: -1 }))!, /negative/);

  const entries = [
    waste(),
    waste({ id: 'w2', date: '2026-12-30', item: 'Scones', reason: 'Over-prepped', cost: 12 }),
    waste({ id: 'w3', date: '2027-01-03', item: 'Cream', cost: 3.5 }), // same week (Sun)
    waste({ id: 'w4', date: '2027-01-05', item: 'Ham', reason: 'Spoiled', cost: 20 }), // next week
  ];
  assert.deepEqual(wasteForWeek(entries, '2026-12-28').map((e) => e.id), ['w3', 'w2', 'w1']);
  const week = wasteTotals(wasteForWeek(entries, '2026-12-28'));
  assert.equal(week.totalCost, 22);
  assert.deepEqual(week.byReason.map((r) => [r.reason, r.cost]), [
    ['Over-prepped', 12],
    ['Expired / use-by passed', 10],
  ]);
  const all = wasteTotals(entries);
  assert.deepEqual(all.byWeek.map((w) => [w.weekStart, w.cost]), [
    ['2027-01-04', 20],
    ['2026-12-28', 22],
  ]);
  assert.equal(formatNZD(22), '$22.00');
});

test('sanitisers drop junk from localStorage and keep valid records', () => {
  assert.deepEqual(sanitizeShifts('nope'), []);
  assert.equal(sanitizeShifts([shift(), { staffName: '' }, null, 42]).length, 1);
  assert.equal(sanitizePrepItems([prep(), { name: 'No date' }]).length, 1);
  assert.equal(sanitizePrepTemplates([{ name: 'Open', items: [{ name: 'Aioli' }, { name: '' }] }])[0].items.length, 1);
  assert.deepEqual(sanitizePrepTemplates([{ items: [] }]), []);
  const keptStock = sanitizeStockItems([stock({ count: 'six' as unknown as number }), { name: '' }]);
  assert.equal(keptStock.length, 1);
  assert.equal(keptStock[0].count, null); // non-numeric count → uncounted, not NaN
  assert.equal(sanitizeLabels([{ item: 'Aioli', prepDate: '2026-12-28', useByDate: 'bad' }]).length, 0);
  assert.equal(sanitizeWasteEntries([waste(), waste({ id: 'w2', qty: 0 })]).length, 1);
});
