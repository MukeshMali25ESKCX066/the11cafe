import assert from 'node:assert/strict';
import test from 'node:test';
import {
  IP_LOGIN_REQUEST_LIMIT,
  IP_LOGIN_WINDOW_SECONDS,
  MAX_AUTH_FAILURES,
  hashAuthIdentity,
  nextAuthFailureState,
  normalizeLoginIdentifier,
} from './auth-security.js';

test('password failure limits escalate lockout duration to one hour', () => {
  let state = {failedAttempts: 0, lockLevel: 0};
  const lockouts = [];
  for (let failure = 0; failure < MAX_AUTH_FAILURES * 4; failure += 1) {
    state = nextAuthFailureState(state.failedAttempts, state.lockLevel, 'PASSWORD');
    if (state.lockoutMinutes) {
      lockouts.push(state.lockoutMinutes);
      state = {failedAttempts: 0, lockLevel: state.lockLevel};
    }
  }
  assert.deepEqual(lockouts, [15, 30, 60, 60]);
});

test('five second-factor failures always trigger a 15-minute lockout', () => {
  let state = {failedAttempts: 0, lockLevel: 0};
  for (let failure = 0; failure < 4; failure += 1) {
    state = nextAuthFailureState(state.failedAttempts, state.lockLevel, 'TWO_FACTOR');
  }
  assert.equal(state.remainingAttempts, 1);
  state = nextAuthFailureState(state.failedAttempts, state.lockLevel, 'TWO_FACTOR');
  assert.equal(state.lockoutMinutes, 15);
  assert.equal(state.failedAttempts, 0);
});

test('login identifiers normalize case and rate-limit policy is 10 requests per 15 minutes', () => {
  assert.equal(normalizeLoginIdentifier('  Admin@Cafe.Test '), 'admin@cafe.test');
  assert.equal(
    hashAuthIdentity('PASSWORD', normalizeLoginIdentifier('Admin@Cafe.Test'), 'test-secret'),
    hashAuthIdentity('PASSWORD', normalizeLoginIdentifier(' admin@cafe.test '), 'test-secret'),
  );
  assert.notEqual(hashAuthIdentity('IP', '127.0.0.1', 'test-secret'), hashAuthIdentity('PASSWORD', '127.0.0.1', 'test-secret'));
  assert.equal(IP_LOGIN_REQUEST_LIMIT, 10);
  assert.equal(IP_LOGIN_WINDOW_SECONDS, 900);
});
