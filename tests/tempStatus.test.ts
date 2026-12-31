import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tempStatus, tempStatusLabel } from '../src/lib/tempStatus';

const fridge = { minTemp: 0, maxTemp: 5 };
const freezer = { minTemp: -25, maxTemp: -18 };
const hotHold = { minTemp: 60, maxTemp: 100 };

test('tempStatus: inclusive bounds are ok, outside is warn', () => {
  assert.equal(tempStatus(fridge, '0'), 'ok');
  assert.equal(tempStatus(fridge, '5'), 'ok');
  assert.equal(tempStatus(fridge, '3.5'), 'ok');
  assert.equal(tempStatus(fridge, '-0.1'), 'warn');
  assert.equal(tempStatus(fridge, '5.1'), 'warn');
  assert.equal(tempStatus(freezer, '-18'), 'ok');
  assert.equal(tempStatus(freezer, '-17.9'), 'warn');
  assert.equal(tempStatus(hotHold, '59.9'), 'warn');
  assert.equal(tempStatus(hotHold, '60'), 'ok');
});

test('tempStatus: blank and non-numeric are none, never warn', () => {
  for (const value of ['', ' ', 'abc', '°C', '--']) {
    // ' ' parses to NaN via parseFloat, matching TempLogContext behaviour.
    assert.equal(tempStatus(fridge, value), 'none', JSON.stringify(value));
  }
});

test('tempStatusLabel covers every status', () => {
  assert.equal(tempStatusLabel('ok'), 'In range');
  assert.equal(tempStatusLabel('warn'), 'Out of range');
  assert.equal(tempStatusLabel('none'), 'Not recorded');
});
