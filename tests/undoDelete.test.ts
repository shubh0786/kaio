import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  UNDO_WINDOW_MS,
  deleteListItemWithUndo,
  deleteWithUndo,
  expireAllPendingDeletes,
  listPendingDeletes,
  setDefaultUndoNotifier,
  toastNotifier,
  type UndoNotice,
  type UndoTimers,
} from '../src/lib/undoDelete';

/** Manual clock: timers fire only when advance() passes their deadline. */
class FakeTimers implements UndoTimers {
  private now = 0;
  private seq = 0;
  private queue = new Map<number, { at: number; callback: () => void }>();

  setTimeout = (callback: () => void, ms: number): unknown => {
    this.seq += 1;
    this.queue.set(this.seq, { at: this.now + ms, callback });
    return this.seq;
  };

  clearTimeout = (handle: unknown): void => {
    this.queue.delete(handle as number);
  };

  advance(ms: number): void {
    this.now += ms;
    for (;;) {
      const due = [...this.queue.entries()]
        .filter(([, t]) => t.at <= this.now)
        .sort((a, b) => a[1].at - b[1].at);
      if (due.length === 0) return;
      for (const [id, t] of due) {
        this.queue.delete(id);
        t.callback();
      }
    }
  }
}

interface Rec {
  id: string;
  name: string;
  meta?: { note: string };
}

function makeStore(initial: Rec[]) {
  let items = initial;
  const persisted: string[][] = [];
  return {
    getItems: () => items,
    persist: (next: Rec[]) => {
      items = next;
      persisted.push(next.map((r) => r.id));
    },
    ids: () => items.map((r) => r.id),
    items: () => items,
    persisted,
  };
}

const seed = (): Rec[] => [
  { id: 'a', name: 'Alpha' },
  { id: 'b', name: 'Bravo', meta: { note: 'keep me' } },
  { id: 'c', name: 'Charlie' },
  { id: 'd', name: 'Delta' },
];

afterEach(() => {
  expireAllPendingDeletes();
  setDefaultUndoNotifier(null);
});

test('delete → undo restores the exact record at its original position', () => {
  const timers = new FakeTimers();
  const store = makeStore(seed());
  const notices: UndoNotice[] = [];
  const audit: string[] = [];

  const pending = deleteListItemWithUndo({
    label: 'Bravo',
    id: 'b',
    getItems: store.getItems,
    persist: store.persist,
    notify: (n) => notices.push(n),
    timers,
    onDelete: (removed, index) => audit.push(`delete:${removed.id}@${index}`),
    onUndo: (removed, index) => audit.push(`undo:${removed.id}@${index}`),
    onExpire: (removed) => audit.push(`expire:${removed.id}`),
  });

  assert.ok(pending);
  assert.equal(pending.state, 'pending');
  assert.deepEqual(store.ids(), ['a', 'c', 'd']); // gone immediately
  assert.deepEqual(audit, ['delete:b@1']);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].message, 'Bravo deleted');
  assert.equal(notices[0].durationMs, UNDO_WINDOW_MS);
  assert.equal(UNDO_WINDOW_MS, 8000);

  // Undo via the toast affordance, as the UI would.
  assert.equal(notices[0].undo(), true);
  assert.equal(pending.state, 'undone');
  assert.deepEqual(store.ids(), ['a', 'b', 'c', 'd']); // original position
  assert.deepEqual(store.items()[1], { id: 'b', name: 'Bravo', meta: { note: 'keep me' } });
  assert.deepEqual(audit, ['delete:b@1', 'undo:b@1']);
  assert.deepEqual(listPendingDeletes(), []);

  // Window passing afterwards changes nothing; double undo is a no-op.
  timers.advance(UNDO_WINDOW_MS + 1000);
  assert.equal(pending.undo(), false);
  assert.deepEqual(store.ids(), ['a', 'b', 'c', 'd']);
  assert.deepEqual(audit, ['delete:b@1', 'undo:b@1']);
});

