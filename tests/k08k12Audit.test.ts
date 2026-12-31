import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gatherPack } from '../src/lib/verificationPack';
import { load, save, UNREADABLE_RECOVERY_SUFFIX } from '../src/lib/storage';
import { STORAGE_KEYS } from '../src/lib/storageKeys';
import { installLocalStorageStub, LocalStorageStub, type LocalStorageStub as Stub } from './localStorageStub';

let local: Stub;
beforeEach(() => {
  local = installLocalStorageStub();
  (globalThis as { sessionStorage: unknown }).sessionStorage = new LocalStorageStub();
});
const seed = (key: string, value: unknown) => local.setItem(key, JSON.stringify(value));
const src = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

test('K08 minimized pack withholds sickness symptoms, customer and supplier contacts', () => {
  seed(STORAGE_KEYS.sicknessLog, [{ id: 's1', name: 'Synthetic Employee', symptoms: 'vomiting', date: '2026-12-30', actionTaken: 'Stood down', returnDate: '2027-01-02' }]);
  seed(STORAGE_KEYS.complaints, [{ id: 'c1', customerName: 'Synthetic Customer', createdAt: '2026-12-30T10:00:00Z', complaint: 'Cold food', actionTaken: 'Refunded' }]);
  seed(STORAGE_KEYS.suppliers, [{ id: 'sup1', name: 'Supplier', contactPerson: 'Pat', phone: '021000000', email: 'pat@example.nz', approved: true }]);
  const minimized = gatherPack('2026-12-30', '2026-12-30');
  const text = JSON.stringify(minimized.details);
  assert.equal(minimized.includeSensitiveDetails, false);
  assert.doesNotMatch(text, /Synthetic Employee|vomiting|Synthetic Customer|021000000|pat@example/);
  assert.match(minimized.personalDataNotice ?? '', /withheld/);
  assert.equal(minimized.sections.find((s) => s.id === 'sickness')?.count, 1);

  const full = gatherPack('2026-12-30', '2026-12-30', { includeSensitiveDetails: true });
  assert.match(JSON.stringify(full.details), /Synthetic Employee/);
  assert.match(JSON.stringify(full.details), /vomiting/);
  assert.match(full.personalDataNotice ?? '', /included by choice/);
});

test('K12 unreadable collection is preserved before a later save replaces it', () => {
  local.setItem(STORAGE_KEYS.complaints, '{broken-json');
  assert.deepEqual(load(STORAGE_KEYS.complaints, []), []);
  assert.equal(local.getItem(`${STORAGE_KEYS.complaints}${UNREADABLE_RECOVERY_SUFFIX}`), '{broken-json');
  assert.equal(save(STORAGE_KEYS.complaints, [{ id: 'new' }]), true);
  assert.equal(local.getItem(`${STORAGE_KEYS.complaints}${UNREADABLE_RECOVERY_SUFFIX}`), '{broken-json');
});

test('K09 diary/allergen/setup expose native keyboard semantics', () => {
  assert.match(src('src/components/DailyDiary.tsx'), /role="checkbox"[\s\S]*aria-checked=/);
  assert.match(src('src/components/AllergenRegister.tsx'), /aria-expanded=\{expandedId === item\.id\}/);
  assert.match(src('src/components/AllergenRegister.tsx'), /contains \{a\}/);
  assert.match(src('src/components/SetupWizard.tsx'), /Staff member \$\{i \+ 1\} name/);
  assert.match(src('src/components/SetupWizard.tsx'), /role="switch" aria-checked=\{on\}/);
});

test('K10 urgent pairs, compact stepper, 44px unit targets and back origin are wired', () => {
  const css = src('src/index.css');
  assert.match(css, /--kaio-danger-action-bg: #991B1B/);
  assert.match(css, /--kaio-warning-action-bg: #92400E/);
  assert.match(src('src/components/ui/Stepper.tsx'), /Step \{current \+ 1\} of \{steps\.length\}/);
  assert.match(src('src/temp-log/screens/LoggingScreen.tsx'), /min-w-\[44px\] min-h-\[44px\] grid place-items-center/);
  assert.match(src('src/App.tsx'), /detailOrigin/);
});

test('K11 real venue categories and task actions are wired without demo seeding', () => {
  const kitchen = src('src/components/KitchenTaskManager.tsx');
  assert.match(kitchen, /EMPTY_STORE/);
  assert.match(kitchen, /Create your first task/);
  assert.match(kitchen, /onClick=\{archiveSelected\}/);
  assert.match(kitchen, /Add diary entry/);
  assert.match(kitchen, /Save task/);
});
