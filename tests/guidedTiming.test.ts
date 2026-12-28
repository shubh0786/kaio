import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUIDED_FLASH_MS } from '../src/lib/guidedFlow';

test('saved flash is shorter than the old 650ms blocking flash', () => {
  assert.ok(GUIDED_FLASH_MS > 0, 'flash still guards against double taps');
  assert.ok(GUIDED_FLASH_MS < 650, `flash is ${GUIDED_FLASH_MS}ms, expected < 650ms`);
  // 20 items of dead time stays well under the old 13 seconds.
  assert.ok(GUIDED_FLASH_MS * 20 < 10_000);
});
