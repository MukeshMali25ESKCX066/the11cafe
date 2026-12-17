import crypto from 'crypto';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIOD_SECONDS = 30;

export function encodeBase32(value) {
  let buffer = 0;
  let bits = 0;
  let result = '';
  for (const byte of value) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += BASE32[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) result += BASE32[(buffer << (5 - bits)) & 31];
  return result;
}

function decodeBase32(value) {
  const encoded = String(value).toUpperCase().replace(/[\s=]/g, '');
  if (!encoded || /[^A-Z2-7]/.test(encoded)) throw new Error('Invalid authenticator secret');
  let buffer = 0;
  let bits = 0;
  const result = [];
  for (const character of encoded) {
    buffer = (buffer << 5) | BASE32.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      result.push((buffer >>> bits) & 255);
      buffer &= (1 << bits) - 1;
    }
  }
  return Buffer.from(result);
}

export function createTotpSecret() {
  return encodeBase32(crypto.randomBytes(20));
}

export function generateTotp(secret, timeMs = Date.now(), digits = 6) {
  if (!Number.isFinite(timeMs) || timeMs < 0 || !Number.isInteger(digits) || digits < 6 || digits > 8) {
    throw new Error('Invalid authenticator code parameters');
  }
  const counter = BigInt(Math.floor(timeMs / 1000 / PERIOD_SECONDS));
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(counter);
  const digest = crypto.createHmac('sha1', decodeBase32(secret)).update(counterBuffer).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary = ((digest[offset] & 127) << 24)
    | ((digest[offset + 1] & 255) << 16)
    | ((digest[offset + 2] & 255) << 8)
    | (digest[offset + 3] & 255);
  return String(binary % (10 ** digits)).padStart(digits, '0');
}

export function matchingTotpStep(secret, code, timeMs = Date.now()) {
  if (!/^\d{6}$/.test(String(code)) || !Number.isFinite(timeMs) || timeMs < 0) return null;
  const supplied = Buffer.from(String(code));
  const currentStep = Math.floor(timeMs / 1000 / PERIOD_SECONDS);
  for (const step of [currentStep - 1, currentStep, currentStep + 1]) {
    if (step < 0) continue;
    const expected = Buffer.from(generateTotp(secret, step * PERIOD_SECONDS * 1000));
    if (crypto.timingSafeEqual(supplied, expected)) return step;
  }
  return null;
}

export function verifyTotp(secret, code, timeMs = Date.now()) {
  return matchingTotpStep(secret, code, timeMs) !== null;
}

function encryptionKey() {
  const value = (process.env.TOTP_ENCRYPTION_KEY || '').trim();
  if (/^[a-f\d]{64}$/i.test(value)) return Buffer.from(value, 'hex');
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    const key = Buffer.from(value, 'base64');
    if (key.length === 32 && key.toString('base64') === value) return key;
  }
  const error = new Error('TOTP_ENCRYPTION_KEY must encode exactly 32 bytes as 64-character hex or standard base64');
  error.code = 'TOTP_ENCRYPTION_KEY_INVALID';
  throw error;
}

export function encryptTotpSecret(secret, key = encryptionKey()) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return `v1:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${ciphertext.toString('hex')}`;
}

export function decryptTotpSecret(value, key = encryptionKey()) {
  const [version, ivHex, tagHex, ciphertextHex, extra] = String(value || '').split(':');
  if (version !== 'v1' || extra !== undefined || !/^[a-f\d]{24}$/i.test(ivHex || '')
      || !/^[a-f\d]{32}$/i.test(tagHex || '') || !/^(?:[a-f\d]{2})+$/i.test(ciphertextHex || '')) {
    throw new Error('Stored authenticator secret is invalid');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextHex, 'hex')),
    decipher.final()
  ]).toString('utf8');
}

export function createRecoveryCodes(count = 10) {
  return Array.from({length: count}, () => crypto.randomBytes(8).toString('hex').toUpperCase().match(/.{4}/g).join('-'));
}

export function hashRecoveryCode(value) {
  const normalized = String(value || '').trim().replace(/[-\s]/g, '').toUpperCase();
  if (!/^[A-F0-9]{16}$/.test(normalized)) return null;
  return crypto.createHash('sha256').update(normalized).digest('hex');
}
