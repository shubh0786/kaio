import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSheetCloseKey, trapTargetIndex } from '../src/lib/sheetA11y';

test('Escape is the sheet close key, other keys are not', () => {
  assert.equal(isSheetCloseKey('Escape'), true);
  assert.equal(isSheetCloseKey('Enter'), false);
  assert.equal(isSheetCloseKey('Tab'), false);
  assert.equal(isSheetCloseKey(''), false);
});

test('Tab wraps from last to first and Shift+Tab from first to last', () => {
  assert.equal(trapTargetIndex({ count: 4, currentIndex: 3, shiftKey: false }), 0);
  assert.equal(trapTargetIndex({ count: 4, currentIndex: 0, shiftKey: true }), 3);
});

test('mid-sheet Tab uses natural order (no explicit target)', () => {
  assert.equal(trapTargetIndex({ count: 4, currentIndex: 1, shiftKey: false }), null);
  assert.equal(trapTargetIndex({ count: 4, currentIndex: 2, shiftKey: true }), null);
  assert.equal(trapTargetIndex({ count: 4, currentIndex: 0, shiftKey: false }), null);
  assert.equal(trapTargetIndex({ count: 4, currentIndex: 3, shiftKey: true }), null);
});

test('focus outside the sheet is pulled in (first, or last on Shift+Tab)', () => {
  assert.equal(trapTargetIndex({ count: 4, currentIndex: -1, shiftKey: false }), 0);
  assert.equal(trapTargetIndex({ count: 4, currentIndex: -1, shiftKey: true }), 3);
});

test('single-element and empty sheets stay put', () => {
  assert.equal(trapTargetIndex({ count: 1, currentIndex: 0, shiftKey: false }), 0);
  assert.equal(trapTargetIndex({ count: 1, currentIndex: 0, shiftKey: true }), 0);
  assert.equal(trapTargetIndex({ count: 0, currentIndex: -1, shiftKey: false }), null);
});
