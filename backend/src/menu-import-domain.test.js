import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasValidImageSignature,
  normalizeMenuImportRows,
  normalizeMenuName,
} from './menu-import-domain.js';

test('menu import normalizes values and rejects duplicate item names', () => {
  assert.equal(normalizeMenuName('  Masala   Chai '), 'masala chai');
  assert.deepEqual(normalizeMenuImportRows([{
    name: 'Masala Chai',
    category: 'Chai',
    description: 'Spiced tea.',
    price: '₹25',
    image_index: 0,
    action: 'insert',
  }], 1), [{
    name: 'Masala Chai',
    category: 'Chai',
    description: 'Spiced tea.',
    price: 25,
    imageIndex: 0,
    action: 'insert',
    duplicateId: null,
  }]);

  assert.throws(() => normalizeMenuImportRows([
    {name: 'Masala Chai', category: 'Chai', description: 'One.', price: 25, image_index: 0, action: 'insert'},
    {name: ' masala   chai ', category: 'Tea', description: 'Two.', price: 30, image_index: 1, action: 'insert'},
  ], 2), /duplicate item names/i);
});

test('menu import requires all publish fields and one photo per row', () => {
  assert.throws(() => normalizeMenuImportRows([
    {name: 'Veg Burger', category: 'Burger', description: '', price: 80, image_index: 0, action: 'insert'},
  ], 1), /short description/i);
  assert.throws(() => normalizeMenuImportRows([
    {name: 'Veg Burger', category: 'Burger', description: 'Fresh burger.', price: 80, image_index: 0, action: 'insert'},
  ], 0), /matched photo/i);
});

test('menu import accepts only matching JPEG, PNG, and WebP signatures', () => {
  assert.equal(hasValidImageSignature(Buffer.from([0xff, 0xd8, 0xff, 0x00]), 'image/jpeg'), true);
  assert.equal(hasValidImageSignature(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png'), true);
  assert.equal(hasValidImageSignature(Buffer.from('RIFF0000WEBP'), 'image/webp'), true);
  assert.equal(hasValidImageSignature(Buffer.from('<svg></svg>'), 'image/png'), false);
  assert.equal(hasValidImageSignature(Buffer.from([0xff, 0xd8, 0xff]), 'image/png'), false);
});
