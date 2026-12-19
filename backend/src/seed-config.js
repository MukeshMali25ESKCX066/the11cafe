function readSeedUser(env, role, prefix, defaultName) {
  const email = String(env[`${prefix}_EMAIL`] || '').trim().toLowerCase();
  const password = String(env[`${prefix}_PASSWORD`] || '');
  const name = String(env[`${prefix}_NAME`] || defaultName).trim();

  if (!email || !password) throw new Error(`${prefix}_EMAIL and ${prefix}_PASSWORD are required`);
  if (email.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(`${prefix}_EMAIL must be a valid email address`);
  }
  const passwordLength = Buffer.byteLength(password, 'utf8');
  if (passwordLength < 12 || passwordLength > 72) {
    throw new Error(`${prefix}_PASSWORD must be 12-72 bytes long`);
  }
  if (!name || name.length > 120) throw new Error(`${prefix}_NAME must be 1-120 characters`);

  return {name, email, password, role};
}

export function readSeedUsers(env = process.env) {
  const users = [readSeedUser(env, 'ADMIN', 'ADMIN', 'Cafe Admin')];
  const managerEmail = String(env.MANAGER_EMAIL || '').trim();
  const managerPassword = String(env.MANAGER_PASSWORD || '');
  if (managerEmail || managerPassword) {
    users.push(readSeedUser(env, 'MANAGER', 'MANAGER', 'Cafe Manager'));
  }
  return users;
}
