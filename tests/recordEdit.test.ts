import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRecordEdit, editedLabel, recordEditDiff, replaceRecordById,
} from '../src/lib/recordEdit';

test('applyRecordEdit preserves id, createdAt and unknown legacy fields', () => {
  const original = {
    id: 'r1', createdAt: '2026-12-01T08:00:00.000Z', date: '2026-12-28',
    task: 'Mop floor', legacyField: { keep: true },
  };
  const edited = applyRecordEdit(original, { task: 'Mop + sanitise' } as never, 'Aroha', '2026-12-31T09:00:00.000Z');
  assert.equal(edited.id, 'r1');
  assert.equal(edited.createdAt, '2026-12-01T08:00:00.000Z');
  assert.deepEqual((edited as typeof original).legacyField, { keep: true });
  assert.equal(edited.task, 'Mop + sanitise');
  assert.equal(edited.editedAt, '2026-12-31T09:00:00.000Z');
  assert.equal(edited.editedBy, 'Aroha');
  assert.equal(original.task, 'Mop floor'); // original untouched
});

test('applyRecordEdit cannot re-id or backdate a record via the patch', () => {
  const edited = applyRecordEdit(
    { id: 'r1', createdAt: '2026-12-01T08:00:00.000Z', name: 'A' },
    { id: 'r2', createdAt: '2020-01-01T00:00:00.000Z', name: 'B' },
    'Sam', '2026-12-31T09:00:00.000Z',
  );
  assert.equal(edited.id, 'r1');
  assert.equal(edited.createdAt, '2026-12-01T08:00:00.000Z');
  assert.equal(edited.name, 'B');
});

test('replaceRecordById keeps order and other rows identical', () => {
  const a = { id: 'a', v: 1 }; const b = { id: 'b', v: 2 };
  const next = replaceRecordById([a, b], { id: 'b', v: 3 });
  assert.equal(next[0], a);
  assert.equal(next[1].v, 3);
});

test('recordEditDiff shows before → after, redacts and excludes', () => {
  const before = { id: '1', date: '2026-12-28', phone: '021 111', photoDataUrl: 'data:image/jpeg;base64,xx', ok: true };
  const after = { ...before, date: '2026-12-29', phone: '021 222', photoDataUrl: 'data:image/jpeg;base64,yy', ok: false };
  const diff = recordEditDiff(before, after, { redact: ['phone'], exclude: ['photoDataUrl'] });
  assert.match(diff, /date: 2026-12-28 → 2026-12-29/);
  assert.match(diff, /phone updated/);
  assert.ok(!diff.includes('021'));
  assert.ok(!diff.includes('base64'));
  assert.match(diff, /ok: Yes → No/);
});

test('recordEditDiff reports a no-op save honestly', () => {
  assert.equal(recordEditDiff({ id: '1', a: 'x' }, { id: '1', a: 'x' }), 'no fields changed');
});

test('editedLabel only for edited records', () => {
  assert.equal(editedLabel({}), '');
  assert.equal(editedLabel(undefined), '');
  assert.equal(
    editedLabel({ editedAt: '2026-12-31T09:00:00.000Z', editedBy: 'Aroha' }),
    'Edited by Aroha · 2026-12-31',
  );
});
