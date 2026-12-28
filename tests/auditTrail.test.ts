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

/* ---- Phase 0 hash chain ---- */
import {
  auditChainCheckpoint,
  verifyAuditTrail,
  AUDIT_GENESIS_PREV_HASH,
} from '../src/lib/auditTrail';

function storedRecords(): AuditEntry[] {
  return JSON.parse(store.getItem('kaio-audit-trail-v1') ?? '[]') as AuditEntry[];
}
function storeRecords(records: AuditEntry[]) {
  store.setItem('kaio-audit-trail-v1', JSON.stringify(records));
}

test('new entries are hash-chained with monotonic seq from genesis', () => {
  const first = appendAudit(signed, 'temps', 'ref-a', 'create', 'first');
  const second = appendAudit(signed, 'temps', 'ref-b', 'edit', 'second');
  assert.equal(first.seq, 1);
  assert.equal(first.prevHash, AUDIT_GENESIS_PREV_HASH);
  assert.match(first.hash ?? '', /^[0-9a-f]{64}$/);
  assert.equal(second.seq, 2);
  assert.equal(second.prevHash, first.hash);

  const verification = verifyAuditTrail();
  assert.equal(verification.status, 'valid');
  assert.equal(verification.ok, true);
  assert.equal(verification.headSeq, 2);
  assert.equal(verification.headHash, second.hash);
  // Checkpoint/genesis marker is stored but never listed as an entry.
  assert.ok(auditChainCheckpoint());
  assert.equal(listAuditTrail().length, 2);
});

test('editing a chained entry breaks verification', () => {
  appendAudit(signed, 'temps', 'ref-a', 'create', 'Logged 9.1°C');
  appendAudit(signed, 'corrective', 'ca-1', 'create', 'Moved to chiller');
  const records = storedRecords();
  records[1] = { ...records[1], detail: 'Logged 3.1°C' }; // backdate the temp
  storeRecords(records);
  const verification = verifyAuditTrail();
  assert.equal(verification.status, 'broken');
  assert.equal(verification.ok, false);
  assert.match(verification.issues.join(' '), /does not match its hash/);
});

test('deleting a chained entry breaks verification (sequence gap)', () => {
  appendAudit(signed, 'temps', 'ref-a', 'create', 'first');
  appendAudit(signed, 'temps', 'ref-b', 'create', 'second');
  appendAudit(signed, 'temps', 'ref-c', 'create', 'third');
  storeRecords(storedRecords().filter((e) => e.detail !== 'second'));
  const verification = verifyAuditTrail();
  assert.equal(verification.status, 'broken');
  assert.match(verification.issues.join(' '), /gap|does not link/);
});

test('legacy entries are anchored, not broken; editing them is detected', () => {
  const legacy: AuditEntry[] = [
    entry({ id: 'legacy-2', at: '2026-12-24T00:00:00.000Z', detail: 'older legacy' }),
    entry({ id: 'legacy-1', at: '2026-12-23T00:00:00.000Z', detail: 'oldest legacy' }),
  ];
  storeRecords(legacy);
  assert.equal(verifyAuditTrail().status, 'legacy-only');

  const chained = appendAudit(signed, 'temps', 'ref', 'create', 'first chained');
  assert.equal(chained.seq, 1);
  assert.match(chained.prevHash ?? '', /^legacy:[0-9a-f]{64}:2$/);
  let verification = verifyAuditTrail();
  assert.equal(verification.status, 'valid-with-legacy');
  assert.equal(verification.legacyEntries, 2);
  assert.equal(listAuditTrail().length, 3); // legacy data untouched

  const records = storedRecords();
  const idx = records.findIndex((e) => e.id === 'legacy-1');
  records[idx] = { ...records[idx], detail: 'rewritten legacy' };
  storeRecords(records);
  verification = verifyAuditTrail();
  assert.equal(verification.status, 'broken');
  assert.match(verification.issues.join(' '), /legacy/);
});

test('eviction past the cap keeps a checkpoint anchor; chain still verifies', () => {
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
  storeRecords(seed);
  // First chained entry anchors 2000 legacy, evicting the oldest legacy.
  appendAudit(signed, 'temps', 'ref', 'create', 'chained 1');
  appendAudit(signed, 'temps', 'ref', 'create', 'chained 2');
  appendAudit(signed, 'temps', 'ref', 'create', 'chained 3');

  const all = listAuditTrail();
  assert.equal(all.length, 2000);
  const checkpoint = auditChainCheckpoint();
  assert.ok(checkpoint);
  assert.equal(checkpoint.evictedCount, 3);
  assert.equal(checkpoint.legacyEvicted, 3);
  assert.equal(checkpoint.legacyCount, 2000);
  const verification = verifyAuditTrail();
  assert.equal(verification.ok, true, verification.issues.join('; '));
  assert.equal(verification.headSeq, 3);
});

test('eviction of chained entries advances the checkpoint seq/hash', async () => {
  const { chainAuditEntry, computeAuditEntryHash, verifyAuditEntries } =
    await import('../src/lib/auditTrail');
  // Fabricate a full chained trail seq 1..2000 (newest first).
  const chained: AuditEntry[] = [];
  let prevHash: string = AUDIT_GENESIS_PREV_HASH;
  for (let seq = 1; seq <= 2000; seq++) {
    const e: AuditEntry = {
      id: `audit-${seq}`, at: '2026-01-01T00:00:00.000Z', who: 'Seed',
      signed: false, module: 'temps', refId: 'ref', action: 'create',
      detail: `entry ${seq}`, seq, prevHash,
    };
    e.hash = computeAuditEntryHash(e);
    prevHash = e.hash;
    chained.push(e);
  }
  // A sealed genesis checkpoint, as the first append would have stored.
  const genesis = chainAuditEntry([], null, entry({ id: 'genesis-draft' }));
  const checkpoint = genesis.records.find((e) => e.kind === 'checkpoint') ?? null;
  const result = chainAuditEntry(
    [...chained].reverse(), // newest first, as stored
    checkpoint,
    entry({ id: 'audit-2001', detail: 'entry 2001' }),
  );
  assert.equal(result.entry.seq, 2001);
  assert.equal(result.evicted, 1);
  const cp = result.records.find((e) => e.kind === 'checkpoint');
  assert.equal(cp?.seq, 1); // seq 1 evicted, anchor advanced to it
  assert.equal(cp?.hash, chained[0].hash);
  const verification = verifyAuditEntries(
    result.records.filter((e) => e.kind !== 'checkpoint'),
    cp ?? null,
  );
  assert.equal(verification.ok, true, verification.issues.join('; '));
  assert.equal(verification.headSeq, 2001);
  assert.equal(verification.evictedCount, 1);
});
