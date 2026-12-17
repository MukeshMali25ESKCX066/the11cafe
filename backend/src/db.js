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
  if (process.env.DB_SSL_CA_PATH) {
    ca = fs.readFileSync(process.env.DB_SSL_CA_PATH, 'utf8');
  } else if (process.env.DB_SSL_CA) {
    ca = process.env.DB_SSL_CA.replace(/\\n/g, '\n');
  } else {
    throw new Error('DB_SSL is enabled but DB_SSL_CA or DB_SSL_CA_PATH is missing');
  }
  sslConfig = {ca, rejectUnauthorized: true};
}

export const pool = mysql.createPool({
  ...connectionOptions,
  ...(useSsl ? {ssl: sslConfig} : {}),
  waitForConnections: true,
  connectionLimit: 10,
  decimalNumbers: true
});
