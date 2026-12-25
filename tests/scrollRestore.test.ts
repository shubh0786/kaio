import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearScrollPositions,
  getScrollPosition,
  hasScrollPosition,
  saveScrollPosition,
} from '../src/lib/scrollRestore';

beforeEach(() => clearScrollPositions());

test('first visit starts at the top', () => {
  assert.equal(getScrollPosition('records'), 0);
  assert.equal(hasScrollPosition('records'), false);
});

test('returning to a screen restores its saved position', () => {
  saveScrollPosition('records', 640);
  saveScrollPosition('today', 120);
  assert.equal(getScrollPosition('records'), 640);
  assert.equal(getScrollPosition('today'), 120);
  // Latest save wins.
  saveScrollPosition('records', 900);
  assert.equal(getScrollPosition('records'), 900);
});

test('invalid positions clamp to the top', () => {
  saveScrollPosition('diary', -50);
  assert.equal(getScrollPosition('diary'), 0);
  saveScrollPosition('diary', Number.NaN);
  assert.equal(getScrollPosition('diary'), 0);
  saveScrollPosition('', 500);
  assert.equal(hasScrollPosition(''), false);
});
