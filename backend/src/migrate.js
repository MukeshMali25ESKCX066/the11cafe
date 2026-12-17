import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {pool} from './db.js';

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../sql/schema.sql');
const sql = fs.readFileSync(file, 'utf8')
  .replace(/^\s*CREATE DATABASE.*$/gim, '')
  .replace(/^\s*USE\s+.*$/gim, '');
const statements = sql.split(';').map(s => s.trim()).filter(Boolean);

try {
  for (const statement of statements) {
    const index = statement.match(/^CREATE\s+INDEX\s+(\w+)\s+ON\s+(\w+)\s*\(([^)]+)\)$/i);
    if (index) {
      const expectedColumns = index[3].split(',').map(column => column.trim().replace(/`/g, '').toLowerCase());
      const [[existingIndex]] = await pool.query(
        'SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columns_used FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=?',
        [index[2], index[1]]
      );
      if (existingIndex.columns_used) {
        const existingColumns = existingIndex.columns_used.split(',').map(column => column.toLowerCase());
        if (existingColumns.join(',') !== expectedColumns.join(',')) {
          throw new Error(`Index ${index[1]} already exists with unexpected columns`);
        }
        continue;
      }
    }
    await pool.query(statement);
  }
  const userColumns = [
    ['two_factor_enabled', 'TINYINT(1) NOT NULL DEFAULT 0'],
    ['two_factor_secret_encrypted', 'TEXT NULL'],
    ['two_factor_confirmed_at', 'DATETIME NULL'],
    ['two_factor_method', 'VARCHAR(32) NULL'],
    ['two_factor_last_used_step', 'BIGINT NULL'],
    ['token_version', 'INT NOT NULL DEFAULT 0']
  ];
  for (const [name, definition] of userColumns) {
    const [[column]] = await pool.query(
      'SELECT COUNT(*) AS count FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?',
      ['users', name]
    );
    if (!Number(column.count)) {
      await pool.query(`ALTER TABLE users ADD COLUMN \`${name}\` ${definition}`);
    }
  }
  const [[requestIdColumn]] = await pool.query(
    'SELECT COUNT(*) AS count FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?',
    ['orders', 'client_request_id']
  );
  if (!Number(requestIdColumn.count)) {
    await pool.query('ALTER TABLE orders ADD COLUMN client_request_id CHAR(36) NULL');
  }
  const [[requestIdIndex]] = await pool.query(
    'SELECT COUNT(*) AS count FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=?',
    ['orders', 'uq_orders_client_request_id']
  );
  if (!Number(requestIdIndex.count)) {
    await pool.query('ALTER TABLE orders ADD UNIQUE KEY uq_orders_client_request_id(client_request_id)');
  }
  await pool.query(
    `INSERT INTO payment_requests(session_id,status,reference,requested_at)
     SELECT s.id,'AWAITING_METHOD',UUID(),NOW()
     FROM customer_sessions s LEFT JOIN payment_requests p ON p.session_id=s.id
     WHERE s.status='PAYMENT_REQUESTED' AND p.id IS NULL`
  );
  console.log(`Migration complete: ${statements.length} statements ran.`);
} finally {
  await pool.end();
}
