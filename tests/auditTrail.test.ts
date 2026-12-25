import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendAudit,
  listAuditTrail,
  filterAuditTrail,
  auditModuleLabel,
  type AuditEntry,
} from '../src/lib/auditTrail';
import type { SignOff } from '../src/lib/pinAuth';
import { installLocalStorageStub, type LocalStorageStub } from './localStorageStub';

let store: LocalStorageStub;
beforeEach(() => {
  store = installLocalStorageStub();
});

const signed: SignOff = { staffName: 'Shubh', signed: true, signedAt: '2026-12-25T00:00:00.000Z' };
const unsigned: SignOff = { staffName: '', signed: false, signedAt: '2026-12-25T00:00:00.000Z' };

test('appendAudit records who/when/what and persists it', () => {
  const entry = appendAudit(signed, 'temps', 'fridge-1-2026-12-25', 'create', 'Logged 3.5°C');
  assert.equal(entry.who, 'Shubh');
  assert.equal(entry.signed, true);
  assert.equal(entry.module, 'temps');
  assert.equal(entry.refId, 'fridge-1-2026-12-25');
  assert.equal(entry.action, 'create');
  assert.ok(entry.id.startsWith('audit-'));
  assert.ok(!Number.isNaN(Date.parse(entry.at)));

  const all = listAuditTrail();
  assert.equal(all.length, 1);
  assert.deepEqual(all[0], entry);
});

test('unsigned sign-off falls back to "Recorder"', () => {
  const entry = appendAudit(unsigned, 'corrective', 'ca-1', 'edit', 'Updated action');
  assert.equal(entry.who, 'Recorder');
  assert.equal(entry.signed, false);
});

test('trail is append-only and newest first; listAuditTrail can filter by refId', () => {
  appendAudit(signed, 'temps', 'ref-a', 'create', 'first');
  appendAudit(signed, 'temps', 'ref-b', 'create', 'second');
  appendAudit(signed, 'corrective', 'ref-a', 'edit', 'third');

  const all = listAuditTrail();
  assert.deepEqual(all.map((e) => e.detail), ['third', 'second', 'first']);
  assert.deepEqual(listAuditTrail('ref-a').map((e) => e.detail), ['third', 'first']);
  assert.deepEqual(listAuditTrail('nope'), []);
});

test('listAuditTrail tolerates corrupt or malformed stored data', () => {
  store.setItem('kaio-audit-trail-v1', '{broken');
  assert.deepEqual(listAuditTrail(), []);

  store.setItem('kaio-audit-trail-v1', JSON.stringify([{ nope: true }, null, 'x']));
  assert.deepEqual(listAuditTrail(), []);
});

test('trail is capped at 2000 entries, keeping the newest', () => {
  const seed: AuditEntry[] = Array.from({ length: 2000 }, (_, i) => ({
    id: `audit-seed-${i}`,
    at: '2026-01-01T00:00:00.000Z',
    who: 'Seed',
    signed: false,
    module: 'temps',
    refId: 'ref',
    action: 'create',
    detail: `seed ${i}`,
  }));
  store.setItem('kaio-audit-trail-v1', JSON.stringify(seed));

  appendAudit(signed, 'temps', 'ref', 'create', 'newest');
  const all = listAuditTrail();
  assert.equal(all.length, 2000);
  assert.equal(all[0].detail, 'newest');
});

function entry(overrides: Partial<AuditEntry>): AuditEntry {
  return {
    id: 'audit-x',
    at: '2026-12-25T00:00:00.000Z',
    who: 'Shubh',
    signed: true,
    module: 'temps',
    refId: 'ref-1',
    action: 'create',
    detail: 'Logged 3.5°C',
    ...overrides,
  };
}

test('filterAuditTrail sorts newest first without mutating the input', () => {
  const entries = [
    entry({ id: 'old', at: '2026-12-24T00:00:00.000Z' }),
    entry({ id: 'new', at: '2026-12-25T00:00:00.000Z' }),
  ];
  assert.deepEqual(filterAuditTrail(entries).map((e) => e.id), ['new', 'old']);
  assert.deepEqual(entries.map((e) => e.id), ['old', 'new']);
});

test('filterAuditTrail filters by module, action and signedOnly', () => {
  const entries = [
    entry({ id: 'a', module: 'temps', action: 'create', signed: true }),
    entry({ id: 'b', module: 'corrective', action: 'edit', signed: false }),
    entry({ id: 'c', module: 'temps', action: 'edit', signed: false }),
  ];
  assert.deepEqual(filterAuditTrail(entries, { module: 'temps' }).map((e) => e.id), ['a', 'c']);
  assert.deepEqual(filterAuditTrail(entries, { module: 'all' }).length, 3);
  assert.deepEqual(filterAuditTrail(entries, { action: 'edit' }).map((e) => e.id), ['b', 'c']);
  assert.deepEqual(filterAuditTrail(entries, { action: 'all' }).length, 3);
  assert.deepEqual(filterAuditTrail(entries, { signedOnly: true }).map((e) => e.id), ['a']);
});

test('filterAuditTrail query matches detail, who, module and refId case-insensitively', () => {
  const entries = [
    entry({ id: 'a', detail: 'Logged 9.1°C out of range', who: 'Shubh', refId: 'fridge-1' }),
    entry({ id: 'b', detail: 'Cleaned bench', who: 'Shivam', module: 'corrective', refId: 'ca-9' }),
  ];
  assert.deepEqual(filterAuditTrail(entries, { query: 'OUT OF RANGE' }).map((e) => e.id), ['a']);
  assert.deepEqual(filterAuditTrail(entries, { query: 'shivam' }).map((e) => e.id), ['b']);
  assert.deepEqual(filterAuditTrail(entries, { query: 'corrective' }).map((e) => e.id), ['b']);
  assert.deepEqual(filterAuditTrail(entries, { query: 'fridge-1' }).map((e) => e.id), ['a']);
  assert.deepEqual(filterAuditTrail(entries, { query: '  ' }).length, 2);
  assert.deepEqual(filterAuditTrail(entries, { query: 'nothing-matches' }), []);
});

test('auditModuleLabel maps known modules and passes through unknown ones', () => {
  assert.equal(auditModuleLabel('temps'), 'Temperatures');
  assert.equal(auditModuleLabel('corrective'), 'Corrective actions');
  assert.equal(auditModuleLabel('diary'), 'Daily diary');
  assert.equal(auditModuleLabel('something-else'), 'something-else');
});