test('delete → expire stays deleted, fires onExpire once, undo then refused', () => {
  const timers = new FakeTimers();
  const store = makeStore(seed());
  const audit: string[] = [];

  const pending = deleteListItemWithUndo({
    label: 'Charlie',
    id: 'c',
    getItems: store.getItems,
    persist: store.persist,
    notify: () => {},
    timers,
    onDelete: (r) => audit.push(`delete:${r.id}`),
    onUndo: (r) => audit.push(`undo:${r.id}`),
    onExpire: (r) => audit.push(`expire:${r.id}`),
  });
  assert.ok(pending);
  assert.deepEqual(store.ids(), ['a', 'b', 'd']);

  timers.advance(UNDO_WINDOW_MS - 1);
  assert.equal(pending.state, 'pending');
  timers.advance(1);
  assert.equal(pending.state, 'expired');
  assert.deepEqual(store.ids(), ['a', 'b', 'd']); // stays deleted
  assert.deepEqual(audit, ['delete:c', 'expire:c']);
  assert.equal(pending.undo(), false);
  assert.equal(pending.expire(), false);
  assert.deepEqual(audit, ['delete:c', 'expire:c']);
  assert.deepEqual(listPendingDeletes(), []);
});

test('second delete while first is pending: independent windows, either undo order', () => {
  const timers = new FakeTimers();
  const store = makeStore(seed());
  const audit: string[] = [];
  const hooks = {
    getItems: store.getItems,
    persist: store.persist,
    notify: () => {},
    timers,
    onDelete: (r: Rec) => audit.push(`delete:${r.id}`),
    onUndo: (r: Rec) => audit.push(`undo:${r.id}`),
    onExpire: (r: Rec) => audit.push(`expire:${r.id}`),
  };

  const first = deleteListItemWithUndo({ label: 'Bravo', id: 'b', ...hooks });
  timers.advance(3000);
  const second = deleteListItemWithUndo({ label: 'Charlie', id: 'c', ...hooks });
  assert.ok(first && second);
  assert.deepEqual(store.ids(), ['a', 'd']);
  assert.equal(listPendingDeletes().length, 2);

  // First window elapses; the second is still undoable.
  timers.advance(UNDO_WINDOW_MS - 3000);
  assert.equal(first.state, 'expired');
  assert.equal(second.state, 'pending');
  assert.equal(second.undo(), true);
  // Charlie returns between Alpha and Delta (its neighbours at delete time
  // were Alpha/Delta once Bravo was already gone).
  assert.deepEqual(store.ids(), ['a', 'c', 'd']);
  assert.deepEqual(audit, ['delete:b', 'delete:c', 'expire:b', 'undo:c']);
});

test('interleaved deletes undone in forward order restore original order', () => {
  const timers = new FakeTimers();
  const store = makeStore(seed());
  const base = { getItems: store.getItems, persist: store.persist, notify: () => {}, timers };

  const first = deleteListItemWithUndo({ label: 'Bravo', id: 'b', ...base });
  const second = deleteListItemWithUndo({ label: 'Charlie', id: 'c', ...base });
  assert.ok(first && second);
  assert.deepEqual(store.ids(), ['a', 'd']);

  // Undo in the order deleted (not reverse): neighbour anchoring must
  // still produce a,b,c,d rather than a,c,b,d.
  assert.equal(first.undo(), true);
  assert.equal(second.undo(), true);
  assert.deepEqual(store.ids(), ['a', 'b', 'c', 'd']);
});

test('undo after other edits inserts beside original neighbours, never duplicates', () => {
  const timers = new FakeTimers();
  const store = makeStore(seed());
  const base = { getItems: store.getItems, persist: store.persist, notify: () => {}, timers };

  const pending = deleteListItemWithUndo({ label: 'Bravo', id: 'b', ...base });
  assert.ok(pending);
  store.persist([{ id: 'z', name: 'Zulu' }, ...store.items()]); // unrelated add meanwhile
  assert.equal(pending.undo(), true);
  assert.deepEqual(store.ids(), ['z', 'a', 'b', 'c', 'd']);
});

test('missing id is a no-op: null, no persist, no notify, no audit', () => {
  const store = makeStore(seed());
  let notified = 0;
  let audited = 0;
  const pending = deleteListItemWithUndo({
    label: 'Nope',
    id: 'nope',
    getItems: store.getItems,
    persist: store.persist,
    notify: () => { notified += 1; },
    timers: new FakeTimers(),
    onDelete: () => { audited += 1; },
  });
  assert.equal(pending, null);
  assert.deepEqual(store.ids(), ['a', 'b', 'c', 'd']);
  assert.deepEqual(store.persisted, []);
  assert.equal(notified, 0);
  assert.equal(audited, 0);
});

