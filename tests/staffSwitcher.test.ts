import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isCurrentRecorder, parseStaffList, recorderChipLabel, staffInitials,
} from '../src/lib/staffSwitcher';

test('parseStaffList reads cafe-staff-list rows in order', () => {
  const staff = parseStaffList([
    { id: 's1', name: 'Aroha Ngata', position: 'Manager', isManager: true, email: 'a@x.nz' },
    { id: 's2', name: 'Ben Carter', position: 'Barista' },
  ]);
  assert.deepEqual(staff, [
    { id: 's1', name: 'Aroha Ngata', position: 'Manager', isManager: true },
    { id: 's2', name: 'Ben Carter', position: 'Barista' },
  ]);
});

test('parseStaffList drops blank, archived, inactive and duplicate rows', () => {
  const staff = parseStaffList([
    { id: 's1', name: 'Aroha' },
    { id: 's2', name: '  ' },
    { id: 's3', name: 'Gone', archived: true },
    { id: 's4', name: 'Off', active: false },
    { id: 's1', name: 'Aroha Clone' },
    { id: 's9', name: 'aroha' },
    'not-a-row',
    null,
    { name: 'No Id' },
  ]);
  assert.deepEqual(staff.map((s) => s.name), ['Aroha', 'No Id']);
  assert.equal(staff[1].id, 'name:no id');
});

test('parseStaffList tolerates corrupt storage values', () => {
  assert.deepEqual(parseStaffList(null), []);
  assert.deepEqual(parseStaffList('nope'), []);
  assert.deepEqual(parseStaffList({}), []);
});

test('current recorder, initials and chip label', () => {
  assert.equal(isCurrentRecorder({ id: '1', name: 'Aroha Ngata' }, ' aroha ngata '), true);
  assert.equal(isCurrentRecorder({ id: '1', name: 'Aroha' }, ''), false);
  assert.equal(staffInitials('Aroha Ngata'), 'AN');
  assert.equal(staffInitials('Ben'), 'BE');
  assert.equal(staffInitials(''), '?');
  assert.equal(recorderChipLabel('Aroha Ngata'), 'Aroha');
  assert.equal(recorderChipLabel(''), 'Who’s on?');
});
