import crypto from 'node:crypto';

export const MAX_AUTH_FAILURES = 5;
export const IP_LOGIN_REQUEST_LIMIT = 10;
export const IP_LOGIN_WINDOW_SECONDS = 15 * 60;

export function normalizeLoginIdentifier(value) {
  return String(value || '').trim().toLowerCase().slice(0, 190);
}

export function hashAuthIdentity(scope, value, secret) {
  if (!secret) throw new Error('JWT_SECRET is required to hash authentication identifiers');
  return crypto.createHmac('sha256', secret)
    .update(`${scope}:${String(value)}`)
    .digest('hex');
}

export function nextAuthFailureState(failedAttempts, lockLevel, scope) {
  const nextFailures = Math.max(0, Math.min(MAX_AUTH_FAILURES, Number(failedAttempts) || 0)) + 1;
  const currentLevel = Math.max(0, Number(lockLevel) || 0);
  if (nextFailures < MAX_AUTH_FAILURES) {
    return {
      failedAttempts: nextFailures,
      lockLevel: currentLevel,
      lockoutMinutes: 0,
      remainingAttempts: MAX_AUTH_FAILURES - nextFailures,
    };
  }

  if (scope === 'TWO_FACTOR') {
    return {
      failedAttempts: 0,
      lockLevel: 1,
      lockoutMinutes: 15,
      remainingAttempts: 0,
    };
  }
  if (scope !== 'PASSWORD') throw new Error('Unsupported authentication limit scope');

  const nextLevel = Math.min(3, currentLevel + 1);
  return {
    failedAttempts: 0,
    lockLevel: nextLevel,
    lockoutMinutes: [15, 30, 60][nextLevel - 1],
    remainingAttempts: 0,
  };
}
