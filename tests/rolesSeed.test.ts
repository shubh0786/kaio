import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
installLocalStorageStub();
import { canCompleteCheck, roleOfStaffRow } from '../src/lib/roles';
import { MAJESTIC_SEED, importMajesticSeed } from '../src/lib/majesticSeed';
import { load } from '../src/lib/storage';
import { STORAGE_KEYS } from '../src/lib/storageKeys';

test('role from staff row: manager tick or position', () => {
  assert.equal(roleOfStaffRow({ isManager: true }), 'manager');
  assert.equal(roleOfStaffRow({ position: 'Manager' }), 'manager');
  assert.equal(roleOfStaffRow({ position: 'Employee' }), 'staff');
  assert.equal(roleOfStaffRow(undefined), 'staff');
});

test('missed/overdue checks are manager-only', () => {
  assert.equal(canCompleteCheck('staff', true), false);
  assert.equal(canCompleteCheck('staff', false), true);
  assert.equal(canCompleteCheck('manager', true), true);
  assert.equal(canCompleteCheck('manager', false), true);
});

test('Majestic seed is additive and idempotent', () => {
  const first = importMajesticSeed();
  assert.equal(first.teamAdded, MAJESTIC_SEED.team.length);
  assert.equal(first.suppliersAdded, MAJESTIC_SEED.suppliers.length);
  assert.equal(first.unitsAdded, MAJESTIC_SEED.fridges.length + MAJESTIC_SEED.freezers.length);
  const second = importMajesticSeed();
  assert.deepEqual(
    [second.teamAdded, second.suppliersAdded, second.unitsAdded], [0, 0, 0]);
  const staff = load<{ name: string; isManager?: boolean }[]>(STORAGE_KEYS.staffList, []);
  assert.equal(staff.find((s) => s.name === 'Shivam Singh')?.isManager, true);
  assert.equal(MAJESTIC_SEED.accountedTasks, 102);
  assert.equal(MAJESTIC_SEED.chompActiveTasks, 103);
});
