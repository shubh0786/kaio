import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
import {
  MAJESTIC_GROUPS, MAJESTIC_UNITS, chompGroup, chompGroupsForSegment,
  chompTemplateSummary, completeAllItemIds, dueChompItems, groupProgress,
  isGroupComplete, isItemDueAt, majesticUnits,
} from '../src/lib/chompTemplate';
import { seedDemoVenue } from '../src/lib/demoMode';
import { STORAGE_KEYS } from '../src/lib/storageKeys';

test('Majestic units: 5 named fridges + 3 freezers, walk order, sane ranges', () => {
  assert.deepEqual(
    MAJESTIC_UNITS.map((u) => u.name),
    ['Prep', 'Fridge', 'Storage', 'Milk', 'Drink', 'Freezer 1', 'Freezer 2', 'Chest Freezer'],
  );
  assert.deepEqual(MAJESTIC_UNITS.map((u) => u.walkOrder), [1, 2, 3, 4, 5, 6, 7, 8]);
  for (const u of MAJESTIC_UNITS) {
    assert.ok(u.minTemp < u.maxTemp, `${u.name} range ordered`);
    if (u.kind === 'fridge') assert.ok(u.minTemp >= 0 && u.maxTemp <= 5, `${u.name} chilled 0-5`);
    else assert.ok(u.maxTemp <= -18, `${u.name} frozen at/below -18`);
  }
  assert.equal(new Set(MAJESTIC_UNITS.map((u) => u.id)).size, 8, 'unit ids unique');
  // Plain copies for storage carry no template-only fields.
  assert.deepEqual(Object.keys(majesticUnits()[0]).sort(), ['id', 'maxTemp', 'minTemp', 'name']);
});

test('groups: all seven, Closing has exactly 15 tick items, ids unique', () => {
  assert.deepEqual(
    MAJESTIC_GROUPS.map((g) => g.id),
    ['opening', 'closing', 'temp-checks', 'facility', 'staffing', 'daily-cleaning', 'weekly-cleaning'],
  );
  const closing = chompGroup('closing');
  assert.equal(closing.items.length, 15);
  assert.ok(closing.items.every((i) => i.kind === 'tick' && i.segment === 'pm' && i.frequency === 'daily'));
  const allIds = MAJESTIC_GROUPS.flatMap((g) => g.items.map((i) => i.id));
  assert.equal(new Set(allIds).size, allIds.length, 'item ids unique across groups');
  for (const g of MAJESTIC_GROUPS) {
    assert.match(g.dueTime, /^\d{2}:\d{2}$/);
    assert.ok(g.items.length > 0, `${g.id} has items`);
    for (const i of g.items) assert.match(i.dueTime, /^\d{2}:\d{2}$/);
  }
});

test('facility: Rubbish Bins daily-pm, Grill & Hobs and Fridges daily-am', () => {
  const facility = chompGroup('facility');
  assert.deepEqual(
    facility.items.map((i) => [i.label, i.frequency, i.segment]),
    [
      ['Rubbish Bins', 'daily', 'pm'],
      ['Grill & Hobs', 'daily', 'am'],
      ['Fridges', 'daily', 'am'],
    ],
  );
  // Mixed-segment group surfaces in both segment views.
  assert.ok(chompGroupsForSegment('am').some((g) => g.id === 'facility'));
  assert.ok(chompGroupsForSegment('pm').some((g) => g.id === 'facility'));
});

test('temp checks: one daily-am temp item per unit, guided id convention', () => {
  const temps = chompGroup('temp-checks');
  assert.equal(temps.items.length, 8);
  assert.deepEqual(temps.items.map((i) => i.unitId), majesticUnits().map((u) => u.id));
  assert.ok(temps.items.every((i) => i.kind === 'temp' && i.frequency === 'daily' && i.segment === 'am'));
  const due = dueChompItems(8).filter((d) => d.groupId === 'temp-checks');
  assert.deepEqual(due.map((d) => d.id), majesticUnits().map((u) => `temp-${u.id}`));
});

test('cleaning checklists: Complete All ticks everything, one untick breaks it', () => {
  for (const id of ['daily-cleaning', 'weekly-cleaning'] as const) {
    const g = chompGroup(id);
    assert.equal(g.completeAll, true);
    assert.ok(g.items.every((i) => i.frequency === g.frequency));
    const all = completeAllItemIds(g);
    assert.deepEqual(all, g.items.map((i) => i.id));
    assert.equal(isGroupComplete(g, all), true);
    assert.equal(isGroupComplete(g, all.slice(1)), false, 'unticking one item incompletes the group');
    assert.deepEqual(groupProgress(g, all.slice(1)), { done: g.items.length - 1, total: g.items.length, complete: false });
  }
  assert.equal(chompGroup('daily-cleaning').frequency, 'daily');
  assert.equal(chompGroup('weekly-cleaning').frequency, 'weekly');
  // Non-cleaning groups do not offer Complete All.
  assert.deepEqual(completeAllItemIds(chompGroup('closing')), []);
});

test('due items: am due in the morning, pm joins from 3pm, checked are skipped', () => {
  const morning = dueChompItems(8);
  assert.ok(morning.length > 0 && morning.every((d) => d.segment === 'am'));
  assert.ok(!morning.some((d) => d.groupId === 'closing'));
  const closingTime = dueChompItems(16);
  assert.equal(closingTime.filter((d) => d.groupId === 'closing').length, 15);
  assert.ok(closingTime.some((d) => d.itemId === 'facility-rubbish-bins'));
  const checked = new Set(morning.map((d) => d.itemId));
  assert.ok(dueChompItems(8, checked).length === 0);
  const pmItem = chompGroup('closing').items[0];
  assert.equal(isItemDueAt(pmItem, 14), false);
  assert.equal(isItemDueAt(pmItem, 15), true);
});

test('summary counts match the template data', () => {
  const s = chompTemplateSummary();
  assert.deepEqual([s.units, s.fridges, s.freezers, s.groups, s.tempItems], [8, 5, 3, 7, 8]);
  assert.equal(s.items, s.tickItems + s.tempItems);
});

test('demo seed: 8 Majestic units in walk order, yesterday readings in range', () => {
  const stub = installLocalStorageStub();
  seedDemoVenue(new Date('2026-12-25T20:57:00'));
  const units = JSON.parse(stub.getItem(STORAGE_KEYS.tempUnits)!);
  assert.deepEqual(units.map((u: { name: string }) => u.name),
    ['Prep', 'Fridge', 'Storage', 'Milk', 'Drink', 'Freezer 1', 'Freezer 2', 'Chest Freezer']);
  assert.deepEqual(JSON.parse(stub.getItem(STORAGE_KEYS.unitWalkOrder)!), units.map((u: { id: string }) => u.id));
  const records = JSON.parse(stub.getItem(STORAGE_KEYS.tempRecords)!);
  assert.equal(records.length, 8);
  for (const r of records) {
    const unit = units.find((u: { id: string }) => u.id === r.unitId);
    assert.equal(r.date, '2026-12-24', 'yesterday only, today fully due');
    const t = Number(r.temperature);
    assert.ok(t >= unit.minTemp && t <= unit.maxTemp, `${unit.name} seed reading in range`);
  }
  // Generated setup tasks expand to one temp task per seeded unit.
  const config = JSON.parse(stub.getItem(STORAGE_KEYS.setupConfig)!);
  assert.equal(config.generatedTasks.filter((t: { kind: string }) => t.kind === 'temperatures').length, 8);
});