test('generic deleteWithUndo: cascade snapshot, audit order, custom message/window', () => {
  const timers = new FakeTimers();
  const methods = [{ id: 'm1' }, { id: 'm2' }];
  let checks = [{ id: 'k1', dishId: 'm1' }, { id: 'k2', dishId: 'm2' }];
  let liveMethods = [...methods];
  const snapshotChecks = checks.filter((c) => c.dishId === 'm1');
  const audit: string[] = [];
  const notices: UndoNotice[] = [];

  const pending = deleteWithUndo({
    label: 'Roast chicken method',
    message: 'Method and its checks deleted',
    durationMs: 5000,
    timers,
    notify: (n) => notices.push(n),
    remove: () => {
      liveMethods = liveMethods.filter((m) => m.id !== 'm1');
      checks = checks.filter((c) => c.dishId !== 'm1');
    },
    restore: () => {
      liveMethods = [methods[0], ...liveMethods];
      checks = [...snapshotChecks, ...checks];
    },
    onDelete: () => audit.push('delete'),
    onUndo: () => audit.push('undo'),
    onExpire: () => audit.push('expire'),
  });

  assert.deepEqual(liveMethods.map((m) => m.id), ['m2']);
  assert.deepEqual(checks.map((c) => c.id), ['k2']);
  assert.equal(notices[0].message, 'Method and its checks deleted');
  assert.equal(notices[0].durationMs, 5000);

  assert.equal(pending.undo(), true);
  assert.deepEqual(liveMethods.map((m) => m.id), ['m1', 'm2']);
  assert.deepEqual(checks.map((c) => c.id), ['k1', 'k2']);
  assert.deepEqual(audit, ['delete', 'undo']);
});

test('remove throwing propagates and schedules/notifies nothing', () => {
  let notified = 0;
  assert.throws(
    () => deleteWithUndo({
      label: 'Boom',
      remove: () => { throw new Error('storage full'); },
      restore: () => {},
      notify: () => { notified += 1; },
      timers: new FakeTimers(),
    }),
    /storage full/,
  );
  assert.equal(notified, 0);
  assert.deepEqual(listPendingDeletes(), []);
});

test('restore throwing keeps the delete pending so undo can be retried', () => {
  const timers = new FakeTimers();
  let attempts = 0;
  const pending = deleteWithUndo({
    label: 'Flaky',
    remove: () => {},
    restore: () => {
      attempts += 1;
      if (attempts === 1) throw new Error('quota');
    },
    notify: () => {},
    timers,
  });
  assert.throws(() => pending.undo(), /quota/);
  assert.equal(pending.state, 'pending');
  assert.equal(pending.undo(), true);
  assert.equal(pending.state, 'undone');
});

test('default notifier + toastNotifier adapter produce the toast shape', () => {
  const toasts: { message: string; duration: number; action: { label: string; onAction: () => void } }[] = [];
  setDefaultUndoNotifier(toastNotifier((message, options) => { toasts.push({ message, ...options }); }));

  const store = makeStore(seed());
  const pending = deleteListItemWithUndo({
    label: 'Delta',
    id: 'd',
    getItems: store.getItems,
    persist: store.persist,
    timers: new FakeTimers(),
    // no notify: falls back to the registered default
  });
  assert.ok(pending);
  assert.equal(toasts.length, 1);
  const toast = toasts[0];
  assert.equal(toast.message, 'Delta deleted');
  assert.equal(toast.duration, UNDO_WINDOW_MS);
  assert.equal(toast.action.label, 'Undo');

  toast.action.onAction();
  assert.deepEqual(store.ids(), ['a', 'b', 'c', 'd']);
});

test('expireAllPendingDeletes finalises everything (pre-reset guard)', () => {
  const timers = new FakeTimers();
  const store = makeStore(seed());
  const audit: string[] = [];
  const base = {
    getItems: store.getItems,
    persist: store.persist,
    notify: () => {},
    timers,
    onExpire: (r: Rec) => audit.push(`expire:${r.id}`),
  };
  deleteListItemWithUndo({ label: 'Alpha', id: 'a', ...base });
  deleteListItemWithUndo({ label: 'Delta', id: 'd', ...base });
  assert.equal(listPendingDeletes().length, 2);

  assert.equal(expireAllPendingDeletes(), 2);
  assert.deepEqual(listPendingDeletes(), []);
  assert.deepEqual(audit, ['expire:a', 'expire:d']);
  assert.deepEqual(store.ids(), ['b', 'c']);
  timers.advance(UNDO_WINDOW_MS + 1000); // timers were cleared; no double-fire
  assert.deepEqual(audit, ['expire:a', 'expire:d']);
});
