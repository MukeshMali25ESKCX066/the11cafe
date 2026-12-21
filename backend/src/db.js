import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import fs from 'node:fs';

dotenv.config();
const useSsl = String(process.env.DB_SSL || '').toLowerCase() === 'true';
const databaseUrl = process.env.DATABASE_URL;

let connectionOptions;
if (databaseUrl) {
  const parsedUrl = new URL(databaseUrl);
  if (!['mysql:', 'mysql2:'].includes(parsedUrl.protocol)) {
    throw new Error('DATABASE_URL must use the mysql:// or mysql2:// protocol');
  }
  const database = decodeURIComponent(parsedUrl.pathname.replace(/^\/+/, ''));
  if (!parsedUrl.hostname || !parsedUrl.username || !database) {
    throw new Error('DATABASE_URL must include a host, username, and database name');
  }
  connectionOptions = {
    host: parsedUrl.hostname,
    port: parsedUrl.port ? Number(parsedUrl.port) : 3306,
    user: decodeURIComponent(parsedUrl.username),
    password: decodeURIComponent(parsedUrl.password),
    database
  };
} else {
  connectionOptions = {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'elevene11_cafe'
  };
}

let sslConfig;
if (useSsl) {
  let ca;
  const caPath = String(process.env.DB_SSL_CA_PATH || '').trim();
  const caValue = String(process.env.DB_SSL_CA || '').trim();
  if (caPath) {
    if (!fs.existsSync(caPath)) {
      throw new Error(`DB_SSL_CA_PATH does not exist: ${caPath}`);
    }
    ca = fs.readFileSync(caPath, 'utf8');
  } else if (caValue) {
    ca = caValue.replace(/\\n/g, '\n');
  } else {
    console.warn('DB_SSL is enabled without DB_SSL_CA or DB_SSL_CA_PATH; using the host trust store.');
  }
  sslConfig = {
    ...(ca ? { ca } : {}),
    rejectUnauthorized: String(process.env.DB_SSL_REJECT_UNAUTHORIZED || 'true').toLowerCase() !== 'false'
  };
}

export const pool = mysql.createPool({
  ...connectionOptions,
  ...(useSsl ? {ssl: sslConfig} : {}),
  waitForConnections: true,
  connectionLimit: 10,
  maxIdle: 10,
  idleTimeout: 60000,
  queueLimit: 50,
  connectTimeout: 10000,
  decimalNumbers: true
});
