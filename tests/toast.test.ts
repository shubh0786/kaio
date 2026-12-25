import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createToastStore,
  toast,
  toastStore,
  TOAST_DEFAULT_DURATION,
  TOAST_UNDO_DURATION,
  type ToastStoreOptions,
} from '../src/lib/toast';

/**
 * Store wired to a fake clock + scheduler: advance(ms) moves time and
 * fires due timers, so expiry is tested without real waiting.
 */
function harness(options: ToastStoreOptions = {}) {
  let now = 1_000_000;
  interface FakeTimer { fn: () => void; at: number; cancelled: boolean; fired: boolean }
  const timers: FakeTimer[] = [];
  const store = createToastStore({
    ...options,
    now: () => now,
    schedule: (fn, ms) => {
      const timer: FakeTimer = { fn, at: now + ms, cancelled: false, fired: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  });
  const advance = (ms: number) => {
    now += ms;
    for (;;) {
      const due = timers
        .filter((t) => !t.cancelled && !t.fired && t.at <= now)
        .sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      due.fired = true;
      due.fn();
    }
  };
  const pending = () => timers.filter((t) => !t.cancelled && !t.fired).length;
  return { store, advance, pending, now: () => now };
}

const messages = (store: ReturnType<typeof createToastStore>) =>
  store.getToasts().map((t) => t.message);

test('push adds toasts oldest-first with kind, default duration and expiry', () => {
  const { store, now } = harness();
  const id = store.success('Saved');
  store.error('Could not save');
  store.info('Demo data loaded');

  const toasts = store.getToasts();
  assert.deepEqual(messages(store), ['Saved', 'Could not save', 'Demo data loaded']);
  assert.deepEqual(toasts.map((t) => t.kind), ['success', 'error', 'info']);
  assert.equal(toasts[0].id, id);
  assert.equal(toasts[0].duration, TOAST_DEFAULT_DURATION);
  assert.equal(toasts[0].createdAt, now());
  assert.equal(toasts[0].expiresAt, now() + TOAST_DEFAULT_DURATION);
});

test('subscribers are notified on change and can unsubscribe', () => {
  const { store } = harness();
  let calls = 0;
  const unsubscribe = store.subscribe(() => {
    calls++;
  });
  const id = store.success('Saved');
  store.dismiss(id);
  assert.equal(calls, 2);
  unsubscribe();
  store.success('Again');
  assert.equal(calls, 2);
});

test('snapshot identity is stable until contents change', () => {
  const { store } = harness();
  const before = store.getToasts();
  assert.equal(store.getToasts(), before);
  store.dismiss('no-such-id'); // no-op: no new snapshot, no notify
  assert.equal(store.getToasts(), before);
  store.success('Saved');
  assert.notEqual(store.getToasts(), before);
});

test('dismiss removes one toast; clear removes all and cancels timers', () => {
  const { store, pending } = harness();
  const a = store.success('A');
  store.success('B');
  store.dismiss(a);
  assert.deepEqual(messages(store), ['B']);
  assert.equal(pending(), 1);

  store.clear();
  assert.deepEqual(messages(store), []);
  assert.equal(pending(), 0);
  store.clear(); // already empty: harmless
});

test('toasts auto-dismiss after their duration; sticky ones stay', () => {
  const { store, advance } = harness({ maxToasts: 10 });
  store.success('Default');
  store.info('Quick', { duration: 1000 });
  store.info('Sticky', { duration: 0 });
  store.info('Also sticky', { duration: Infinity });

  advance(999);
  assert.equal(store.getToasts().length, 4);
  advance(1);
  assert.deepEqual(messages(store), ['Default', 'Sticky', 'Also sticky']);
  advance(TOAST_DEFAULT_DURATION);
  assert.deepEqual(messages(store), ['Sticky', 'Also sticky']);
  assert.equal(store.getToasts()[0].expiresAt, null);

  advance(60_000);
  assert.equal(store.getToasts().length, 2);
});

test('junk durations fall back to the default', () => {
  const { store } = harness();
  store.success('NaN', { duration: Number.NaN });
  assert.equal(store.getToasts()[0].duration, TOAST_DEFAULT_DURATION);
});

test('stack is capped: oldest dropped first and its timer cancelled', () => {
  const { store, advance, pending } = harness();
  store.success('1');
  store.success('2');
  store.success('3');
  store.success('4');
  assert.deepEqual(messages(store), ['2', '3', '4']);
  assert.equal(pending(), 3); // dropped toast's timer was cancelled

  advance(TOAST_DEFAULT_DURATION);
  assert.deepEqual(messages(store), []);
});

test('maxToasts is configurable', () => {
  const { store } = harness({ maxToasts: 1 });
  store.success('old');
  store.success('new');
  assert.deepEqual(messages(store), ['new']);
});

test('undo toast: Undo action, 8s duration, callback fires once then dismisses', () => {
  const { store, advance } = harness();
  let undone = 0;
  const id = store.undo('Entry deleted', () => {
    undone++;
  });

  const [t] = store.getToasts();
  assert.equal(t.kind, 'success');
  assert.equal(t.action?.label, 'Undo');
  assert.equal(t.duration, TOAST_UNDO_DURATION);

  advance(TOAST_DEFAULT_DURATION); // still there after a normal toast would go
  assert.equal(store.getToasts().length, 1);

  assert.equal(store.runAction(id), true);
  assert.equal(undone, 1);
  assert.deepEqual(messages(store), []);
  assert.equal(store.runAction(id), false); // cannot fire twice
  assert.equal(undone, 1);
});

test('runAction is false without an action; a throwing action still dismisses', () => {
  const { store } = harness();
  const plain = store.success('Saved');
  assert.equal(store.runAction(plain), false);
  assert.deepEqual(messages(store), ['Saved']);

  const boom = store.undo('Deleted', () => {
    throw new Error('restore failed');
  });
  assert.throws(() => store.runAction(boom), /restore failed/);
  assert.deepEqual(messages(store), ['Saved']); // dismissed before callback ran
});

test('custom action label and duration are honoured', () => {
  const { store } = harness();
  let retried = 0;
  const id = store.error('Upload failed', {
    duration: 10_000,
    action: { label: 'Retry', onAction: () => retried++ },
  });
  assert.equal(store.getToasts()[0].action?.label, 'Retry');
  assert.equal(store.getToasts()[0].duration, 10_000);
  assert.equal(store.runAction(id), true);
  assert.equal(retried, 1);
});

test('pause holds auto-dismiss; resume uses the remaining time', () => {
  const { store, advance } = harness();
  const id = store.success('Saved'); // 4s
  advance(1000);
  store.pause(id);
  assert.equal(store.getToasts()[0].expiresAt, null);

  advance(60_000); // would long since have expired
  assert.deepEqual(messages(store), ['Saved']);

  store.resume(id);
  advance(2999);
  assert.deepEqual(messages(store), ['Saved']);
  advance(1);
  assert.deepEqual(messages(store), []);
});

test('pause/resume are no-ops for sticky and unknown toasts', () => {
  const { store, advance } = harness();
  const sticky = store.info('Sticky', { duration: 0 });
  store.pause(sticky);
  store.resume(sticky);
  store.pause('no-such-id');
  store.resume('no-such-id');
  advance(60_000);
  assert.deepEqual(messages(store), ['Sticky']);
});

test('ids are unique within and across stores', () => {
  const a = harness({ maxToasts: 100 }).store;
  const b = harness({ maxToasts: 100 }).store;
  const ids = new Set<string>();
  for (let i = 0; i < 50; i++) {
    ids.add(a.success(`a${i}`));
    ids.add(b.success(`b${i}`));
  }
  assert.equal(ids.size, 100);
});

test('singleton toast helper raises into toastStore', () => {
  toast.clear();
  const id = toast.success('Saved', { duration: 0 }); // sticky: no real timer
  assert.equal(toastStore.getToasts().length, 1);
  assert.equal(toastStore.getToasts()[0].id, id);
  toast.dismiss(id);
  assert.equal(toastStore.getToasts().length, 0);
});
