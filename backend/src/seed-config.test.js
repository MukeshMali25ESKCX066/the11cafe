import assert from 'node:assert/strict';
import test from 'node:test';
import {readSeedUsers} from './seed-config.js';

test('admin seed credentials come from environment values', () => {
  const users = readSeedUsers({
    ADMIN_EMAIL: '  OWNER@CAFE.TEST ',
    ADMIN_PASSWORD: 'a-unique-password-123',
  });
  assert.deepEqual(users, [{
    name: 'Cafe Admin',
    email: 'owner@cafe.test',
    password: 'a-unique-password-123',
    role: 'ADMIN',
  }]);
});

test('manager seed account is optional but requires both credentials', () => {
  const users = readSeedUsers({
    ADMIN_EMAIL: 'owner@cafe.test',
    ADMIN_PASSWORD: 'a-unique-password-123',
    MANAGER_EMAIL: 'manager@cafe.test',
    MANAGER_PASSWORD: 'another-unique-123',
  });
  assert.equal(users.length, 2);
  assert.equal(users[1].role, 'MANAGER');

  assert.throws(() => readSeedUsers({
    ADMIN_EMAIL: 'owner@cafe.test',
    ADMIN_PASSWORD: 'a-unique-password-123',
    MANAGER_EMAIL: 'manager@cafe.test',
  }), /MANAGER_EMAIL and MANAGER_PASSWORD are required/);
});

test('seeding requires a valid admin email and a strong bcrypt-compatible password', () => {
  assert.throws(() => readSeedUsers({}), /ADMIN_EMAIL and ADMIN_PASSWORD are required/);
  assert.throws(() => readSeedUsers({
    ADMIN_EMAIL: 'not-an-email',
    ADMIN_PASSWORD: 'a-unique-password-123',
  }), /ADMIN_EMAIL must be a valid email address/);
  assert.throws(() => readSeedUsers({
    ADMIN_EMAIL: 'owner@cafe.test',
    ADMIN_PASSWORD: 'short',
  }), /ADMIN_PASSWORD must be 12-72 bytes long/);
  assert.throws(() => readSeedUsers({
    ADMIN_EMAIL: 'owner@cafe.test',
    ADMIN_PASSWORD: 'x'.repeat(73),
  }), /ADMIN_PASSWORD must be 12-72 bytes long/);
});
