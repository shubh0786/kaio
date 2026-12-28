import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sha256Hex } from '../src/lib/sha256';

// Published FIPS 180-4 / NIST example vectors.
test('sha256Hex matches published test vectors', () => {
  assert.equal(
    sha256Hex(''),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  );
  assert.equal(
    sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
  assert.equal(
    sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  );
  // One million 'a' characters (multi-block + length encoding).
  assert.equal(
    sha256Hex('a'.repeat(1_000_000)),
    'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
  );
});

test('sha256Hex hashes UTF-8 (macrons, degree sign)', () => {
  assert.equal(
    sha256Hex('héllo °C'),
    '6f63b7c7f15ad906245983a5d5acd394c03fd9258990742e48f54c0a65d0f613',
  );
});
