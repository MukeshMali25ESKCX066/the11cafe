import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmationSecondsRemaining} from './customer-order-experience.js';

test('confirmation display starts at 15 seconds using the server clock offset', () => {
  assert.equal(confirmationSecondsRemaining(10000, -40000, 50000), 15);
});

test('confirmation display counts down and expires at the 15-second boundary', () => {
  assert.equal(confirmationSecondsRemaining(10000, -40000, 64000), 1);
  assert.equal(confirmationSecondsRemaining(10000, -40000, 65000), 0);
});

test('confirmation countdown never goes below zero for an expired display', () => {
  assert.equal(confirmationSecondsRemaining(10000, -40000, 80000), 0);
});
