import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isStorablePhotoDataUrl,
  isSupportedPhotoType,
  MAX_PHOTO_DATA_URL_CHARS,
  PHOTO_ACCEPT,
} from '../src/lib/photo';

test('supported photo types exclude SVG and non-images', () => {
  assert.equal(isSupportedPhotoType('image/jpeg'), true);
  assert.equal(isSupportedPhotoType('image/png'), true);
  assert.equal(isSupportedPhotoType('IMAGE/WEBP'), true);
  assert.equal(isSupportedPhotoType('image/heic'), true);
  assert.equal(isSupportedPhotoType('image/svg+xml'), false);
  assert.equal(isSupportedPhotoType('application/pdf'), false);
  assert.equal(isSupportedPhotoType(''), false);
  assert.ok(!PHOTO_ACCEPT.includes('svg'));
});

test('only capped JPEG data URLs are storable', () => {
  const small = 'data:image/jpeg;base64,' + 'A'.repeat(1000);
  assert.equal(isStorablePhotoDataUrl(small), true);
  // Raw camera data URLs (other types / uncapped) are never storable.
  assert.equal(isStorablePhotoDataUrl('data:image/png;base64,' + 'A'.repeat(1000)), false);
  assert.equal(
    isStorablePhotoDataUrl('data:image/jpeg;base64,' + 'A'.repeat(MAX_PHOTO_DATA_URL_CHARS)),
    false,
  );
  assert.equal(isStorablePhotoDataUrl(''), false);
  // Custom cap is honoured.
  assert.equal(isStorablePhotoDataUrl(small, 500), false);
});
