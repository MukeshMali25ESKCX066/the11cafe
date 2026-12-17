import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRecoveryCodes,
  decryptTotpSecret,
  encodeBase32,
  encryptTotpSecret,
  generateTotp,
  hashRecoveryCode,
  matchingTotpStep,
  verifyTotp
} from './totp.js';

test('TOTP matches the RFC 6238 SHA-1 vector', () => {
  const secret = encodeBase32(Buffer.from('12345678901234567890'));
  assert.equal(generateTotp(secret, 59000, 8), '94287082');
});

test('TOTP accepts only the adjacent 30-second window', () => {
  const secret = encodeBase32(Buffer.from('12345678901234567890'));
  const adjacentCode = generateTotp(secret, 60000);
  assert.equal(verifyTotp(secret, adjacentCode, 90000), true);
  assert.equal(matchingTotpStep(secret, adjacentCode, 90000), 2);
  assert.equal(verifyTotp(secret, generateTotp(secret, 0), 90000), false);
  assert.equal(verifyTotp(secret, '12345x', 90000), false);
});

test('encrypted TOTP secrets round-trip and reject tampering', () => {
  const key = Buffer.alloc(32, 7);
  const encrypted = encryptTotpSecret('JBSWY3DPEHPK3PXP', key);
  assert.equal(decryptTotpSecret(encrypted, key), 'JBSWY3DPEHPK3PXP');
  const parts = encrypted.split(':');
  parts[2] = `${parts[2][0] === '0' ? '1' : '0'}${parts[2].slice(1)}`;
  assert.throws(() => decryptTotpSecret(parts.join(':'), key));
});

test('encryption key accepts 32-byte hexadecimal and base64 environment values', () => {
  const originalKey = process.env.TOTP_ENCRYPTION_KEY;
  const key = Buffer.alloc(32, 7);
  try {
    for (const value of [key.toString('hex'), key.toString('base64')]) {
      process.env.TOTP_ENCRYPTION_KEY = value;
      const encrypted = encryptTotpSecret('JBSWY3DPEHPK3PXP');
      assert.equal(decryptTotpSecret(encrypted), 'JBSWY3DPEHPK3PXP');
    }

    process.env.TOTP_ENCRYPTION_KEY = Buffer.alloc(31, 7).toString('base64');
    assert.throws(
      () => encryptTotpSecret('JBSWY3DPEHPK3PXP'),
      {code: 'TOTP_ENCRYPTION_KEY_INVALID'}
    );
  } finally {
    if (originalKey === undefined) delete process.env.TOTP_ENCRYPTION_KEY;
    else process.env.TOTP_ENCRYPTION_KEY = originalKey;
  }
});

test('recovery codes are unique and hashes normalize formatting', () => {
  const codes = createRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  assert.match(codes[0], /^[A-F0-9]{4}(?:-[A-F0-9]{4}){3}$/);
  assert.equal(hashRecoveryCode(codes[0]), hashRecoveryCode(codes[0].replace(/-/g, '')));
  assert.equal(hashRecoveryCode('not-a-recovery-code'), null);
});
