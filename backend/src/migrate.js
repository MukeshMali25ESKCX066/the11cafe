import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {pool} from './db.js';

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../sql/schema.sql');
const sql = fs.readFileSync(file, 'utf8')
  .replace(/^\s*CREATE DATABASE.*$/gim, '')
  .replace(/^\s*USE\s+.*$/gim, '');
const statements = sql.split(';').map(s => s.trim()).filter(Boolean);

for (const s of statements) {
  await pool.query(s);
}
console.log(`Migration complete: ${statements.length} statements ran.`);
await pool.end();
