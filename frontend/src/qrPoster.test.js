import assert from 'node:assert/strict';
import test from 'node:test';
import {calculatePosterQrLayout} from './qrPoster.js';

test('poster QR crop preserves the generated square, including its quiet zone', () => {
  const layout = calculatePosterQrLayout(1800, 1800, {
    x: 100,
    y: 200,
    width: 900,
    height: 900,
  });

  assert.equal(layout.sourceX, 72);
  assert.equal(layout.sourceY, 72);
  assert.equal(layout.sourceSize, 1656);
  assert.equal(layout.destinationSize, 882);
  assert.equal(layout.destinationX, 109);
  assert.equal(layout.destinationY, 209);
});

test('poster QR is square, proportional and centered in a non-square frame', () => {
  const layout = calculatePosterQrLayout(1800, 1600, {
    x: 120,
    y: 300,
    width: 1000,
    height: 800,
  });

  assert.equal(layout.sourceSize, 1472);
  assert.equal(layout.sourceX, 164);
  assert.equal(layout.sourceY, 64);
  assert.equal(layout.destinationSize, 784);
  assert.equal(layout.destinationX, 228);
  assert.equal(layout.destinationY, 308);
});

test('poster QR layout rejects missing or invalid dimensions', () => {
  assert.throws(() => calculatePosterQrLayout(0, 1800, {
    x: 0,
    y: 0,
    width: 900,
    height: 900,
  }), /dimensions must be positive/);
  assert.throws(() => calculatePosterQrLayout(1800, 1800, null), /dimensions must be positive/);
});
