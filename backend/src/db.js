import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
dotenv.config();
const useSsl = String(process.env.DB_SSL || '').toLowerCase() === 'true';

export const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'elevene11_cafe',
  ...(useSsl ? {
    ssl: {
      rejectUnauthorized: String(process.env.DB_SSL_REJECT_UNAUTHORIZED || 'true').toLowerCase() !== 'false'
    }
  } : {}),
  waitForConnections: true, connectionLimit: 10, decimalNumbers: true
});
