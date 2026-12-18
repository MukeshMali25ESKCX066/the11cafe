import assert from 'node:assert/strict';
import test from 'node:test';
import {normalizeMenuItemIds} from './menu-domain.js';

test('menu bulk delete accepts positive IDs and removes duplicates', () => {
  assert.deepEqual(normalizeMenuItemIds([4, 8, 4]), [4, 8]);
});

test('menu bulk delete rejects empty, oversized, and invalid ID lists', () => {
  assert.throws(() => normalizeMenuItemIds([]), /between 1 and 100/i);
  assert.throws(() => normalizeMenuItemIds(Array.from({length: 101}, (_, index) => index + 1)), /between 1 and 100/i);
  assert.throws(() => normalizeMenuItemIds([0]), /positive integers/i);
  assert.throws(() => normalizeMenuItemIds([1.5]), /positive integers/i);
  assert.throws(() => normalizeMenuItemIds(['2']), /positive integers/i);
});
